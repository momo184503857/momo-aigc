/** 独立 SQLite 与本机 HTTP；不读取业务库，不调用邮件或付费渠道。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import express from 'express'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-user-activity-'))
process.env.MOMO_DB_PATH = path.join(dir, 'test.db')
process.env.JWT_SECRET = 'isolated-user-activity-test-only'
const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { initUserActivitySchema, createUserActivityRecorder, USER_ACTIVITY_INTERVAL_MS } = await import('../server/src/utils/userActivity.js')
const { authMiddleware } = await import('../server/src/middleware/auth.js')
const { authRouter } = await import('../server/src/routes/auth.js')
const { adminUsersRouter } = await import('../server/src/routes/admin/users.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { hashPassword } = await import('../server/src/utils/password.js')

const fixture = new Database(':memory:')
fixture.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, status TEXT, last_login_at TEXT, updated_at TEXT, points REAL);
  INSERT INTO users VALUES (1,'active','2026-11-07 01:00:00','2026-11-07 01:00:00',3.2),
    (2,'active',NULL,'2026-11-07 01:00:00',1), (3,'disabled',NULL,'2026-11-07 01:00:00',0);`)
initUserActivitySchema(fixture)
initUserActivitySchema(fixture)
fixture.exec(`CREATE TABLE activity_writes (user_id INTEGER);
  CREATE TRIGGER count_activity AFTER UPDATE OF last_active_at ON users
  BEGIN INSERT INTO activity_writes VALUES (NEW.id); END;`)
let clock = Date.parse('2026-11-09T10:00:00Z')
const record = createUserActivityRecorder(fixture, () => clock)
const activity = (id: number) => (fixture.prepare('SELECT last_active_at FROM users WHERE id=?').get(id) as any)?.last_active_at
const writes = () => (fixture.prepare('SELECT COUNT(*) n FROM activity_writes').get() as any).n
try {
  assert.equal(activity(1), null, '迁移不回填未知历史')
  record(1)
  assert.equal(activity(1), '2026-11-09 10:00:00.000')
  for (let i = 0; i < 100; i++) record(1)
  assert.equal(writes(), 1)
  clock += USER_ACTIVITY_INTERVAL_MS - 1
  record(1)
  assert.equal(writes(), 1)
  // 新记录器模拟重启：只等待原有时间剩余的间隔，不多延迟一整个窗口。
  const restarted = createUserActivityRecorder(fixture, () => clock)
  restarted(1)
  assert.equal(writes(), 1)
  clock += 1
  restarted(1)
  record(1)
  assert.equal(writes(), 2, '多个记录器在边界访问只写一次')
  assert.equal(activity(1), '2026-11-09 10:05:00.000')
  // 毫秒精度下重启也不能在 5 分钟前提前写入。
  clock += 123
  record(2)
  record(3)
  record(999)
  assert.equal(writes(), 3)
  assert.equal(activity(2), '2026-11-09 10:05:00.123')
  clock += USER_ACTIVITY_INTERVAL_MS - 1
  createUserActivityRecorder(fixture, () => clock)(2)
  assert.equal(activity(2), '2026-11-09 10:05:00.123')
  assert.equal(activity(3), null)
  assert.deepEqual(fixture.prepare('SELECT last_login_at, updated_at, points FROM users WHERE id=1').get(), {
    last_login_at: '2026-11-07 01:00:00', updated_at: '2026-11-07 01:00:00', points: 3.2,
  })
  const broken = new Database(':memory:')
  const retry = createUserActivityRecorder(broken, () => clock)
  assert.doesNotThrow(() => retry(1), '记录异常不能影响请求')
  broken.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,status TEXT,last_active_at TEXT); INSERT INTO users VALUES(1,'active',NULL)")
  clock += 30_000
  retry(1)
  assert.ok((broken.prepare('SELECT last_active_at FROM users').get() as any).last_active_at)
  broken.close()
  console.log('[PASS] 幂等迁移、首次与 5 分钟边界、重复访问、重启、跨记录器节流、账号隔离和异常降级')
} finally {
  fixture.close()
}

initSchema()
const password = 'user-activity-test-password'
const insert = db.prepare(`INSERT INTO users(username,password_hash,role,status,last_login_at,updated_at,points,email)
  VALUES (?,?,?,?,'2026-11-07 01:00:00','2026-11-07 01:00:00',3.2,?)`)
const add = (name: string, role = 'user', status = 'active') => Number(insert.run(name, hashPassword(password), role, status, `${name}@example.com`).lastInsertRowid)
const ids = { admin: add('activity-admin', 'admin'), user: add('activity-user'), invalid: add('activity-invalid'), disabled: add('activity-disabled', 'user', 'disabled'), login: add('activity-login'), code: add('activity-code') }
db.exec(`CREATE TABLE test_activity_writes(user_id INTEGER);
  CREATE TRIGGER test_count_activity AFTER UPDATE OF last_active_at ON users
  BEGIN INSERT INTO test_activity_writes VALUES(NEW.id); END;`)
const token = (id: number, role = 'user') => signToken({ userId: id, username: 'fixture', role })
const app = express()
app.use(express.json())
app.use('/auth', authRouter)
app.use('/admin/users', adminUsersRouter)
app.get('/ok', authMiddleware, (_req, res) => res.json({ ok: true }))
app.get('/fail', authMiddleware, (_req, res) => res.status(500).json({ error: 'fixture' }))
app.get('/forbidden', authMiddleware, (_req, res) => res.status(403).json({ error: 'fixture' }))
const server = app.listen(0, '127.0.0.1')
await new Promise<void>(resolve => server.once('listening', resolve))
const base = `http://127.0.0.1:${(server.address() as any).port}`
const get = (route: string, jwt?: string) => fetch(base + route, { headers: jwt ? { Authorization: `Bearer ${jwt}` } : {} })
const post = (route: string, body: unknown) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const userRow = (id: number) => db.prepare('SELECT last_active_at,last_login_at,updated_at,points FROM users WHERE id=?').get(id) as any
try {
  assert.equal((await get('/ok')).status, 401)
  assert.equal((await get('/ok', 'invalid-token')).status, 401)
  const before = userRow(ids.user)
  assert.equal((await get('/fail', token(ids.invalid))).status, 500)
  assert.equal((await get('/forbidden', token(ids.invalid))).status, 403)
  assert.equal(userRow(ids.invalid).last_active_at, null)
  await get('/ok', token(ids.disabled))
  assert.equal(userRow(ids.disabled).last_active_at, null)
  for (let i = 0; i < 5; i++) assert.equal((await get('/ok', token(ids.user))).status, 200)
  const after = userRow(ids.user)
  assert.ok(after.last_active_at)
  assert.deepEqual({ ...after, last_active_at: null }, before)
  assert.equal((db.prepare('SELECT COUNT(*) n FROM test_activity_writes WHERE user_id=?').get(ids.user) as any).n, 1)
  assert.equal((await post('/auth/login', { account: 'activity-login', password: 'wrong' })).status, 401)
  assert.equal(userRow(ids.login).last_active_at, null)
  assert.equal((await post('/auth/login', { account: 'activity-login', password })).status, 200)
  assert.ok(userRow(ids.login).last_active_at)
  assert.notEqual(userRow(ids.login).last_login_at, '2026-11-07 01:00:00')
  const emailCode = db.prepare(`INSERT INTO email_codes(email,code,purpose,expires_at) VALUES (?,?,?,datetime('now','+10 minutes'))`)
  emailCode.run('activity-code@example.com', '123456', 'login')
  assert.equal((await post('/auth/login-code', { email: 'activity-code@example.com', code: '123456' })).status, 200)
  assert.ok(userRow(ids.code).last_active_at)
  emailCode.run('new-activity@example.com', '654321', 'register')
  const registration = await post('/auth/register', { email: 'new-activity@example.com', code: '654321', password })
  assert.equal(registration.status, 200)
  const newId = (await registration.json() as any).data.user.id
  assert.ok(userRow(newId).last_active_at)
  assert.equal((await get('/admin/users', token(ids.user))).status, 403)
  await get('/ok', token(ids.admin, 'admin'))
  // 排序固定在一个节流窗口内，后台访问自身不会改变测试排序。
  db.prepare('UPDATE users SET last_active_at=? WHERE id=?').run('2026-11-08 01:00:00', ids.admin)
  for (const direction of ['asc', 'desc']) {
    const response = await get(`/admin/users?sort=last_active_at&order=${direction}&pageSize=100`, token(ids.admin, 'admin'))
    assert.equal(response.status, 200)
    const rows = (await response.json() as any).data.list
    const expected = db.prepare(`SELECT id FROM users ORDER BY last_active_at ${direction}, id`).all() as any[]
    const stamps = rows.map((u: any) => u.last_active_at)
    assert.deepEqual(stamps, expected.map(u => userRow(u.id).last_active_at))
  }
  console.log('[PASS] 有效访问、失败响应、无效凭证、禁用账号、三种登录入口、旧登录时间保留、后台权限与活跃排序')
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
