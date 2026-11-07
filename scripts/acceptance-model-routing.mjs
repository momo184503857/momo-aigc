#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'
import Database from 'better-sqlite3'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const freePort = () => new Promise((resolve) => {
  const server = net.createServer()
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port
    server.close(() => resolve(port))
  })
})

function mockChannel({ succeeds }) {
  const calls = []
  const requests = []
  const server = http.createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`)
    if (req.method === 'POST' && req.url === '/v1/images/generations') {
      calls.push(req.headers.authorization || '')
      req.on('data', () => {})
      req.on('end', () => {
        res.setHeader('content-type', 'application/json')
        if (!succeeds.value) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: { message: 'mock channel failed' } }))
        } else {
          res.end(JSON.stringify({ data: [{ b64_json: Buffer.from('mock-image').toString('base64') }] }))
        }
      })
      return
    }
    res.statusCode = 404
    res.end()
  })
  return { server, calls, requests }
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return server.address().port
}

async function api(base, method, pathname, token, body) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, data: await response.json() }
}

async function waitForServer(base) {
  for (let i = 0; i < 80; i++) {
    try {
      const result = await api(base, 'POST', '/api/auth/login', '', { username: 'admin', password: 'admin123' })
      if (result.status === 200) return result.data.data.token
    } catch {}
    await sleep(100)
  }
  throw new Error('test server did not start')
}

async function waitTask(base, token, id) {
  for (let i = 0; i < 100; i++) {
    const result = await api(base, 'GET', `/api/generations/${id}/status`, token)
    if (['completed', 'failed'].includes(result.data.data.status)) return result.data.data
    await sleep(50)
  }
  throw new Error(`task ${id} did not finish`)
}

const dir = mkdtempSync(path.join(tmpdir(), 'momoaigc-routing-'))
const dbPath = path.join(dir, 'test.db')
const firstState = { value: false }
const secondState = { value: true }
const first = mockChannel({ succeeds: firstState })
const second = mockChannel({ succeeds: secondState })
const firstPort = await listen(first.server)
const secondPort = await listen(second.server)
const appPort = await freePort()
const app = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, MOMO_DB_PATH: dbPath, PORT: String(appPort) },
  stdio: ['ignore', 'ignore', 'pipe'],
})
let stderr = ''
app.stderr.on('data', (chunk) => { stderr += chunk })

try {
  const base = `http://127.0.0.1:${appPort}`
  const token = await waitForServer(base)
  const db = new Database(dbPath)
  db.prepare(`UPDATE users SET points = 100 WHERE username = 'admin'`).run()
  db.prepare(`UPDATE ai_models SET status = 'disabled' WHERE supports_image_gen = 1`).run()
  const logical = db.prepare(`SELECT id FROM ai_logical_models WHERE code = 'gpt-image-2'`).get()
  db.prepare(`UPDATE ai_logical_models SET sale_pricing = ? WHERE id = ?`).run(JSON.stringify({ '1K': 2.5, '2K': 3, '4K': 4 }), logical.id)

  const insertProvider = db.prepare(`INSERT INTO api_providers (code, name, base_url, adapter, status) VALUES (?, ?, ?, 'openai_image', 'active')`)
  const p1 = Number(insertProvider.run('route-cheap', 'Cheap', `http://127.0.0.1:${firstPort}`).lastInsertRowid)
  const p2 = Number(insertProvider.run('route-backup', 'Backup', `http://127.0.0.1:${secondPort}`).lastInsertRowid)
  const insertKey = db.prepare(`
    INSERT INTO api_provider_keys (provider_id, name, encrypted_key, key_iv, key_tag, key_hint, priority, status)
    VALUES (?, ?, ?, '', '', 'test', ?, 'active')
  `)
  insertKey.run(p1, 'primary', 'cheap-primary', 1)
  insertKey.run(p1, 'secondary-must-not-run', 'cheap-secondary', 2)
  insertKey.run(p2, 'primary', 'backup-primary', 1)
  const insertModel = db.prepare(`
    INSERT INTO ai_models
      (provider_id, model_id, display_name, supports_vision, supports_image_gen, logical_model_id, cost_pricing, status)
    VALUES (?, ?, ?, 1, 1, ?, ?, 'active')
  `)
  insertModel.run(p1, 'cheap-model', 'Cheap model', logical.id, JSON.stringify({ '1K': 1 }))
  const created = await api(base, 'POST', '/api/admin/ai-config/models', token, {
    provider_id: p2, model_id: 'backup-model', display_name: 'Backup model',
    supports_vision: true, supports_image_gen: true, logical_model_id: logical.id,
  })
  assert.equal(created.status, 200, JSON.stringify(created.data))
  const backupId = created.data.data.id
  assert.equal(created.data.data.cost_pricing, null)
  const partial = await api(base, 'PATCH', `/api/admin/ai-config/models/${backupId}`, token, { cost_pricing: { '2K': 2 } })
  assert.equal(partial.status, 200)
  const invalid = await api(base, 'PATCH', `/api/admin/ai-config/models/${backupId}`, token, { cost_pricing: { '1K': -1 } })
  assert.equal(invalid.status, 400)
  const cleared = await api(base, 'PATCH', `/api/admin/ai-config/models/${backupId}`, token, { cost_pricing: null })
  assert.equal(cleared.status, 200)

  const catalog = await api(base, 'GET', '/api/models/catalog?kind=image&billing=points', token)
  assert.equal(catalog.status, 200)
  assert.ok(Array.isArray(catalog.data.data.models))
  assert.equal(catalog.data.data.platform, undefined)
  assert.equal(JSON.stringify(catalog.data).includes('Cheap'), false)
  assert.deepEqual(catalog.data.data.models.find((model) => model.id === logical.id).capabilities.resolutions, ['1K', '2K', '4K'])

  const submit = await api(base, 'POST', '/api/generations', token, {
    logicalModelId: logical.id, prompt: 'routing test', aspectRatio: '1:1', resolution: '1K', n: 1,
  })
  assert.equal(submit.status, 200)
  const taskId = submit.data.data.tasks[0].id
  let completed
  try {
    completed = await waitTask(base, token, taskId)
  } catch (error) {
    console.error({ firstRequests: first.requests, secondRequests: second.requests, stderr })
    throw error
  }
  assert.equal(completed.status, 'completed')
  const attempts = db.prepare(`SELECT provider_id, status, cost_price FROM generation_route_attempts WHERE task_id = ? ORDER BY attempt_no`).all(taskId)
  assert.deepEqual(attempts, [
    { provider_id: p1, status: 'failed', cost_price: 1 },
    { provider_id: p2, status: 'succeeded', cost_price: null },
  ])
  assert.deepEqual(first.calls, ['Bearer cheap-primary'])
  assert.deepEqual(second.calls, ['Bearer backup-primary'])
  assert.equal(db.prepare(`SELECT points FROM users WHERE username = 'admin'`).get().points, 97.5)

  secondState.value = false
  const failedSubmit = await api(base, 'POST', '/api/generations', token, {
    logicalModelId: logical.id, prompt: 'all fail test', aspectRatio: '1:1', resolution: '1K', n: 1,
  })
  const failedTaskId = failedSubmit.data.data.tasks[0].id
  const failed = await waitTask(base, token, failedTaskId)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.errorCode, 'ROUTES_EXHAUSTED')
  assert.equal(db.prepare(`SELECT points FROM users WHERE username = 'admin'`).get().points, 97.5)
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM generation_route_attempts WHERE task_id = ?`).get(failedTaskId).count, 2)

  const unusedLogical = db.prepare(`SELECT id FROM ai_logical_models WHERE code = 'gemini-nano-banana-2.1'`).get()
  assert.equal((await api(base, 'DELETE', `/api/admin/ai-config/logical-models/${unusedLogical.id}`, '')).status, 401)
  assert.equal((await api(base, 'DELETE', '/api/admin/ai-config/logical-models/invalid', token)).status, 400)
  const linkedModelCount = db.prepare(`SELECT COUNT(*) AS count FROM ai_models WHERE logical_model_id = ?`).get(logical.id).count
  assert.ok(linkedModelCount > 0)
  assert.equal((await api(base, 'DELETE', `/api/admin/ai-config/logical-models/${logical.id}`, token)).status, 200)
  assert.ok(db.prepare(`SELECT deleted_at FROM ai_logical_models WHERE id = ?`).get(logical.id).deleted_at)
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM ai_models WHERE logical_model_id = ?`).get(logical.id).count, linkedModelCount)
  assert.equal((await api(base, 'GET', '/api/models/catalog?kind=image&billing=points', token)).data.data.models.some((row) => row.id === logical.id), false)
  db.prepare(`UPDATE generation_tasks SET logical_model_id = ?, status = 'submitted' WHERE id = ?`).run(unusedLogical.id, failedTaskId)
  assert.equal((await api(base, 'DELETE', `/api/admin/ai-config/logical-models/${unusedLogical.id}`, token)).status, 200)
  assert.equal(db.prepare(`SELECT status FROM generation_tasks WHERE id = ?`).get(failedTaskId).status, 'submitted')
  db.prepare(`UPDATE generation_tasks SET status = 'failed' WHERE id = ?`).run(failedTaskId)
  assert.equal((await api(base, 'DELETE', `/api/admin/ai-config/logical-models/${unusedLogical.id}`, token)).status, 404)
  const logicalList = await api(base, 'GET', '/api/admin/ai-config/logical-models', token)
  assert.equal(logicalList.data.data.some((row) => row.id === unusedLogical.id), false)
  assert.equal((await api(base, 'PATCH', `/api/admin/ai-config/logical-models/${unusedLogical.id}`, token, { name: 'restore' })).status, 404)
  assert.equal((await api(base, 'POST', '/api/admin/ai-config/models', token, {
    provider_id: p2, model_id: 'deleted-logical-model', supports_vision: true, supports_image_gen: true, logical_model_id: unusedLogical.id,
  })).status, 400)
  assert.equal(db.prepare(`SELECT logical_model_id FROM generation_tasks WHERE id = ?`).get(failedTaskId).logical_model_id, unusedLogical.id)
  const textLogical = db.prepare(`SELECT id FROM ai_logical_models WHERE code = 'gpt-5.5'`).get()
  assert.equal((await api(base, 'DELETE', `/api/admin/ai-config/logical-models/${textLogical.id}`, token)).status, 200)
  const textCatalog = await api(base, 'GET', '/api/models/catalog?kind=text', token)
  assert.equal(textCatalog.data.data.platform.some((group) => group.models.some((model) => model.logicalCode === 'gpt-5.5')), false)

  // 模拟存量库的 NOT NULL 成本列，验证迁移保留历史尝试并允许未知成本。
  db.prepare(`UPDATE generation_route_attempts SET cost_price = 2 WHERE cost_price IS NULL`).run()
  const oldAttempts = db.prepare(`SELECT * FROM generation_route_attempts ORDER BY id`).all()
  const routeDdl = db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'generation_route_attempts'`).get().sql
  db.transaction(() => {
    db.exec(routeDdl.replace('generation_route_attempts', 'old_route_attempts').replace(/cost_price REAL\b/, 'cost_price REAL NOT NULL DEFAULT 0'))
    db.exec(`
      INSERT INTO old_route_attempts SELECT * FROM generation_route_attempts;
      DROP TABLE generation_route_attempts;
      ALTER TABLE old_route_attempts RENAME TO generation_route_attempts;
      CREATE INDEX idx_route_attempts_task ON generation_route_attempts(task_id, attempt_no);
    `)
  })()
  const migration = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    const { initAiProviderMigration } = await import('./server/src/db/migrateAiProvider.ts');
    const { syncCanonicalLogicalModels } = await import('./server/src/db/logicalModels.ts');
    const { db } = await import('./server/src/db/index.ts');
    try { initAiProviderMigration(); syncCanonicalLogicalModels(); } finally { db.close(); }
  `], { cwd: process.cwd(), env: { ...process.env, MOMO_DB_PATH: dbPath }, stdio: ['ignore', 'ignore', 'inherit'] })
  assert.equal(await new Promise((resolve, reject) => { migration.on('error', reject); migration.on('exit', resolve) }), 0)
  assert.deepEqual(db.prepare(`SELECT * FROM generation_route_attempts ORDER BY id`).all(), oldAttempts)
  assert.equal(db.pragma('table_info(generation_route_attempts)').find((column) => column.name === 'cost_price').notnull, 0)
  db.prepare(`UPDATE generation_route_attempts SET cost_price = NULL WHERE id = ?`).run(oldAttempts[0].id)
  assert.deepEqual(db.pragma('foreign_key_check'), [])
  const deletedLogical = db.prepare(`SELECT status, deleted_at FROM ai_logical_models WHERE id = ?`).get(unusedLogical.id)
  assert.equal(deletedLogical.status, 'disabled')
  assert.ok(deletedLogical.deleted_at)
  assert.equal((await api(base, 'GET', '/api/admin/ai-config/logical-models', token)).data.data.some((row) => row.id === unusedLogical.id), false)
  db.close()
  console.log('[PASS] 用户目录仅返回逻辑模型与统一售价')
  console.log('[PASS] 成本价可省略、部分填写、清空；非法负数仍被拒绝')
  console.log('[PASS] 未配置成本价的渠道可展示并参与路由，尝试成本记录为 NULL')
  console.log('[PASS] 首选渠道失败后直接切换备用渠道')
  console.log('[PASS] 同渠道第二把 Key 未被调用')
  console.log('[PASS] 售价只预扣一次，全部渠道失败全额退款')
  console.log('[PASS] 存量成本列迁移保留历史尝试、外键与未知成本记录')
  console.log('[PASS] 关联渠道和未完成任务不阻止逻辑模型删除，渠道与历史任务保留，目录移除且启动同步不恢复')
} finally {
  app.kill('SIGTERM')
  first.server.close()
  second.server.close()
  await sleep(100)
  if (stderr && app.exitCode && app.exitCode !== 0) process.stderr.write(stderr)
}
