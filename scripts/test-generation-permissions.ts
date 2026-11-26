/** 图片 / 视频权限：迁移默认值、创建默认值、接口 403，以及页面入口。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-permissions-'))
process.env.MOMO_DB_PATH = path.join(directory, 'test.db')
process.env.JWT_SECRET = 'permissions-test-secret'

const { migrateGenerationPermissions } = await import('../server/src/db/generationPermissions.js')
const memory = new Database(':memory:')
memory.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user')`)
memory.prepare(`INSERT INTO users (username, role) VALUES ('legacy-admin', 'admin')`).run()
migrateGenerationPermissions(memory)
migrateGenerationPermissions(memory)
const legacy = memory.prepare(`SELECT image_enabled, video_enabled, sunburst_enabled, role FROM users WHERE username = 'legacy-admin'`).get() as {
  image_enabled: number
  video_enabled: number
  sunburst_enabled: number
  role: string
}
assert.equal(legacy.image_enabled, 1)
assert.equal(legacy.video_enabled, 0)
assert.equal(legacy.sunburst_enabled, 0)
assert.equal(legacy.role, 'admin')
memory.close()

const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { adminUsersRouter } = await import('../server/src/routes/admin/users.js')
const { meRouter } = await import('../server/src/routes/me.js')
const { generationsRouter } = await import('../server/src/routes/generations.js')
const { designAgentRouter } = await import('../server/src/routes/design-agent.js')
const express = (await import('express')).default

initSchema()
const inserted = db.prepare(
  `INSERT INTO users (username, password_hash, role, email, nickname) VALUES ('registered', 'x', 'user', 'registered@example.com', 'registered')`,
).run()
const registered = db.prepare(`SELECT image_enabled, video_enabled FROM users WHERE id = ?`).get(inserted.lastInsertRowid) as {
  image_enabled: number
  video_enabled: number
}
assert.equal(registered.image_enabled, 1)
assert.equal(registered.video_enabled, 0)

const adminId = Number(db.prepare(
  `INSERT INTO users (username, password_hash, role, status) VALUES ('perm-admin', 'x', 'admin', 'active')`,
).run().lastInsertRowid)
const adminToken = signToken({ userId: adminId, username: 'perm-admin', role: 'admin' })

const app = express()
app.use(express.json())
app.use('/api/admin/users', adminUsersRouter)
app.use('/api/me', meRouter)
app.use('/api/generations', generationsRouter)
app.use('/api/design/agent', designAgentRouter)
const server = app.listen(0, '127.0.0.1')
await new Promise<void>((resolve) => server.once('listening', () => resolve()))
const port = (server.address() as { port: number }).port

async function call(pathname: string, token: string, method = 'GET', body?: unknown) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await response.json() as { success: boolean; error?: string; data?: any }
  return { status: response.status, json }
}

try {
  const created = await call('/api/admin/users', adminToken, 'POST', { username: 'new-user', password: 'secret12' })
  assert.equal(created.status, 200)
  assert.equal(created.json.data.image_enabled, true)
  assert.equal(created.json.data.video_enabled, false)
  assert.equal(created.json.data.sunburst_enabled, false)
  const createdRow = db.prepare(`SELECT image_enabled, video_enabled FROM users WHERE username = 'new-user'`).get() as {
    image_enabled: number
    video_enabled: number
  }
  assert.equal(createdRow.image_enabled, 1)
  assert.equal(createdRow.video_enabled, 0)

  const custom = await call('/api/admin/users', adminToken, 'POST', {
    username: 'custom-user', password: 'secret12', image_enabled: false, video_enabled: true,
  })
  assert.equal(custom.status, 200)
  assert.equal(custom.json.data.image_enabled, false)
  assert.equal(custom.json.data.video_enabled, true)

  const invalid = await call('/api/admin/users', adminToken, 'POST', {
    username: 'bad-flag', password: 'secret12', video_enabled: 'yes',
  })
  assert.equal(invalid.status, 400)

  const customId = Number(custom.json.data.id)
  const customToken = signToken({ userId: customId, username: 'custom-user', role: 'user' })
  const meOn = await call('/api/me', customToken)
  assert.equal(meOn.status, 200)
  assert.equal(meOn.json.data.image_enabled, false)
  assert.equal(meOn.json.data.video_enabled, true)
  assert.equal(meOn.json.data.role, 'user')

  const updated = await call(`/api/admin/users/${customId}`, adminToken, 'PUT', {
    image_enabled: true, video_enabled: false,
  })
  assert.equal(updated.status, 200)
  const meOffVideo = await call('/api/me', customToken)
  assert.equal(meOffVideo.json.data.image_enabled, true)
  assert.equal(meOffVideo.json.data.video_enabled, false)

  const imageOffId = Number(db.prepare(
    `INSERT INTO users (username, password_hash, role, status, image_enabled, video_enabled) VALUES ('image-off', 'x', 'user', 'active', 0, 0)`,
  ).run().lastInsertRowid)
  const imageOnId = Number(db.prepare(
    `INSERT INTO users (username, password_hash, role, status, image_enabled, video_enabled) VALUES ('image-on', 'x', 'user', 'active', 1, 0)`,
  ).run().lastInsertRowid)
  const imageOff = signToken({ userId: imageOffId, username: 'image-off', role: 'user' })
  const imageOn = signToken({ userId: imageOnId, username: 'image-on', role: 'user' })

  const deniedCreate = await call('/api/generations', imageOff, 'POST', { prompt: '一只猫' })
  const deniedComplete = await call('/api/generations/1/client-complete', imageOff, 'POST', {})
  const deniedAgent = await call('/api/design/agent/turn', imageOff, 'POST', {})
  assert.equal(deniedCreate.status, 403)
  assert.equal(deniedComplete.status, 403)
  assert.equal(deniedAgent.status, 403)
  assert.match(deniedCreate.json.error || '', /无图片权限/)

  const allowedCreate = await call('/api/generations', imageOn, 'POST', {})
  const allowedAgent = await call('/api/design/agent/turn', imageOn, 'POST', {})
  assert.equal(allowedCreate.status, 400)
  assert.match(allowedCreate.json.error || '', /缺少必要参数/)
  assert.notEqual(allowedAgent.status, 403)

  const adminPage = fs.readFileSync(path.resolve('src/views/admin/AdminUsers.vue'), 'utf8')
  assert.match(adminPage, /图片权限/)
  assert.match(adminPage, /视频权限/)
  assert.match(adminPage, /createImage = ref\(true\)/)
  assert.match(adminPage, /createVideo = ref\(false\)/)
  const sidebar = fs.readFileSync(path.resolve('src/components/SidebarMenu.vue'), 'utf8')
  const router = fs.readFileSync(path.resolve('src/router/index.ts'), 'utf8')
  const home = fs.readFileSync(path.resolve('src/views/home/HomePage.vue'), 'utf8')
  assert.match(sidebar, /canImage/)
  assert.match(sidebar, /canVideo/)
  assert.match(router, /requiresImage: true/)
  assert.match(router, /requiresVideo: true/)
  assert.match(home, /imageGenGroupIds/)
  assert.match(home, /auth\.canImage/)
  console.log('Generation permission checks passed: migration, defaults, /api/me, image 403')
} finally {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  db.close()
  fs.rmSync(directory, { recursive: true, force: true })
}
