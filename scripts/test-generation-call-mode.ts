/** 调用方式：本地直连不落 Key；服务器中转走原服务端派发，且不把 Key 回给浏览器。 */
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import express from 'express'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-call-mode-'))
process.env.MOMO_DB_PATH = path.join(dir, 'test.db')
process.env.JWT_SECRET = 'isolated-call-mode-test-only'
process.env.ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'

const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { hashPassword } = await import('../server/src/utils/password.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { authRouter } = await import('../server/src/routes/auth.js')
const { meRouter } = await import('../server/src/routes/me.js')
const { generationsRouter, sweepOrphanTasks } = await import('../server/src/routes/generations.js')
const { SERVER_RELAY_GENERATION_INSERT_SQL, serverRelayGenerationInsertArgs } = await import('../server/src/utils/generationTaskInsert.js')

initSchema()
const password = 'call-mode-test-password'
const passwordHash = hashPassword(password)
const firstId = Number(db.prepare('INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, ?, ?)')
  .run('call-mode-one', passwordHash, 'user', 'active').lastInsertRowid)
const secondId = Number(db.prepare('INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, ?, ?)')
  .run('call-mode-two', passwordHash, 'user', 'active').lastInsertRowid)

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

const app = express()
app.use(express.json())
app.use('/api/auth', authRouter)
app.use('/api/me', meRouter)
app.use('/api/generations', generationsRouter)
const server = app.listen(0, '127.0.0.1')
await new Promise<void>(resolve => server.once('listening', resolve))
const address = server.address() as { port: number }
const base = `http://127.0.0.1:${address.port}/api`
const firstToken = signToken({ userId: firstId, username: 'call-mode-one', role: 'user' })
const secondToken = signToken({ userId: secondId, username: 'call-mode-two', role: 'user' })
const headers = (token: string) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' })
const secret = 'sk-test-relay-key-please-do-not-echo'
const leaked = 'sk-should-never-be-stored-from-generation'

const realFetch = globalThis.fetch.bind(globalThis)
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (url.startsWith(base) || url.includes('127.0.0.1')) return realFetch(input, init)
  throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
}) as typeof fetch

async function json(res: Response) {
  return res.json() as Promise<any>
}

