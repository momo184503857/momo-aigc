import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-video-'))
const databasePath = path.join(directory, 'test.db')
process.env.MOMO_DB_PATH = databasePath
process.env.JWT_SECRET = 'video-test-secret'

const { db } = await import('../server/src/db/index.js')
const { initVideoSchema } = await import('../server/src/db/videoSchema.js')
const { yuanFromCredits } = await import('../server/src/db/channelPrices.js')
const protocol = await import('../server/src/providers/videoProtocol.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { videosRouter } = await import('../server/src/routes/videos.js')
const express = (await import('express')).default

assert.equal(yuanFromCredits(1000), 35)
assert.equal(yuanFromCredits(3), 0.11)
assert.equal(yuanFromCredits(0), 0)

const wanImage = protocol.buildWanBody({
  model: 'wan3.0-video-prime', prompt: '变白天', mode: 'image', resolution: '720P', ratio: 'adaptive', duration: -1,
  firstFrameUrl: 'data:image/png;base64,aaa', lastFrameUrl: 'https://example.com/b.png',
})
assert.deepEqual((wanImage.input as any).media, [
  { type: 'first_frame', url: 'data:image/png;base64,aaa' },
  { type: 'last_frame', url: 'https://example.com/b.png' },
])
assert.equal((wanImage.parameters as any).duration, -1)
assert.throws(() => protocol.buildWanBody({
  model: 'wan3.0-video', prompt: '', mode: 'image', resolution: '480P', duration: 5,
}), /首帧/)

const wanRef = protocol.buildWanBody({
  model: 'wan3.0-video', prompt: '', mode: 'reference', resolution: '720P', ratio: '16:9', duration: 5,
  references: [
    { kind: 'image', url: 'https://example.com/a.png' },
    { kind: 'image', url: 'https://example.com/b.png' },
    { kind: 'video', url: 'https://example.com/c.mp4', duration: 4 },
  ],
  parts: [
    { type: 'text', text: '让' },
    { type: 'image', index: 1 },
    { type: 'text', text: '跟着' },
    { type: 'video', index: 1 },
  ],
})
assert.equal((wanRef.input as any).prompt, '让图1跟着视频1')
assert.deepEqual((wanRef.input as any).media, [
  { type: 'reference_image', url: 'https://example.com/a.png' },
  { type: 'reference_image', url: 'https://example.com/b.png' },
  { type: 'reference_video', url: 'https://example.com/c.mp4' },
])
assert.throws(() => protocol.buildWanBody({
  model: 'wan3.0-video', prompt: 'x', mode: 'reference', resolution: '720P', duration: 5,
  firstFrameUrl: 'https://example.com/a.png',
  references: [{ kind: 'image', url: 'https://example.com/a.png' }],
  parts: [{ type: 'text', text: 'x' }],
}), /首尾帧/)
assert.match(protocol.validateReferences('wan', [{ kind: 'video', url: 'https://example.com/c.mp4', duration: 16 }]) || '', /15/)

assert.equal(protocol.parseWanSubmit({ output: { task_id: 'task-1', task_status: 'PENDING' } }), 'task-1')
assert.equal(protocol.parseWanQuery({ output: { task_status: 'SUCCEEDED', video_url: 'https://example.com/a.mp4' } }).videoUrl, 'https://example.com/a.mp4')
assert.equal(protocol.parseWanQuery({ output: { task_status: 'UNKNOWN' } }).status, 'failed')

const klingImage = protocol.buildKlingRequest({
  model: 'kling-4.0', prompt: '转头', mode: 'image', resolution: '720P', duration: 6, firstFrameUrl: 'https://cdn.example/a.jpg',
})
assert.equal(klingImage.path, '/image-to-video/kling-4.0')
assert.equal((klingImage.body.settings as any).aspect_ratio, undefined)
assert.equal((klingImage.body.contents as any[]).some((item) => item.type === 'first_frame'), true)
assert.equal((klingImage.body.contents as any[]).some((item) => item.type === 'refer_image'), false)
assert.throws(() => protocol.klingResolution('480P'), /720P/)

const klingRef = protocol.buildKlingRequest({
  model: 'kling-4.0', prompt: '', mode: 'reference', resolution: '1080P', ratio: 'adaptive', duration: 8,
  references: [
    { kind: 'image', url: 'https://cdn.example/a.jpg' },
    { kind: 'video', url: 'https://cdn.example/b.mp4', duration: 5 },
  ],
  parts: [
    { type: 'text', text: '用' },
    { type: 'image', index: 1 },
    { type: 'text', text: '跟着' },
    { type: 'video', index: 1 },
  ],
})
assert.equal(klingRef.path, '/omni-video/kling-4.0')
assert.equal((klingRef.body.contents as any[])[0].text, '用@image_1跟着@video_1')
assert.deepEqual((klingRef.body.contents as any[])[1], { type: 'refer_image', url: 'https://cdn.example/a.jpg', id: 'image_1' })
assert.deepEqual((klingRef.body.contents as any[])[2], { type: 'feature_video', url: 'https://cdn.example/b.mp4', id: 'video_1' })
assert.equal((klingRef.body.settings as any).aspect_ratio, 'adaptive')
assert.equal((klingRef.body.contents as any[]).some((item) => item.type === 'first_frame'), false)

assert.equal(protocol.parseKlingSubmit({ code: 0, data: { id: '893' } }), '893')
assert.equal(protocol.parseKlingQuery({
  code: 0,
  data: [{ id: '893', status: 'succeeded', outputs: [{ type: 'video', url: 'https://cdn.example/v.mp4' }] }],
}, '893').status, 'completed')
assert.equal(protocol.redactSecret('bad key sk-test-123', 'sk-test-123'), 'bad key ***')

assert.equal(protocol.resolveBailianBase('https://ws.cn-beijing.maas.aliyuncs.com'), 'https://ws.cn-beijing.maas.aliyuncs.com')
assert.equal(protocol.resolveBailianBase(''), 'https://dashscope.aliyuncs.com')
assert.equal(protocol.resolveKlingBase(''), 'https://api-beijing.klingai.com')
assert.equal(protocol.resolveKlingBase('https://api-singapore.klingai.com'), 'https://api-singapore.klingai.com')

db.exec(`
  CREATE TABLE users (
    id INTEGER PRIMARY KEY, points REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', last_active_at TEXT,
    image_enabled INTEGER NOT NULL DEFAULT 1, video_enabled INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE ai_logical_models (id INTEGER PRIMARY KEY, code TEXT, name TEXT, kind TEXT, default_params TEXT, status TEXT, deleted_at TEXT);
  CREATE TABLE api_providers (id INTEGER PRIMARY KEY, code TEXT, name TEXT, base_url TEXT, adapter TEXT, status TEXT);
  CREATE TABLE channel_model_prices (
    provider_id INTEGER, logical_model_id INTEGER, resolution TEXT, credits REAL,
    PRIMARY KEY (provider_id, logical_model_id, resolution)
  );
  CREATE TABLE api_provider_keys (
    id INTEGER PRIMARY KEY, provider_id INTEGER, encrypted_key TEXT, key_iv TEXT, key_tag TEXT,
    status TEXT, priority INTEGER
  );
  CREATE TABLE ai_models (
    id INTEGER PRIMARY KEY, provider_id INTEGER, model_id TEXT, logical_model_id INTEGER,
    supports_video INTEGER, status TEXT, route_enabled INTEGER, route_priority INTEGER
  );
  INSERT INTO users (id, points, video_enabled) VALUES (1, 0, 0), (2, 100, 0), (3, 100, 1);
  INSERT INTO ai_logical_models (id, code, name, kind, status, default_params) VALUES (
    1, 'wan3.0-video', '万相 3.0', 'video', 'active',
    '{"resolutions":["480P","720P","1080P"],"aspectRatios":["adaptive","16:9"],"durationMin":2,"durationMax":30,"smartDuration":true,"audio":true,"maxPromptChars":20000}'
  );
  INSERT INTO api_providers (id, code, name, base_url, adapter, status) VALUES (1, 'bailian', '阿里云百炼', 'https://dashscope.aliyuncs.com', 'bailian_video', 'active');
  INSERT INTO ai_models (id, provider_id, model_id, logical_model_id, supports_video, status, route_enabled, route_priority)
  VALUES (1, 1, 'wan3.0-video', 1, 1, 'active', 1, 1);
`)
initVideoSchema(db)

const app = express()
app.use(express.json())
app.use('/api/videos', videosRouter)
const server = app.listen(0, '127.0.0.1')
await new Promise<void>((resolve) => server.once('listening', () => resolve()))
const port = (server.address() as { port: number }).port
const userToken = signToken({ userId: 1, username: 'employee', role: 'user' })
const adminToken = signToken({ userId: 2, username: 'admin', role: 'admin' })
const videoUserToken = signToken({ userId: 3, username: 'editor', role: 'user' })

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
  const deniedGet = await call('/api/videos', userToken)
  const deniedPost = await call('/api/videos', userToken, 'POST', { logicalModelId: 1, prompt: 'x' })
  assert.equal(deniedGet.status, 403)
  assert.equal(deniedPost.status, 403)
  assert.match(deniedGet.json.error || '', /无视频权限/)
  const adminDenied = await call('/api/videos', adminToken)
  const adminDeniedPost = await call('/api/videos', adminToken, 'POST', { logicalModelId: 1, prompt: 'x' })
  assert.equal(adminDenied.status, 403)
  assert.equal(adminDeniedPost.status, 403)
  const listed = await call('/api/videos', videoUserToken)
  assert.equal(listed.status, 200)
  assert.deepEqual(listed.json.data, [])
  const textGone = await call('/api/videos', videoUserToken, 'POST', {
    logicalModelId: 1, prompt: '小猫在屋顶跑', mode: 'text', resolution: '480P', ratio: '16:9', duration: 5,
  })
  assert.equal(textGone.status, 400)
  assert.match(textGone.json.error || '', /图生视频/)
  assert.match(textGone.json.error || '', /全模态参考生视频/)
  assert.match(textGone.json.error || '', /全能参考生视频/)
  const missingKey = await call('/api/videos', videoUserToken, 'POST', {
    logicalModelId: 1, prompt: '小猫在屋顶跑', mode: 'image', resolution: '480P', ratio: '16:9', duration: 5,
    firstFrameUrl: '/api/files/inputs/1/a.png',
  })
  assert.equal(missingKey.status, 400)
  assert.match(missingKey.json.error || '', /API Key/)
  assert.doesNotMatch(missingKey.json.error || '', /BAILIAN_API_KEY|KLING_API_KEY|环境变量/)
  const models = await call('/api/videos/models', videoUserToken)
  assert.equal(models.json.data[0].code, 'wan3.0-video')
  assert.equal(models.json.data[0].ready, false)
  const sidebar = fs.readFileSync(path.resolve('src/components/SidebarMenu.vue'), 'utf8')
  const router = fs.readFileSync(path.resolve('src/router/index.ts'), 'utf8')
  assert.match(sidebar, /canVideo/)
  assert.match(sidebar, /videoItem/)
  assert.doesNotMatch(sidebar, /auth\.isAdmin/)
  const videoRoute = router.slice(router.indexOf("path: '/video'"), router.indexOf("path: '/workspace'"))
  assert.match(videoRoute, /requiresVideo: true/)
  assert.doesNotMatch(videoRoute, /requiresAdmin/)
  const example = fs.readFileSync(path.resolve('.env.example'), 'utf8')
  assert.doesNotMatch(example, /BAILIAN_API_KEY=/)
  assert.doesNotMatch(example, /KLING_API_KEY=/)
  assert.doesNotMatch(example, /DASHSCOPE_API_KEY=/)
  const page = fs.readFileSync(path.resolve('src/views/video/VideoPage.vue'), 'utf8')
  assert.doesNotMatch(page, /文生视频/)
  assert.doesNotMatch(page, />参考生视频</)
  assert.match(page, /全模态参考生视频/)
  assert.match(page, /全能参考生视频/)
  const referenceTab = page.indexOf('value="reference"')
  const imageTab = page.indexOf('value="image"')
  assert.ok(referenceTab !== -1 && imageTab !== -1 && referenceTab < imageTab)
  console.log('Video generation checks passed: protocol, pricing, permission gate, missing key')
} finally {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  db.close()
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(databasePath + suffix)) fs.unlinkSync(databasePath + suffix)
  fs.rmdirSync(directory)
}
