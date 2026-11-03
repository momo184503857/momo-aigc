/**
 * 服务器中转任务在没有浏览器轮询时也能落到终态。
 *
 * 页面隐藏时前端会停掉 status 轮询，而查上游和转存以前只挂在那条接口上。
 * 这里不发任何「页面还开着」的假设：直接调用 sweepUserRelayTasks，
 * 上游已完成的任务应转存并写成 completed；刚被看过的任务和浏览器直连任务不应被打到上游。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import express from 'express'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-relay-sweep-'))
process.env.MOMO_DB_PATH = path.join(dir, 'test.db')
process.env.MOMO_UPLOADS_ROOT = path.join(dir, 'uploads')
process.env.MOMO_THUMBNAILS_ROOT = path.join(dir, 'thumbs')
process.env.JWT_SECRET = 'isolated-relay-sweep-test-only'
process.env.ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'

const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { hashPassword } = await import('../server/src/utils/password.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { saveRelayKey, setCallMode } = await import('../server/src/utils/generationCallMode.js')
const { generationsRouter, sweepUserRelayTasks, USER_RELAY_SWEEP_MS } = await import('../server/src/routes/generations.js')
const {
  CLIENT_DIRECT_GENERATION_INSERT_SQL,
  SERVER_RELAY_GENERATION_INSERT_SQL,
  clientDirectGenerationInsertArgs,
  serverRelayGenerationInsertArgs,
} = await import('../server/src/utils/generationTaskInsert.js')

initSchema()

const channel = db.prepare(`
  SELECT l.id AS logical_id, l.default_params, m.id AS channel_model_id, p.id AS provider_id
  FROM ai_logical_models l
  JOIN ai_models m ON m.logical_model_id = l.id AND m.supports_image_gen = 1 AND m.status = 'active'
  JOIN api_providers p ON p.id = m.provider_id AND p.adapter = 'toapis' AND p.status = 'active'
  WHERE l.kind = 'image' AND l.status = 'active' AND l.deleted_at IS NULL
  LIMIT 1
`).get() as { logical_id: number; default_params: string; channel_model_id: number; provider_id: number }
assert.ok(channel, '种子库里应该有平台 ToAPIs 生图渠道')
const caps = JSON.parse(channel.default_params) as { resolutions?: string[]; aspectRatiosByResolution?: Record<string, string[]>; aspectRatios?: string[] }
const resolution = caps.resolutions?.[0] || '1K'
const aspectRatio = caps.aspectRatiosByResolution?.[resolution]?.[0] || caps.aspectRatios?.[0] || '1:1'

const userId = Number(db.prepare(`INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, ?, ?)`)
  .run('relay-sweep', hashPassword('relay-sweep-password'), 'user', 'active').lastInsertRowid)
setCallMode(userId, 'server_relay')
const secret = 'sk-test-relay-sweep-key'
saveRelayKey(userId, channel.provider_id, secret)

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const polls: Array<{ id: string; authorization: string }> = []
const posts: string[] = []
let imageHits = 0
let upstreamOrigin = ''

const upstream = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (chunk) => chunks.push(chunk))
  req.on('end', () => {
    const url = req.url || ''
    if (req.method === 'POST' && url.startsWith('/v1/images/generations')) {
      posts.push(url)
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ id: 'tsk_submitted' }))
      return
    }
    if (req.method === 'GET' && url.startsWith('/v1/images/generations/')) {
      const id = decodeURIComponent(url.split('/').pop() || '')
      polls.push({ id, authorization: String(req.headers.authorization || '') })
      res.setHeader('content-type', 'application/json')
      if (id === 'tsk_done') {
        res.end(JSON.stringify({
          status: 'completed',
          progress: 100,
          expires_at: '2099-01-01T00:00:00.000Z',
          result: { data: [{ url: `${upstreamOrigin}/result.png` }] },
        }))
        return
      }
      if (id === 'tsk_running' || id === 'tsk_fresh' || id === 'tsk_submitted' || id === 'tsk_visible') {
        const progress = id === 'tsk_visible' ? 55 : 40
        res.end(JSON.stringify({ status: 'in_progress', progress, result: { data: [] } }))
        return
      }
      if (id === 'tsk_failed') {
        res.end(JSON.stringify({ status: 'failed', progress: 0, error: { message: '上游拒绝', code: 'UPSTREAM_FAILED' } }))
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ code: 'task_not_exist', message: 'missing' }))
      return
    }
    if (req.method === 'GET' && url === '/result.png') {
      imageHits += 1
      res.setHeader('content-type', 'image/png')
      res.end(png)
      return
    }
    res.statusCode = 404
    res.end('no')
  })
})

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as { port: number }).port)
    })
  })
}

const upstreamPort = await listen(upstream)
upstreamOrigin = `http://127.0.0.1:${upstreamPort}`
db.prepare(`UPDATE api_providers SET base_url = ? WHERE id = ?`).run(upstreamOrigin, channel.provider_id)

const app = express()
app.use(express.json())
app.use('/api/generations', generationsRouter)
const api = app.listen(0, '127.0.0.1')
await new Promise<void>((resolve) => api.once('listening', resolve))
const apiPort = (api.address() as { port: number }).port
const token = signToken({ userId, username: 'relay-sweep', role: 'user' })

const realFetch = globalThis.fetch.bind(globalThis)
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) return realFetch(input, init)
  throw new Error(`测试拒绝访问外网：${url}`)
}) as typeof fetch

function relayArgs(taskNo: string) {
  return serverRelayGenerationInsertArgs({
    taskNo,
    userId,
    clientBusinessId: null,
    model: 'relay-sweep',
    prompt: '一只红杯子',
    size: aspectRatio,
    resolution,
    aspectRatio,
    templateImageIdsJson: null,
    inputImageUrlsJson: '[]',
    featureId: null,
    userPrompt: '一只红杯子',
    supplementaryImagesJson: '[]',
    promptSegmentsJson: '{}',
    negativePrompt: '',
    suiteId: null,
    pointIndex: null,
    logicalModelId: channel.logical_id,
    channelModelId: channel.channel_model_id,
    channelProviderId: channel.provider_id,
  })
}

function insertRelay(taskNo: string, providerTaskId: string | null) {
  const id = Number(db.prepare(SERVER_RELAY_GENERATION_INSERT_SQL).run(...relayArgs(taskNo)).lastInsertRowid)
  db.prepare(`
    UPDATE generation_tasks
    SET status = 'in_progress', provider_task_id = ?, progress = 3,
        updated_at = datetime('now', '-2 minutes')
    WHERE id = ?
  `).run(providerTaskId, id)
  return id
}

function pollCount(id: string) {
  return polls.filter((hit) => hit.id === id).length
}

try {
  const doneId = insertRelay('gen-relay-sweep-done', 'tsk_done')
  const runningId = insertRelay('gen-relay-sweep-running', 'tsk_running')
  const failedId = insertRelay('gen-relay-sweep-failed', 'tsk_failed')
  const freshId = insertRelay('gen-relay-sweep-fresh', 'tsk_fresh')
  db.prepare(`UPDATE generation_tasks SET updated_at = datetime('now') WHERE id = ?`).run(freshId)
  db.prepare(`
    INSERT INTO generation_route_attempts (task_id, attempt_no, channel_model_id, provider_id, status)
    VALUES (?, 1, ?, ?, 'started')
  `).run(doneId, channel.channel_model_id, channel.provider_id)

  const directId = Number(db.prepare(CLIENT_DIRECT_GENERATION_INSERT_SQL).run(...clientDirectGenerationInsertArgs({
    taskNo: 'gen-relay-sweep-direct',
    userId,
    clientBusinessId: null,
    model: 'direct',
    prompt: '一只蓝杯子',
    size: aspectRatio,
    resolution,
    aspectRatio,
    templateImageIdsJson: null,
    inputImageUrlsJson: '[]',
    featureId: null,
    userPrompt: '一只蓝杯子',
    supplementaryImagesJson: '[]',
    promptSegmentsJson: '{}',
    negativePrompt: '',
    suiteId: null,
    pointIndex: null,
    logicalModelId: channel.logical_id,
    channelRef: `platform-model:${channel.channel_model_id}`,
    keyRef: 'browser-key',
    baseUrl: upstreamOrigin,
    adapter: 'toapis',
    upstreamModel: 'test-model',
    logicalCode: null,
    channelModelId: channel.channel_model_id,
  })).lastInsertRowid)
  db.prepare(`
    UPDATE generation_tasks
    SET status = 'in_progress', provider_task_id = 'tsk_direct', progress = 7,
        updated_at = datetime('now', '-2 minutes')
    WHERE id = ?
  `).run(directId)

  const first = await sweepUserRelayTasks()
  assert.deepEqual(first, { checked: 3, completed: 1, failed: 1 })
  assert.deepEqual(posts, [])
  assert.equal(imageHits, 1)
  assert.equal(pollCount('tsk_done'), 1)
  assert.equal(pollCount('tsk_running'), 1)
  assert.equal(pollCount('tsk_failed'), 1)
  assert.equal(pollCount('tsk_fresh'), 0)
  assert.equal(pollCount('tsk_direct'), 0)
  assert.equal(polls.every((hit) => hit.authorization === `Bearer ${secret}`), true)

  const done = db.prepare(`
    SELECT status, progress, result_image_urls, error_message, error_code, completed_at, expires_at
    FROM generation_tasks WHERE id = ?
  `).get(doneId) as {
    status: string
    progress: number
    result_image_urls: string
    error_message: string
    error_code: string | null
    completed_at: string | null
    expires_at: string | null
  }
  assert.equal(done.status, 'completed')
  assert.equal(done.progress, 100)
  assert.equal(done.error_message, '')
  assert.equal(done.error_code, null)
  assert.ok(done.completed_at)
  assert.equal(done.expires_at, '2099-01-01T00:00:00.000Z')
  const stored = JSON.parse(done.result_image_urls) as string[]
  assert.equal(stored.length, 1)
  assert.equal(stored[0].startsWith('/api/files/results/'), true)
  assert.equal(stored[0].includes(secret), false)
  const storedFile = path.join(process.env.MOMO_UPLOADS_ROOT!, stored[0].slice('/api/files/'.length))
  assert.equal(fs.readFileSync(storedFile).equals(png), true)
  const attempt = db.prepare(`SELECT status FROM generation_route_attempts WHERE task_id = ?`).get(doneId) as { status: string }
  assert.equal(attempt.status, 'succeeded')

  const running = db.prepare(`SELECT status, progress FROM generation_tasks WHERE id = ?`).get(runningId) as { status: string; progress: number }
  assert.equal(running.status, 'in_progress')
  assert.equal(running.progress, 40)
  const failed = db.prepare(`SELECT status, error_code, error_message FROM generation_tasks WHERE id = ?`).get(failedId) as { status: string; error_code: string; error_message: string }
  assert.equal(failed.status, 'failed')
  assert.equal(failed.error_code, 'UPSTREAM_FAILED')
  assert.equal(failed.error_message, '上游拒绝')
  assert.equal(failed.error_message.includes(secret), false)
  const fresh = db.prepare(`SELECT status, progress, provider_task_id FROM generation_tasks WHERE id = ?`).get(freshId) as { status: string; progress: number; provider_task_id: string }
  assert.equal(fresh.status, 'in_progress')
  assert.equal(fresh.progress, 3)
  assert.equal(fresh.provider_task_id, 'tsk_fresh')
  const direct = db.prepare(`SELECT status, progress, provider_task_id, client_direct, user_relay FROM generation_tasks WHERE id = ?`).get(directId) as {
    status: string
    progress: number
    provider_task_id: string
    client_direct: number
    user_relay: number
  }
  assert.equal(direct.status, 'in_progress')
  assert.equal(direct.progress, 7)
  assert.equal(direct.provider_task_id, 'tsk_direct')
  assert.equal(direct.client_direct, 1)
  assert.equal(direct.user_relay, 0)

  const second = await sweepUserRelayTasks()
  assert.deepEqual(second, { checked: 0, completed: 0, failed: 0 })
  assert.equal(polls.length, 3)
  assert.equal(imageHits, 1)

  const followed = await sweepUserRelayTasks(Date.now() + USER_RELAY_SWEEP_MS)
  assert.deepEqual(followed, { checked: 1, completed: 0, failed: 0 })
  assert.equal(pollCount('tsk_running'), 2, '接手后应按一轮间隔继续查还在跑的中转任务')
  assert.equal(pollCount('tsk_done'), 1)
  assert.equal(pollCount('tsk_fresh'), 0)
  assert.equal(pollCount('tsk_direct'), 0)
  assert.equal(imageHits, 1)

  const statusHeaders = { Authorization: `Bearer ${token}` }
  const pollsBeforeStatus = polls.length
  const doneStatus = await realFetch(`http://127.0.0.1:${apiPort}/api/generations/${doneId}/status`, { headers: statusHeaders })
  assert.equal(doneStatus.status, 200)
  const doneBody = await doneStatus.json() as { data: { status: string; resultUrls: string[] } }
  assert.equal(doneBody.data.status, 'completed')
  assert.deepEqual(doneBody.data.resultUrls, stored)
  assert.equal(polls.length, pollsBeforeStatus, '已经落成的任务再查状态不应再打上游')

  const directStatus = await realFetch(`http://127.0.0.1:${apiPort}/api/generations/${directId}/status`, { headers: statusHeaders })
  assert.equal(directStatus.status, 200)
  const directBody = await directStatus.json() as { data: { status: string; clientDirect: boolean } }
  assert.equal(directBody.data.status, 'in_progress')
  assert.equal(directBody.data.clientDirect, true)
  assert.equal(pollCount('tsk_direct'), 0)

  const visibleId = insertRelay('gen-relay-sweep-visible', 'tsk_visible')
  const visibleStatus = await realFetch(`http://127.0.0.1:${apiPort}/api/generations/${visibleId}/status`, { headers: statusHeaders })
  assert.equal(visibleStatus.status, 200)
  const visibleBody = await visibleStatus.json() as { data: { status: string; progress: number } }
  assert.equal(visibleBody.data.status, 'in_progress')
  assert.equal(visibleBody.data.progress, 55)
  assert.equal(pollCount('tsk_visible'), 1, '页面前台轮询仍应查上游')

  const queuedId = insertRelay('gen-relay-sweep-queued', null)
  db.prepare(`UPDATE generation_tasks SET status = 'submitted', provider_task_id = NULL WHERE id = ?`).run(queuedId)
  db.prepare(`UPDATE generation_tasks SET updated_at = datetime('now') WHERE id IN (?, ?)`).run(freshId, runningId)
  const dispatched = await sweepUserRelayTasks()
  assert.equal(dispatched.checked, 1)
  const until = Date.now() + 4_000
  let queued = db.prepare(`SELECT status, provider_task_id, error_code FROM generation_tasks WHERE id = ?`).get(queuedId) as { status: string; provider_task_id: string | null; error_code: string | null }
  while (Date.now() < until && !queued.provider_task_id && queued.status !== 'failed') {
    await new Promise((resolve) => setTimeout(resolve, 20))
    queued = db.prepare(`SELECT status, provider_task_id, error_code FROM generation_tasks WHERE id = ?`).get(queuedId) as typeof queued
  }
  assert.equal(queued.provider_task_id, 'tsk_submitted')
  assert.equal(queued.error_code, null)
  assert.deepEqual(posts, ['/v1/images/generations'])
  const afterDispatch = await sweepUserRelayTasks()
  assert.equal(afterDispatch.checked, 0)
  assert.deepEqual(posts, ['/v1/images/generations'])
  assert.equal(pollCount('tsk_submitted'), 0, '刚提交完的任务要等过一轮陈旧窗口再查上游')

  console.log('中转后台轮询通过：无浏览器时上游已完成的任务会转存并落成；刚查过的任务、直连任务和紧接着的第二轮都不会再打上游。')
} finally {
  globalThis.fetch = realFetch
  await new Promise<void>((resolve, reject) => upstream.close((error) => error ? reject(error) : resolve()))
  await new Promise<void>((resolve, reject) => api.close((error) => error ? reject(error) : resolve()))
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
