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
const { generationsRouter } = await import('../server/src/routes/generations.js')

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

  console.log('生图调用方式通过：默认本地直连、服务器 Key 加密且不回传、中转任务走服务端、切回直连会删 Key。')
} finally {
  globalThis.fetch = realFetch
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