try {
  const login = await json(await realFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: 'call-mode-one', password }),
  }))
  assert.equal(login.data.user.generation_call_mode, 'client_direct')
  assert.deepEqual(login.data.user.server_key_refs, [])
  assert.equal(JSON.stringify(login).includes(secret), false)

  const blocked = await realFetch(`${base}/me/relay-keys/${channel.provider_id}`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ apiKey: secret }),
  })
  assert.equal(blocked.status, 400)
  assert.match((await json(blocked)).error, /不会保存到服务器/)
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM user_relay_keys').get() as { c: number }).c, 0)

  const invalid = await realFetch(`${base}/me/generation-mode`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ mode: 'proxy' }),
  })
  assert.equal(invalid.status, 400)

  const switched = await json(await realFetch(`${base}/me/generation-mode`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ mode: 'server_relay' }),
  }))
  assert.equal(switched.data.generation_call_mode, 'server_relay')

  const missing = await realFetch(`${base}/generations`, {
    method: 'POST', headers: headers(firstToken),
    body: JSON.stringify({ logicalModelId: channel.logical_id, prompt: '一只红杯子', resolution, aspectRatio, n: 1 }),
  })
  assert.equal(missing.status, 400)
  assert.match((await json(missing)).error, /保存服务器 Key/)

  const rejectedKey = await realFetch(`${base}/generations`, {
    method: 'POST', headers: headers(firstToken),
    body: JSON.stringify({
      logicalModelId: channel.logical_id, prompt: '一只红杯子', resolution, aspectRatio,
      channelRef: `platform-model:${channel.channel_model_id}`, apiKey: leaked,
    }),
  })
  assert.equal(rejectedKey.status, 400)
  assert.equal(JSON.stringify(await json(rejectedKey)).includes(leaked), false)
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM generation_tasks`).get() as { c: number }).c, 0)

  const saved = await json(await realFetch(`${base}/me/relay-keys/${channel.provider_id}`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ apiKey: secret }),
  }))
  assert.equal(saved.data.generation_call_mode, 'server_relay')
  assert.deepEqual(saved.data.server_key_refs, [`platform:${channel.provider_id}`])
  assert.equal(JSON.stringify(saved).includes(secret), false)
  const stored = db.prepare(`SELECT encrypted_key, key_iv, key_hint FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { encrypted_key: string; key_iv: string; key_hint: string }
  assert.notEqual(stored.encrypted_key, secret)
  assert.ok(stored.key_iv)
  assert.equal(stored.key_hint.includes(secret), false)

  await realFetch(`${base}/me/generation-mode`, {
    method: 'PUT', headers: headers(secondToken), body: JSON.stringify({ mode: 'server_relay' }),
  })
  const other = await json(await realFetch(`${base}/me`, { headers: headers(secondToken) }))
  assert.deepEqual(other.data.server_key_refs, [])
  const otherGenerate = await realFetch(`${base}/generations`, {
    method: 'POST', headers: headers(secondToken),
    body: JSON.stringify({
      logicalModelId: channel.logical_id, prompt: '一只红杯子', resolution, aspectRatio,
      channelRef: `platform-model:${channel.channel_model_id}`,
    }),
  })
  assert.equal(otherGenerate.status, 400)
  assert.match((await json(otherGenerate)).error, /保存服务器 Key/)

  const created = await json(await realFetch(`${base}/generations`, {
    method: 'POST', headers: headers(firstToken),
    body: JSON.stringify({
      logicalModelId: channel.logical_id, prompt: '一只红杯子', resolution, aspectRatio,
      channelRef: `platform-model:${channel.channel_model_id}`, n: 1,
    }),
  }))
  assert.equal(created.success, true)
  assert.equal(created.data.callMode, 'server_relay')
  assert.equal(JSON.stringify(created).includes(secret), false)
  const taskId = created.data.tasks[0].id as number
  const deadline = Date.now() + 4000
  let row = db.prepare(`SELECT * FROM generation_tasks WHERE id = ?`).get(taskId) as any
  while (Date.now() < deadline && row.status !== 'failed' && !row.provider_task_id) {
    await new Promise((resolve) => setTimeout(resolve, 40))
    row = db.prepare(`SELECT * FROM generation_tasks WHERE id = ?`).get(taskId)
  }
  assert.equal(row.client_direct, 0)
  assert.equal(row.user_relay, 1)
  assert.equal(row.points_cost, 0)
  assert.equal(row.channel_model_id, channel.channel_model_id)
  assert.equal(JSON.stringify(row).includes(secret), false)

  function insertRelay(taskNo: string) {
    const inserted = db.prepare(SERVER_RELAY_GENERATION_INSERT_SQL).run(...serverRelayGenerationInsertArgs({
      taskNo,
      userId: firstId,
      clientBusinessId: null,
      model: 'relay-stall',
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
    }))
    return Number(inserted.lastInsertRowid)
  }

  async function waitRow(id: number) {
    const until = Date.now() + 4000
    let current = db.prepare(`SELECT status, error_code, provider_task_id FROM generation_tasks WHERE id = ?`).get(id) as { status: string; error_code: string | null; provider_task_id: string | null }
    while (Date.now() < until && current.status !== 'failed' && !current.provider_task_id) {
      await new Promise((resolve) => setTimeout(resolve, 40))
      current = db.prepare(`SELECT status, error_code, provider_task_id FROM generation_tasks WHERE id = ?`).get(id) as typeof current
    }
    return current
  }

  // 槽满时中转任务会带着 channel_model_id 留下、没有上游任务号。轮询必须补派发。
  const stalledId = insertRelay('gen-relay-stalled')
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM generation_route_attempts WHERE task_id = ?`).get(stalledId) as { c: number }).c, 0)
  const stalledStatus = await realFetch(`${base}/generations/${stalledId}/status`, { headers: headers(firstToken) })
  assert.equal(stalledStatus.status, 200)
  const stalled = await waitRow(stalledId)
  assert.equal(stalled.status, 'failed')
  assert.notEqual(stalled.error_code, 'RESTART_LOST')
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM generation_route_attempts WHERE task_id = ?`).get(stalledId) as { c: number }).c, 1)

  // 已经向上游发出去但没写回任务号的，重启不能再派一次。
  const interruptedId = insertRelay('gen-relay-interrupted')
  db.prepare(`
    INSERT INTO generation_route_attempts (task_id, attempt_no, channel_model_id, provider_id, status)
    VALUES (?, 1, ?, ?, 'started')
  `).run(interruptedId, channel.channel_model_id, channel.provider_id)
  sweepOrphanTasks()
  const interrupted = db.prepare(`SELECT status, error_code, provider_task_id FROM generation_tasks WHERE id = ?`).get(interruptedId) as { status: string; error_code: string | null; provider_task_id: string | null }
  assert.equal(interrupted.status, 'failed')
  assert.equal(interrupted.error_code, 'RESTART_LOST')
  assert.equal(interrupted.provider_task_id, null)

  // 从没发出去的中转任务，重启后要补派发，不能标成调用中断。
  const queuedId = insertRelay('gen-relay-queued')
  sweepOrphanTasks()
  const queued = await waitRow(queuedId)
  assert.equal(queued.status, 'failed')
  assert.notEqual(queued.error_code, 'RESTART_LOST')
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM generation_route_attempts WHERE task_id = ?`).get(queuedId) as { c: number }).c, 1)

  const back = await json(await realFetch(`${base}/me/generation-mode`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ mode: 'client_direct' }),
  }))
  assert.equal(back.data.generation_call_mode, 'client_direct')
  assert.deepEqual(back.data.server_key_refs, [])
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { c: number }).c, 0)

  const direct = await json(await realFetch(`${base}/generations`, {
    method: 'POST', headers: headers(firstToken),
    body: JSON.stringify({
      logicalModelId: channel.logical_id, prompt: '一只蓝杯子', resolution, aspectRatio,
      channelRef: `platform-model:${channel.channel_model_id}`,
    }),
  }))
  assert.equal(direct.data.callMode, 'client_direct')
  const directRow = db.prepare(`SELECT client_direct, user_relay FROM generation_tasks WHERE id = ?`).get(direct.data.tasks[0].id) as { client_direct: number; user_relay: number }
  assert.equal(directRow.client_direct, 1)
  assert.equal(directRow.user_relay, 0)

  // 切回本地时如果还有未结束的中转任务，Key 要留着。下一轮轮询不能因为缺 Key 把任务判失败。
  await json(await realFetch(`${base}/me/generation-mode`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ mode: 'server_relay' }),
  }))
  await json(await realFetch(`${base}/me/relay-keys/${channel.provider_id}`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ apiKey: secret }),
  }))
  const inflightId = insertRelay('gen-relay-inflight')
  db.prepare(`UPDATE generation_tasks SET status = 'in_progress', provider_task_id = ? WHERE id = ?`).run('upstream-still-running', inflightId)
  const queuedIdHolding = insertRelay('gen-relay-holding-queued')
  db.prepare(`UPDATE generation_tasks SET status = 'queued' WHERE id = ?`).run(queuedIdHolding)
  const submittedIdHolding = insertRelay('gen-relay-holding-submitted')

  const held = await json(await realFetch(`${base}/me/generation-mode`, {
    method: 'PUT', headers: headers(firstToken), body: JSON.stringify({ mode: 'client_direct' }),
  }))
  assert.equal(held.data.generation_call_mode, 'client_direct')
  assert.equal(held.data.relay_tasks_holding_key, 3)
  assert.deepEqual(held.data.server_key_refs, [`platform:${channel.provider_id}`])
  assert.equal(JSON.stringify(held).includes(secret), false)
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { c: number }).c, 1)

  const profileWhileHeld = await json(await realFetch(`${base}/me`, { headers: headers(firstToken) }))
  assert.equal(profileWhileHeld.data.relay_tasks_holding_key, 3)
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { c: number }).c, 1)

  const polled = await json(await realFetch(`${base}/generations/${inflightId}/status`, { headers: headers(firstToken) }))
  assert.equal(polled.success, true)
  assert.equal(polled.data.status, 'in_progress')
  assert.equal(polled.data.errorCode, undefined)
  const afterPoll = db.prepare(`SELECT status, error_code, error_message FROM generation_tasks WHERE id = ?`).get(inflightId) as { status: string; error_code: string | null; error_message: string | null }
  assert.equal(afterPoll.status, 'in_progress')
  assert.equal(afterPoll.error_code, null)
  assert.equal(String(afterPoll.error_message || '').includes('保存服务器 Key'), false)
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { c: number }).c, 1)

  const blockedDelete = await realFetch(`${base}/me/relay-keys/${channel.provider_id}`, {
    method: 'DELETE', headers: headers(firstToken),
  })
  assert.equal(blockedDelete.status, 409)
  assert.match((await json(blockedDelete)).error, /3 个服务器中转任务未结束/)
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { c: number }).c, 1)

  const whileHeld = await json(await realFetch(`${base}/generations`, {
    method: 'POST', headers: headers(firstToken),
    body: JSON.stringify({
      logicalModelId: channel.logical_id, prompt: '一只绿杯子', resolution, aspectRatio,
      channelRef: `platform-model:${channel.channel_model_id}`,
    }),
  }))
  assert.equal(whileHeld.data.callMode, 'client_direct')
  const whileHeldRow = db.prepare(`SELECT client_direct, user_relay FROM generation_tasks WHERE id = ?`).get(whileHeld.data.tasks[0].id) as { client_direct: number; user_relay: number }
  assert.equal(whileHeldRow.client_direct, 1)
  assert.equal(whileHeldRow.user_relay, 0)

  db.prepare(`UPDATE generation_tasks SET status = 'completed' WHERE id = ?`).run(inflightId)
  const oneDone = await json(await realFetch(`${base}/generations/${inflightId}/status`, { headers: headers(firstToken) }))
  assert.equal(oneDone.data.status, 'completed')
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { c: number }).c, 1)

  db.prepare(`UPDATE generation_tasks SET status = 'completed' WHERE id IN (?, ?)`).run(queuedIdHolding, submittedIdHolding)
  const released = await json(await realFetch(`${base}/generations/${queuedIdHolding}/status`, { headers: headers(firstToken) }))
  assert.equal(released.data.status, 'completed')
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM user_relay_keys WHERE user_id = ?`).get(firstId) as { c: number }).c, 0)
  const idleProfile = await json(await realFetch(`${base}/me`, { headers: headers(firstToken) }))
  assert.equal(idleProfile.data.relay_tasks_holding_key, undefined)
  assert.deepEqual(idleProfile.data.server_key_refs, [])

  const removed = await realFetch(`${base}/me/relay-keys/${channel.provider_id}`, {
    method: 'DELETE', headers: headers(firstToken),
  })
  assert.equal(removed.status, 200)

  console.log('生图调用方式通过：默认本地直连、服务器 Key 加密且不回传、中转任务走服务端、槽满任务会在轮询和重启后续跑、空闲时切回直连会删 Key、进行中的中转任务会留着 Key 直到结束。')
} finally {
  globalThis.fetch = realFetch
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
