import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import {
  bindClientDirectProviderTask,
  CLIENT_DIRECT_ORPHAN_CODE,
  CLIENT_DIRECT_ORPHAN_MESSAGE,
  CLIENT_DIRECT_ORPHAN_TIMEOUT_MIN,
  failStuckClientDirectTasks,
} from '../server/src/utils/clientDirectOrphan.ts'
import {
  CLIENT_REPORT_ATTEMPTS,
  CLIENT_REPORT_DELAYS_MS,
  isRetryableReportError,
  progressLostMessage,
  retryReport,
} from '../src/services/clientReport.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function openDb() {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE generation_tasks (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      client_direct INTEGER NOT NULL DEFAULT 0,
      provider_task_id TEXT,
      error_code TEXT,
      error_message TEXT,
      points_cost INTEGER NOT NULL DEFAULT 0,
      progress INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT
    );
  `)
  return db
}

function insert(db: Database.Database, row: {
  id: number
  userId?: number
  status?: string
  clientDirect?: number
  providerTaskId?: string | null
  createdAt: string
  points?: number
}) {
  db.prepare(`
    INSERT INTO generation_tasks (
      id, user_id, status, client_direct, provider_task_id, points_cost, progress, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ${row.createdAt})
  `).run(
    row.id,
    row.userId ?? 7,
    row.status ?? 'submitted',
    row.clientDirect ?? 1,
    row.providerTaskId ?? null,
    row.points ?? 0,
  )
}

test('client_direct submitted without provider_task_id fails after the short timeout', () => {
  const db = openDb()
  insert(db, { id: 1, createdAt: "datetime('now', '-4 minutes')" })
  insert(db, { id: 2, createdAt: "datetime('now', '-2 minutes')" })
  insert(db, { id: 3, createdAt: "datetime('now', '-3 minutes')" })
  insert(db, { id: 4, createdAt: "datetime('now', '-10 minutes')", providerTaskId: 'upstream-kept' })
  insert(db, { id: 5, createdAt: "datetime('now', '-10 minutes')", clientDirect: 0 })
  insert(db, { id: 6, createdAt: "datetime('now', '-10 minutes')", status: 'completed' })
  insert(db, { id: 7, createdAt: "datetime('now', '-10 minutes')", status: 'in_progress' })
  insert(db, { id: 8, createdAt: "datetime('now', '-10 minutes')", status: 'failed' })

  const failed = failStuckClientDirectTasks(db)
  assert.equal(failed, 3)
  assert.equal(CLIENT_DIRECT_ORPHAN_TIMEOUT_MIN, 3)

  const rows = db.prepare(`SELECT id, status, error_code, error_message, provider_task_id, points_cost FROM generation_tasks ORDER BY id`).all() as Array<{
    id: number
    status: string
    error_code: string | null
    error_message: string | null
    provider_task_id: string | null
    points_cost: number
  }>
  const byId = new Map(rows.map((row) => [row.id, row]))

  for (const id of [1, 3, 7]) {
    const row = byId.get(id)!
    assert.equal(row.status, 'failed', `task ${id} should fail`)
    assert.equal(row.error_code, CLIENT_DIRECT_ORPHAN_CODE)
    assert.equal(row.error_message, CLIENT_DIRECT_ORPHAN_MESSAGE)
    assert.match(row.error_message, /生产中/)
    assert.equal(row.provider_task_id, null)
    assert.equal(row.points_cost, 0)
  }

  assert.equal(byId.get(2)!.status, 'submitted', 'younger than the timeout stays submitted')
  assert.equal(byId.get(4)!.status, 'submitted')
  assert.equal(byId.get(4)!.provider_task_id, 'upstream-kept')
  assert.equal(byId.get(5)!.status, 'submitted', 'server-routed tasks are not this sweeper')
  assert.equal(byId.get(6)!.status, 'completed')
  assert.equal(byId.get(8)!.status, 'failed')
  assert.equal(byId.get(8)!.error_code, null)

  assert.equal(failStuckClientDirectTasks(db), 0)
})

test('binding a known upstream id resumes a stuck client_direct task', () => {
  const db = openDb()
  insert(db, { id: 11, createdAt: "datetime('now', '-10 minutes')", status: 'failed' })
  db.prepare(`UPDATE generation_tasks SET error_code = ?, error_message = ? WHERE id = 11`).run(
    CLIENT_DIRECT_ORPHAN_CODE,
    CLIENT_DIRECT_ORPHAN_MESSAGE,
  )

  assert.deepEqual(bindClientDirectProviderTask(db, 11, 7, '  '), { ok: false, status: 400, error: '请填写上游任务号' })
  assert.equal(bindClientDirectProviderTask(db, 11, 7, 'has space').ok, false)
  assert.deepEqual(bindClientDirectProviderTask(db, 11, 99, 'toapis_1'), { ok: false, status: 404, error: '任务不存在' })

  insert(db, { id: 12, createdAt: "datetime('now')", clientDirect: 0, status: 'failed' })
  assert.equal(bindClientDirectProviderTask(db, 12, 7, 'toapis_1').ok, false)

  const bound = bindClientDirectProviderTask(db, 11, 7, ' toapis_25958 ')
  assert.deepEqual(bound, { ok: true })
  const row = db.prepare(`SELECT status, provider_task_id, error_code, error_message, progress FROM generation_tasks WHERE id = 11`).get() as {
    status: string
    provider_task_id: string
    error_code: string | null
    error_message: string | null
    progress: number
  }
  assert.equal(row.status, 'in_progress')
  assert.equal(row.provider_task_id, 'toapis_25958')
  assert.equal(row.error_code, null)
  assert.equal(row.error_message, null)
  assert.equal(row.progress, 5)

  assert.equal(bindClientDirectProviderTask(db, 11, 7, 'other').ok, false)

  insert(db, { id: 13, createdAt: "datetime('now')", status: 'completed' })
  assert.equal(bindClientDirectProviderTask(db, 13, 7, 'toapis_done').ok, false)
  assert.equal(
    (db.prepare(`SELECT provider_task_id FROM generation_tasks WHERE id = 13`).get() as { provider_task_id: string | null }).provider_task_id,
    null,
  )
})

test('client progress and fail reports retry 5xx and network errors only', async () => {
  assert.equal(isRetryableReportError({ response: { status: 502 } }), true)
  assert.equal(isRetryableReportError({ response: { status: 503 } }), true)
  assert.equal(isRetryableReportError({ code: 'ERR_NETWORK', message: 'Network Error' }), true)
  assert.equal(isRetryableReportError({ response: { status: 400 } }), false)
  assert.equal(isRetryableReportError({ response: { status: 409 } }), false)

  const waits: number[] = []
  let calls = 0
  const value = await retryReport(async () => {
    calls += 1
    if (calls < 3) throw { response: { status: 502 }, message: 'bad gateway' }
    return 'ok'
  }, async (ms) => { waits.push(ms) })
  assert.equal(value, 'ok')
  assert.equal(calls, 3)
  assert.deepEqual(waits, CLIENT_REPORT_DELAYS_MS.slice(0, 2))

  let rejected = 0
  await assert.rejects(
    retryReport(async () => {
      rejected += 1
      throw { response: { status: 400 }, message: 'bad request' }
    }, async () => { throw new Error('should not wait') }),
  )
  assert.equal(rejected, 1)

  let networkCalls = 0
  const networkWaits: number[] = []
  await assert.rejects(
    retryReport(async () => {
      networkCalls += 1
      throw new Error('Network Error')
    }, async (ms) => { networkWaits.push(ms) }),
    (error: unknown) => error instanceof Error && error.message === 'Network Error',
  )
  assert.equal(networkCalls, CLIENT_REPORT_ATTEMPTS)
  assert.equal(networkWaits.length, CLIENT_REPORT_ATTEMPTS - 1)
  assert.match(progressLostMessage('toapis_25958'), /toapis_25958/)
  assert.match(progressLostMessage('toapis_25958'), /生产中/)
})

test('status polling and bind route are wired to the orphan helper', () => {
  const route = fs.readFileSync(path.join(root, 'server/src/routes/generations.ts'), 'utf8')
  const client = fs.readFileSync(path.join(root, 'src/services/clientGeneration.ts'), 'utf8')
  const api = fs.readFileSync(path.join(root, 'src/services/generationApi.ts'), 'utf8')
  assert.match(route, /sweepClientDirectOrphans\(\)/)
  assert.match(route, /client-bind/)
  assert.match(route, /bindClientDirectProviderTask/)
  assert.match(client, /ClientReportError/)
  assert.match(client, /clientFail/)
  assert.match(api, /retryReport/)
})
