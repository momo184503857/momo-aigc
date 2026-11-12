/**
 * 官方同步生图成功后，第三方 OSS 地址（含签名临时地址）必须转存到本站。
 * 不调用真实上游，不写入密钥。失败信息也不带结果地址。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import express from 'express'
import sharp from 'sharp'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-minimax-import-'))
process.env.MOMO_DB_PATH = path.join(dir, 'test.db')
process.env.MOMO_UPLOADS_ROOT = path.join(dir, 'uploads')
process.env.MOMO_THUMBNAILS_ROOT = path.join(dir, 'thumbs')
process.env.JWT_SECRET = 'isolated-minimax-import-test-only'
process.env.ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'

const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { generationsRouter, waitForSyncTasks } = await import('../server/src/routes/generations.js')
const { isSiteStorageUrl } = await import('../server/src/utils/storage.js')
const { getStorageConfig } = await import('../server/src/utils/storageConfig.js')
const { imageRetention } = await import('../server/src/utils/imageRetentionRuntime.js')
const { thumbnailUrl } = await import('../src/utils/imageDisplay.js')

initSchema()
db.prepare(`INSERT OR REPLACE INTO system_config (key, value) VALUES ('storage_config', ?)`).run(JSON.stringify({
  mode: 'direct',
  oss: {
    bucket: 'site-bucket',
    endpoint: 'oss-cn-hangzhou.aliyuncs.com',
    accessKeyId: '',
    accessKeySecret: '',
    resultImportWorkerUrl: '',
  },
}))
assert.equal(getStorageConfig().oss.bucket, 'site-bucket')

const SITE_URL = 'https://site-bucket.oss-cn-hangzhou.aliyuncs.com/results/1/kept.png'
const UNSIGNED_URL = 'https://vendor-bucket.oss-cn-wulanchabu.aliyuncs.com/plain.jpeg'
const SIGNED_URL = `${UNSIGNED_URL}?Expires=1&OSSAccessKeyId=fixture&Signature=fixture`
assert.equal(isSiteStorageUrl('/api/files/results/1/a.png'), true)
assert.equal(isSiteStorageUrl(SITE_URL), true)
assert.equal(isSiteStorageUrl(`${SITE_URL}?x-oss-process=image/resize,w_400`), true)
assert.equal(isSiteStorageUrl(`${SITE_URL}?OSSAccessKeyId=fixture&Signature=fixture`), false)
assert.equal(isSiteStorageUrl(UNSIGNED_URL), false)
assert.equal(isSiteStorageUrl(SIGNED_URL), false)
assert.equal(thumbnailUrl(SIGNED_URL), undefined)

const logical = db.prepare(`SELECT id FROM ai_logical_models WHERE code = 'minimax-h3'`).get() as { id: number }
const provider = db.prepare(`SELECT id FROM api_providers WHERE code = 'minimax'`).get() as { id: number }
assert.ok(logical && provider)
// 用户目录已下架。这条用例只验证请求成功后的结果转存，隔离库里临时恢复为可提交。
db.prepare(`UPDATE ai_logical_models SET status = 'active' WHERE id = ?`).run(logical.id)
const key = 'test-minimax-image-key'
db.prepare(`INSERT INTO api_provider_keys (provider_id, name, encrypted_key, key_iv, key_tag, key_hint, priority, status)
  VALUES (?, 'fixture', ?, '', '', 'fixture', 1, 'active')`).run(provider.id, key)
const userId = Number(db.prepare(`INSERT INTO users (username, password_hash, role, status, points) VALUES ('minimax-import', 'unused', 'user', 'active', 1)`).run().lastInsertRowid)
const token = signToken({ userId, username: 'minimax-import', role: 'user' })

const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 180, g: 40, b: 40 } } }).jpeg().toBuffer()
let downloads = 0
const upstream = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (chunk) => chunks.push(chunk))
  req.on('end', () => {
    if (req.method !== 'POST' || req.url !== '/v1/images/generations') {
      res.statusCode = 404
      res.end('no')
      return
    }
    if (req.headers.authorization !== `Bearer ${key}`) {
      res.statusCode = 401
      res.end('{}')
      return
    }
    const prompt = JSON.parse(Buffer.concat(chunks).toString() || '{}').prompt
    const url = prompt === 'loopback' ? SITE_URL : prompt === 'unsigned' ? UNSIGNED_URL : SIGNED_URL
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ data: [{ url }] }))
  })
})
await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', () => resolve()))
const upstreamPort = (upstream.address() as { port: number }).port
db.prepare(`UPDATE api_providers SET base_url = ? WHERE id = ?`).run(`http://127.0.0.1:${upstreamPort}`, provider.id)

const app = express()
app.use(express.json())
app.use('/api/generations', generationsRouter)
const apiServer = app.listen(0, '127.0.0.1')
await new Promise<void>((resolve) => apiServer.once('listening', () => resolve()))
const apiBase = `http://127.0.0.1:${(apiServer.address() as { port: number }).port}/api`
const originalFetch = globalThis.fetch.bind(globalThis)
const logs: string[] = []
const methods = ['log', 'info', 'debug', 'warn', 'error'] as const
const originals = Object.fromEntries(methods.map((method) => [method, console[method]])) as Record<(typeof methods)[number], typeof console.log>
for (const method of methods) {
  console[method] = (...args: unknown[]) => {
    logs.push(args.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join(' '))
  }
}
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  let parsed: URL
  try { parsed = new URL(url) } catch { throw new Error('测试拒绝无法解析的地址') }
  if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') return originalFetch(input, init)
  if (parsed.hostname === 'vendor-bucket.oss-cn-wulanchabu.aliyuncs.com') {
    downloads += 1
    return new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } })
  }
  throw new Error('测试拒绝下载非本站以外的未知地址')
}) as typeof fetch

function assertSiteFile(url: string) {
  if (!url.startsWith('/api/files/results/')) throw new Error('结果没有写入本站存储')
  if (/aliyuncs|signature|accesskey|expires=/i.test(url)) throw new Error('结果地址仍指向第三方')
  const file = path.join(process.env.MOMO_UPLOADS_ROOT!, decodeURIComponent(url.slice('/api/files/'.length)))
  assert.equal(fs.readFileSync(file).equals(jpeg), true)
  const asset = imageRetention().asset(url)
  if (!asset || asset.expires_at <= Date.now() || asset.scope !== 'results') throw new Error('结果没有登记本站保留期限')
  const preview = thumbnailUrl(url)
  if (!preview?.startsWith('/api/thumbnails/v1/results/')) throw new Error('任务列表无法生成缩略图地址')
}

async function api(method: string, pathname: string, body?: unknown) {
  const response = await originalFetch(apiBase + pathname, {
    method,
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() as any }
}

async function generate(prompt: string) {
  const created = await api('POST', '/generations', {
    logicalModelId: logical.id,
    prompt,
    aspectRatio: '1:1',
    resolution: '1K',
    n: 1,
  })
  if (created.status !== 200) throw new Error(`提交失败 ${created.status} ${String(created.body?.error || '').replace(/https?:\/\/\S+/g, '[url]')}`)
  await waitForSyncTasks()
  const id = created.body.data.tasks[0].id as number
  const row = db.prepare(`SELECT status, error_message, result_image_urls FROM generation_tasks WHERE id = ?`).get(id) as {
    status: string
    error_message: string | null
    result_image_urls: string
  }
  if (row.status !== 'completed') {
    throw new Error(`任务未完成 ${row.status} ${String(row.error_message || '').replace(/https?:\/\/\S+/g, '[url]')}`)
  }
  return { id, urls: JSON.parse(row.result_image_urls) as string[] }
}

try {
  const signed = await generate('signed')
  assert.equal(signed.urls.length, 1)
  assertSiteFile(signed.urls[0])
  assert.equal(downloads, 1)
  const listed = await api('GET', '/generations?page=1&pageSize=20')
  const record = listed.body.data.records.find((item: { id: number }) => item.id === signed.id)
  assertSiteFile(record.result_image_urls[0])

  const unsigned = await generate('unsigned')
  assertSiteFile(unsigned.urls[0])
  assert.equal(downloads, 2)

  const beforeLoopback = downloads
  const loopback = await generate('loopback')
  assert.deepEqual(loopback.urls, [SITE_URL])
  assert.equal(downloads, beforeLoopback)

  const foreignId = Number(db.prepare(`
    INSERT INTO generation_tasks (task_no, user_id, toapis_task_id, model, prompt, status, progress, result_image_urls, logical_model_id)
    VALUES ('gen-reimport-foreign', ?, '', 'minimax-h3', 'fixture', 'completed', 100, ?, ?)
  `).run(userId, JSON.stringify([SIGNED_URL]), logical.id).lastInsertRowid)
  const repaired = await api('POST', `/generations/${foreignId}/reimport`)
  if (repaired.status !== 200) throw new Error(`重新转存失败 ${repaired.status}`)
  const repairedRow = db.prepare(`SELECT result_image_urls FROM generation_tasks WHERE id = ?`).get(foreignId) as { result_image_urls: string }
  const repairedUrls = JSON.parse(repairedRow.result_image_urls) as string[]
  assertSiteFile(repairedUrls[0])
  assert.equal(downloads, beforeLoopback + 1)

  const keptId = Number(db.prepare(`
    INSERT INTO generation_tasks (task_no, user_id, toapis_task_id, model, prompt, status, progress, result_image_urls, logical_model_id)
    VALUES ('gen-reimport-kept', ?, '', 'minimax-h3', 'fixture', 'completed', 100, ?, ?)
  `).run(userId, JSON.stringify([SITE_URL]), logical.id).lastInsertRowid)
  const keptDownloads = downloads
  const kept = await api('POST', `/generations/${keptId}/reimport`)
  assert.equal(kept.status, 200)
  assert.deepEqual(kept.body.data.resultUrls, [SITE_URL])
  assert.equal(downloads, keptDownloads)
  assert.equal(logs.some((line) => /signature=|ossaccesskeyid|test-minimax-image-key/i.test(line)), false)

  db.prepare(`
    INSERT INTO generation_tasks (task_no, user_id, toapis_task_id, model, prompt, status, progress, result_image_urls, logical_model_id)
    VALUES ('gen-script-foreign', ?, '', 'minimax-h3', 'fixture', 'completed', 100, ?, ?)
  `).run(userId, JSON.stringify([SIGNED_URL]), logical.id)
  const dry = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/reimport-upstream-results.ts'], {
    env: { ...process.env, MOMO_DB_PATH: process.env.MOMO_DB_PATH },
    encoding: 'utf8',
  })
  const reported = `${dry.stdout || ''}\n${dry.stderr || ''}`.replace(/https?:\/\/\S+/g, '[url]')
  if (dry.status !== 0) throw new Error(`修复脚本试运行失败 ${dry.status}: ${reported.slice(0, 400)}`)
  if (/signature|aliyuncs|ossaccesskeyid|https?:\/\//i.test(`${dry.stdout || ''}\n${dry.stderr || ''}`)) {
    throw new Error('修复脚本输出了结果地址')
  }
  if (!reported.includes('gen-script-foreign') || !reported.includes('1 张')) throw new Error(`修复脚本没有标出待转存任务: ${reported.slice(0, 400)}`)
  originals.log('minimax result import: signed and unsigned upstream URLs are stored on site storage')
} finally {
  for (const method of methods) console[method] = originals[method]
  globalThis.fetch = originalFetch
  await new Promise<void>((resolve) => apiServer.close(() => resolve()))
  await new Promise<void>((resolve) => upstream.close(() => resolve()))
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
