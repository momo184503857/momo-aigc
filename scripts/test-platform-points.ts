/** 独立临时 SQLite + 本机模拟上游；不读取业务库、不产生付费调用。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import express from 'express'
import Database from 'better-sqlite3'
import { execFileSync } from 'node:child_process'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-points-'))
process.env.MOMO_DB_PATH = path.join(dir, 'test.db')
process.env.MOMO_UPLOADS_ROOT = path.join(dir, 'uploads')
process.env.MOMO_THUMBNAILS_ROOT = path.join(dir, 'thumbnails')
process.env.JWT_SECRET = 'platform-points-isolated-test-only'
const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { syncCanonicalLogicalModels } = await import('../server/src/db/logicalModels.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { generationsRouter, sweepUserRelayTasks, sweepOrphanTasks, waitForSyncTasks } = await import('../server/src/routes/generations.js')
const { adminUsersRouter } = await import('../server/src/routes/admin/users.js')
const { adminAiConfigRouter } = await import('../server/src/routes/admin/aiConfig.js')
const { pointsRouter } = await import('../server/src/routes/points.js')
const { modelsRouter } = await import('../server/src/routes/models.js')
const { meRouter } = await import('../server/src/routes/me.js')
const { canvasAiRouter } = await import('../server/src/routes/canvas-ai.js')
const { applyPointsReset, previewPointsReset } = await import('../server/src/utils/pointsReset.js')
initSchema()
const adminId = Number(db.prepare("INSERT INTO users (username,password_hash,role,status,points) VALUES ('admin','unused','admin','active',0)").run().lastInsertRowid)
const userId = Number(db.prepare("INSERT INTO users (username,password_hash,role,status,points) VALUES ('points-user','unused','user','active',0)").run().lastInsertRowid)
const admin = signToken({ userId: adminId, username: 'admin', role: 'admin' })
const user = signToken({ userId, username: 'points-user', role: 'user' })
const p = db.prepare("SELECT id FROM api_providers WHERE code = 'toapis' LIMIT 1").get() as any
const logical = db.prepare("SELECT * FROM ai_logical_models WHERE code = 'gpt-image-2'").get() as any
const channel = db.prepare('SELECT id FROM ai_models WHERE provider_id = ? AND logical_model_id = ? LIMIT 1').get(p.id, logical.id) as any
assert.ok(channel)
db.prepare("UPDATE ai_models SET status = 'disabled'").run()
db.prepare("UPDATE ai_models SET status = 'active', route_enabled = 1, supports_chat = 1 WHERE id = ?").run(channel.id)
db.prepare('DELETE FROM api_provider_keys').run()
const keyId = Number(db.prepare("INSERT INTO api_provider_keys(provider_id,name,encrypted_key,key_iv,key_tag,key_hint,priority,status) VALUES (?,'test','test-platform-key','','','test',1,'active')").run(p.id).lastInsertRowid)
db.prepare('UPDATE ai_logical_models SET sale_pricing = ? WHERE id = ?').run(JSON.stringify({ '1K': 0.1, '2K': 0.2, '4K': 0.3 }), logical.id)
const jobs = new Map<string, { status: string; prompt: string }>()
let submissions = 0
let chatCalls = 0
let base = ''
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const upstream = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => { body += c })
  req.on('end', () => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/v1/images/generations' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'Bearer test-platform-key')
      const prompt = JSON.parse(body).prompt
      const id = `task-${++submissions}`
      jobs.set(id, { status: 'in_progress', prompt })
      res.end(JSON.stringify({ id })); return
    }
    if (req.url?.startsWith('/v1/images/generations/')) {
      const id = req.url.split('/').pop()!
      const job = jobs.get(id)!
      res.end(JSON.stringify({ status: job.status, progress: job.status === 'completed' ? 100 : 40,
        ...(job.status === 'failed' ? { error: { code: 'MOCK_FAILED', message: '模拟上游失败' } } : {}),
        result: { data: job.status === 'completed' ? [{ url: `${base}/result.png` }] : [] } })); return
    }
    if (req.url === '/result.png') { res.setHeader('content-type', 'image/png'); res.end(png); return }
    if (req.url === '/v1/chat/completions') {
      chatCalls++; assert.equal(req.headers.authorization, 'Bearer test-platform-key')
      res.end(JSON.stringify({ choices: [{ message: { content: '文字模型测试通过' } }] })); return
    }
    if (req.url === '/v1/models') { res.end(JSON.stringify({ data: [{ id: 'mock' }] })); return }
    res.statusCode = 404; res.end('{}')
  })
})
upstream.listen(0, '127.0.0.1'); await new Promise<void>(r => upstream.once('listening', r))
base = `http://127.0.0.1:${(upstream.address() as any).port}`
db.prepare('UPDATE api_providers SET base_url = ? WHERE id = ?').run(base, p.id)
const app = express(); app.use(express.json())
app.use('/api/generations', generationsRouter); app.use('/api/admin/users', adminUsersRouter)
app.use('/api/admin/ai-config', adminAiConfigRouter); app.use('/api/points', pointsRouter)
app.use('/api/models', modelsRouter); app.use('/api/me', meRouter); app.use('/api/canvas-ai', canvasAiRouter)
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r))
const apiBase = `http://127.0.0.1:${(server.address() as any).port}/api`
const originalFetch = globalThis.fetch
const officialImageRequests: { quality: string; complexity: string }[] = []
// Reject unexpected external requests from provider or storage adapters.
globalThis.fetch = ((input: any, init: any) => {
  const url = String(input?.url ?? input)
  if (url === 'https://api.openai.com/v1/images/generations') {
    assert.equal(init.method, 'POST')
    const { quality, complexity } = JSON.parse(init.body)
    officialImageRequests.push({ quality, complexity })
    return Promise.resolve(Response.json({ data: [{ b64_json: png.toString('base64') }] }))
  }
  assert.match(url, /^http:\/\/127\.0\.0\.1:/, '测试禁止外网调用')
  return originalFetch(input, init)
}) as typeof fetch
async function api(method: string, pathname: string, body?: unknown, token = user) {
  const res = await fetch(apiBase + pathname, { method, headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, body: await res.json() as any }
}
const balance = () => (db.prepare('SELECT points FROM users WHERE id = ?').get(userId) as any).points
const taskCount = () => (db.prepare('SELECT COUNT(*) AS n FROM generation_tasks WHERE user_id = ?').get(userId) as any).n
const charge = (amount: number) => api('POST', `/admin/users/${userId}/points`, { amount, note: '测试' }, admin)
const request = { logicalModelId: logical.id, prompt: 'points test', aspectRatio: '1:1', resolution: '1K', n: 1 }
const submit = (extra: Record<string, unknown> = {}) => api('POST', '/generations', { ...request, ...extra })
async function settleAll(status = 'completed') {
  await waitForSyncTasks()
  for (const job of jobs.values()) job.status = status
  db.prepare("UPDATE generation_tasks SET updated_at = datetime('now','-20 seconds') WHERE status NOT IN ('completed','failed')").run()
  await sweepUserRelayTasks(Date.now() + 60000)
  await waitForSyncTasks()
}
try {
  assert.equal((await charge(1)).status, 200); assert.equal(balance(), 1)
  assert.equal((await api('POST', `/admin/users/${userId}/points`, { amount: 1 })).status, 403)
  assert.equal((await api('POST', `/admin/users/${userId}/points`, { amount: 1 }, '')).status, 401)
  for (const amount of [0, 0.001, -2, '1']) assert.equal((await charge(amount as number)).status, 400)
  assert.equal((await charge(-0.25)).status, 200); assert.equal(balance(), 0.75)
  const catalog = (await api('GET', '/models/catalog?kind=image&billing=points')).body.data.models
  assert.equal(catalog.find((m: any) => m.id === logical.id).pricing['1K'], 0.1)
  assert.deepEqual(catalog.find((m: any) => m.id === logical.id).routes, [])
  const legacy = (await api('GET', '/models/catalog?kind=image')).body.data.models.find((m: any) => m.id === logical.id)
  assert.equal(legacy.pricing['1K'], 3); assert.ok(legacy.routes.length)
  assert.equal((await api('PUT', '/me/generation-mode', { mode: 'client_direct' })).status, 410)
  assert.equal((await api('PUT', `/me/relay-keys/${p.id}`, { apiKey: 'must-not-save' })).status, 410)
  const addedKey = await api('POST', '/admin/ai-config/keys', { provider_id: p.id, name: 'backup test key', key: 'test-backup-key', priority: 2 }, admin)
  assert.equal(addedKey.status, 200)
  const addedKeyId = addedKey.body.data.id
  assert.equal((await api('PATCH', `/admin/ai-config/keys/${addedKeyId}`, { status: 'disabled' }, admin)).status, 200)
  assert.equal((await api('DELETE', `/admin/ai-config/keys/${addedKeyId}`, undefined, admin)).status, 200)
  assert.equal((await api('POST', '/admin/ai-config/keys', { provider_id: p.id, key: 'unauthorized' })).status, 403)
  const tx = await api('GET', '/points/me'); assert.equal(tx.body.archived, undefined)
  assert.equal(tx.body.data.total_recharged, 1)
  for (const n of [0, -1, 1.5, 6]) assert.equal((await submit({ n })).status, 400)
  assert.equal(taskCount(), 0)
  // Old preferences and caller-supplied billing flags cannot bypass charging.
  db.prepare("UPDATE users SET generation_call_mode = 'client_direct' WHERE id = ?").run(userId)
  const first = await submit({ client_direct: 1, user_relay: 1, points_cost: 0 })
  assert.equal(first.status, 200); assert.equal(first.body.data.callMode, 'server_relay'); assert.equal(first.body.data.billingMode, 'points')
  assert.equal(balance(), 0.65)
  const id = first.body.data.tasks[0].id
  assert.deepEqual(db.prepare('SELECT client_direct,user_relay,points_cost FROM generation_tasks WHERE id = ?').get(id), { client_direct: 0, user_relay: 0, points_cost: 0.1 })
  assert.equal((await api('POST', `/generations/${id}/client-complete`, { resultUrls: ['/fake.png'] })).status, 409)
  await waitForSyncTasks()
  assert.equal((await api('PATCH', `/admin/ai-config/keys/${keyId}`, { key: 'replacement' }, admin)).status, 409)
  assert.equal((await api('DELETE', `/admin/ai-config/keys/${keyId}`, undefined, admin)).status, 409)
  // Price change does not change original refund.
  db.prepare('UPDATE ai_logical_models SET sale_pricing = ? WHERE id = ?').run(JSON.stringify({ '1K': 0.2, '2K': 0.2, '4K': 0.3 }), logical.id)
  await settleAll('failed'); assert.equal(balance(), 0.75)
  await api('GET', `/generations/${id}/status`); await api('GET', `/generations/${id}/status`)
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM points_transactions WHERE reason='refund' AND reference_id=?").get(id) as any).n, 1)
  db.prepare('UPDATE users SET points = 0.4 WHERE id = ?').run(userId)
  const concurrent = await Promise.all([submit({ n: 2 }), submit({ n: 2 })])
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 402]); assert.equal(balance(), 0)
  await waitForSyncTasks()
  const active = db.prepare("SELECT id, provider_task_id FROM generation_tasks WHERE status NOT IN ('completed','failed') ORDER BY id").all() as any[]
  jobs.get(active[0].provider_task_id)!.status = 'completed'; jobs.get(active[1].provider_task_id)!.status = 'failed'
  db.prepare("UPDATE generation_tasks SET updated_at = datetime('now','-20 seconds') WHERE status NOT IN ('completed','failed')").run()
  // No status endpoint is called: simulate browser closed.
  await sweepUserRelayTasks(Date.now() + 120000); await waitForSyncTasks()
  assert.equal(balance(), 0.2)
  const done = db.prepare('SELECT status,result_image_urls FROM generation_tasks WHERE id=?').get(active[0].id) as any
  assert.equal(done.status, 'completed'); assert.match(done.result_image_urls, /api\/files\/results/)
  const countBeforeRestart = submissions
  const restart = await submit(); await waitForSyncTasks()
  const restartTask = db.prepare('SELECT provider_task_id FROM generation_tasks WHERE id=?').get(restart.body.data.tasks[0].id) as any
  jobs.get(restartTask.provider_task_id)!.status = 'completed'
  sweepOrphanTasks(); await settleAll()
  assert.equal(submissions, countBeforeRestart + 1, '恢复已有上游任务不能重复提交')
  assert.equal(balance(), 0)
  // Simulate a crash after sending a request but before receiving its upstream ID.
  await charge(0.2)
  const uncertain = await submit(); await waitForSyncTasks()
  const uncertainId = uncertain.body.data.tasks[0].id
  db.prepare('UPDATE generation_tasks SET provider_task_id=NULL WHERE id=?').run(uncertainId)
  const sentBeforeRestart = submissions
  sweepOrphanTasks(); await waitForSyncTasks()
  assert.equal(submissions, sentBeforeRestart)
  assert.equal((db.prepare('SELECT error_code FROM generation_tasks WHERE id=?').get(uncertainId) as any).error_code, 'RESTART_UNCONFIRMED')
  assert.equal(balance(), 0.2)
  await charge(-0.2)
  const chat = await api('POST', '/canvas-ai/chat', { channelModelId: channel.id, messages: [{ role: 'user', content: 'test' }] })
  assert.equal(chat.status, 200); assert.equal(chat.body.data.text, '文字模型测试通过'); assert.equal(chatCalls, 1); assert.equal(balance(), 0)
  db.prepare("INSERT INTO system_config(key,value) VALUES('points_billing_maintenance','1')").run()
  assert.equal((await submit()).status, 503); assert.equal((await charge(1)).status, 503)
  db.prepare("DELETE FROM system_config WHERE key='points_billing_maintenance'").run()
  // Reset testing uses another database, preserving all integration fixtures.
  const reset = new Database(':memory:')
  reset.exec(`CREATE TABLE system_config(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE users(id INTEGER PRIMARY KEY,points REAL,updated_at TEXT);
    CREATE TABLE generation_tasks(status TEXT); CREATE TABLE points_transactions(user_id INTEGER,amount REAL,balance_after REAL,reason TEXT,reference_type TEXT,note TEXT);
    INSERT INTO users VALUES(1,12.34,NULL),(2,0,NULL),(3,-0.2,NULL);`)
  assert.equal(previewPointsReset(reset).affectedUsers, 2)
  assert.throws(() => applyPointsReset(reset), /暂停/)
  reset.exec("INSERT INTO system_config VALUES('points_billing_maintenance','1'); INSERT INTO generation_tasks VALUES('submitted')")
  assert.throws(() => applyPointsReset(reset), /未结束/)
  reset.exec("DELETE FROM generation_tasks")
  assert.equal(applyPointsReset(reset).changed, 2)
  assert.equal((reset.prepare('SELECT SUM(points) AS n FROM users').get() as any).n, 0)
  assert.equal((reset.prepare('SELECT COUNT(*) AS n FROM points_transactions').get() as any).n, 2)
  reset.exec('UPDATE users SET points=10 WHERE id=1')
  assert.equal(applyPointsReset(reset).changed, 0)
  assert.equal((reset.prepare('SELECT points FROM users WHERE id=1').get() as any).points, 10)
  const cliPath = path.join(dir, 'cli-reset.db')
  await reset.backup(cliPath)
  const cliDb = new Database(cliPath)
  cliDb.prepare("DELETE FROM system_config WHERE key='points_restore_balance_reset_v1'").run()
  cliDb.prepare('UPDATE users SET points=7.89 WHERE id=1').run()
  cliDb.close()
  const runReset = (...flags: string[]) => JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/reset-points-balances.ts', '--db', cliPath, ...flags], { encoding: 'utf8' }))
  assert.equal(runReset().totalBalance, 7.89)
  const applied = runReset('--apply')
  assert.equal(applied.changed, 1); assert.ok(fs.existsSync(applied.backup))
  const backupDb = new Database(applied.backup, { readonly: true })
  assert.equal((backupDb.prepare('SELECT points FROM users WHERE id=1').get() as any).points, 7.89)
  backupDb.close()
  const recharged = new Database(cliPath)
  recharged.prepare('UPDATE users SET points=9.99 WHERE id=1').run(); recharged.close()
  assert.equal(runReset('--apply').alreadyApplied, true)
  const finalDb = new Database(cliPath, { readonly: true })
  assert.equal((finalDb.prepare('SELECT points FROM users WHERE id=1').get() as any).points, 9.99)
  finalDb.close()
  reset.close()

  const sunburst = db.prepare(`
    SELECT l.id, p.id AS provider_id, m.id AS channel_id FROM ai_logical_models l
    JOIN ai_models m ON m.logical_model_id = l.id JOIN api_providers p ON p.id = m.provider_id
    WHERE l.code = 'gpt-image-2.6-sunburst' AND p.code = 'openai-official'
  `).get() as { id: number; provider_id: number; channel_id: number }
  db.prepare("UPDATE ai_models SET status='active' WHERE provider_id=? AND logical_model_id=?").run(sunburst.provider_id, sunburst.id)
  db.prepare("INSERT INTO api_provider_keys(provider_id,name,encrypted_key,key_iv,key_tag) VALUES (?,'sunburst','test-only','','')").run(sunburst.provider_id)
  assert.equal((await charge(1)).status, 200)
  const permissionPath = `/admin/users/${userId}`
  const secondId = Number(db.prepare(`
    INSERT INTO users (username,password_hash,points) VALUES ('sunburst-ungranted','unused',1)
  `).run().lastInsertRowid)
  const second = signToken({ userId: secondId, username: 'sunburst-ungranted', role: 'user' })
  const hasSunburst = async (billing: string, token = user) => {
    const response = await api('GET', `/models/catalog?kind=image${billing}`, undefined, token)
    assert.equal(response.status, 200)
    assert.ok(response.body.data.models.some((model: any) => model.id === logical.id))
    return response.body.data.models.some((model: any) => model.id === sunburst.id)
  }
  assert.equal(await hasSunburst('&billing=points'), false)
  assert.equal(await hasSunburst(''), false)
  assert.equal((await api('PUT', permissionPath, { sunburst_enabled: true })).status, 403)
  assert.equal((await api('PUT', permissionPath, { sunburst_enabled: 'true' }, admin)).status, 400)
  assert.equal((await api('PATCH', `/admin/ai-config/logical-models/${sunburst.id}`, { status: 'active' }, admin)).status, 400)

  // 旧版本可能将逻辑模型设为关闭。新版恢复模型定义，用户权限仍默认关闭。
  db.prepare("UPDATE ai_logical_models SET status='disabled' WHERE id=?").run(sunburst.id)
  syncCanonicalLogicalModels()
  assert.equal(await hasSunburst('&billing=points'), false)
  assert.equal((await submit({ logicalModelId: sunburst.id })).status, 403)
  assert.equal((await submit({ logicalModelId: undefined, channelModelId: sunburst.channel_id })).status, 403)
  assert.equal((await api('PUT', permissionPath, { sunburst_enabled: true }, admin)).status, 200)
  syncCanonicalLogicalModels()
  assert.equal(await hasSunburst('&billing=points'), true)
  assert.equal(await hasSunburst(''), true)
  assert.equal(await hasSunburst('&billing=points', second), false)
  assert.equal(await hasSunburst('', second), false)
  assert.equal(await hasSunburst('&billing=points', admin), false)
  assert.equal((await api('POST', '/generations', { ...request, logicalModelId: sunburst.id }, second)).status, 403)
  assert.equal((await api('GET', '/me')).body.data.sunburst_enabled, true)
  assert.equal((await api('PUT', permissionPath, { image_enabled: false }, admin)).status, 200)
  assert.equal(await hasSunburst('&billing=points'), false)
  assert.equal((await submit({ logicalModelId: sunburst.id })).status, 403)
  assert.equal((await api('PUT', permissionPath, { image_enabled: true }, admin)).status, 200)
  const beforeInvalid = balance()
  assert.equal((await submit({ logicalModelId: sunburst.id, quality: 'auto' })).status, 400)
  assert.equal(balance(), beforeInvalid)
  assert.deepEqual(officialImageRequests, [])
  for (const [options, expected] of [
    [{}, { quality: 'high', complexity: 'medium' }],
    [{ quality: 'max', complexity: 'low' }, { quality: 'max', complexity: 'medium' }], // 兼容仍提交复杂度的旧页面
  ]) {
    const run = await submit({ logicalModelId: sunburst.id, ...options })
    assert.equal(run.status, 200)
    await waitForSyncTasks()
    assert.deepEqual(officialImageRequests.at(-1), expected)
    const task = db.prepare('SELECT status,image_quality AS quality,image_complexity AS complexity FROM generation_tasks WHERE id=?')
      .get(run.body.data.tasks[0].id)
    assert.deepEqual(task, { status: 'completed', ...expected })
  }
  const closed = await api('PUT', permissionPath, { sunburst_enabled: false }, admin)
  assert.equal(closed.status, 200)
  syncCanonicalLogicalModels()
  assert.equal(await hasSunburst('&billing=points'), false)
  assert.equal(await hasSunburst(''), false)
  const beforeBlockedSubmit = { tasks: taskCount(), points: balance(), upstream: officialImageRequests.length }
  assert.equal((await submit({ logicalModelId: sunburst.id })).status, 403)
  assert.deepEqual({ tasks: taskCount(), points: balance(), upstream: officialImageRequests.length }, beforeBlockedSubmit)
  console.log('[PASS] Sunburst 默认关闭、逐用户授权隔离、目录与提交拦截、启动保留状态')
  console.log('[PASS] Sunburst 画质档位、固定复杂度、旧请求兼容与任务保存')
  console.log('[PASS] 调账权限、精度、余额校验、目录双合约与停用用户 Key 接口')
  console.log('[PASS] 平台扣费不可绕过、并发不透支、逐张退款、改价快照、终态幂等')
  console.log('[PASS] 关页后台完成、已有任务重启恢复不重复提交、文字 AI 免费')
  console.log('[PASS] 维护拦截、清零守卫／流水／幂等、保留后续充值')
} finally {
  globalThis.fetch = originalFetch
  await new Promise<void>(r => server.close(() => r()))
  await new Promise<void>(r => upstream.close(() => r()))
  db.close()
}
