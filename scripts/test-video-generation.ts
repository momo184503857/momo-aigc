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
const { CANONICAL_LOGICAL_MODELS } = await import('../server/src/db/logicalModels.js')
const { klingVideoAdapter } = await import('../server/src/providers/klingVideo.js')
const { seedanceVideoAdapter } = await import('../server/src/providers/seedanceVideo.js')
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
assert.equal((klingRef.body.settings as any).audio, undefined)
assert.equal((klingRef.body.contents as any[]).some((item) => item.type === 'first_frame'), false)

const klingTail = protocol.buildKlingRequest({
  model: 'kling-4.0', prompt: '转头', mode: 'image', resolution: '1080P', duration: 30,
  firstFrameUrl: 'https://cdn.example/a.jpg', lastFrameUrl: 'https://cdn.example/b.jpg',
})
assert.equal(klingTail.path, '/image-to-video/kling-4.0')
assert.equal((klingTail.body.contents as any[]).find((item) => item.type === 'first_frame')?.id, 'frame_1')
assert.equal((klingTail.body.contents as any[]).some((item) => item.type === 'last_frame'), true)

const flashImage = protocol.buildKlingRequest({
  model: 'kling-4.0-flash', prompt: '转头', mode: 'image', resolution: '720P', duration: 20,
  firstFrameUrl: 'https://cdn.example/a.jpg',
})
assert.equal(flashImage.path, '/image-to-video/kling-4.0-flash')
assert.equal(flashImage.path.includes('text-to-video'), false)
assert.equal((flashImage.body.settings as any).resolution, '720p')
assert.equal((flashImage.body.settings as any).duration, 20)
assert.equal((flashImage.body.settings as any).audio, undefined)
assert.deepEqual((flashImage.body.contents as any[]).find((item) => item.type === 'first_frame'), {
  type: 'first_frame', url: 'https://cdn.example/a.jpg',
})
assert.equal((flashImage.body.contents as any[]).some((item) => item.type === 'last_frame'), false)
assert.throws(() => protocol.buildKlingRequest({
  model: 'kling-4.0-flash', prompt: '转头', mode: 'image', resolution: '720P', duration: 6,
  firstFrameUrl: 'https://cdn.example/a.jpg', lastFrameUrl: 'https://cdn.example/b.jpg',
}), /首帧/)
assert.throws(() => protocol.buildKlingRequest({
  model: 'kling-4.0-flash', prompt: '转头', mode: 'image', resolution: '1080P', duration: 6,
  firstFrameUrl: 'https://cdn.example/a.jpg',
}), /720P/)
assert.throws(() => protocol.buildKlingRequest({
  model: 'kling-4.0-flash', prompt: '转头', mode: 'image', resolution: '720P', duration: 21,
  firstFrameUrl: 'https://cdn.example/a.jpg',
}), /20/)
assert.throws(() => protocol.buildKlingRequest({
  model: 'kling-4.0-flash', prompt: '转头', mode: 'text' as 'image', resolution: '720P', duration: 6,
  firstFrameUrl: 'https://cdn.example/a.jpg',
}), /全能参考生视频/)
assert.throws(() => protocol.klingResolution('1080P', 'kling-4.0-flash'), /720P/)

const flashRef = protocol.buildKlingRequest({
  model: 'kling-4.0-flash', prompt: '', mode: 'reference', resolution: '720P', ratio: '16:9', duration: 8,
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
assert.equal(flashRef.path, '/omni-video/kling-4.0-flash')
assert.equal((flashRef.body.contents as any[])[0].text, '用@image_1跟着@video_1')
assert.deepEqual((flashRef.body.contents as any[])[1], { type: 'refer_image', url: 'https://cdn.example/a.jpg', id: 'image_1' })
assert.deepEqual((flashRef.body.contents as any[])[2], { type: 'feature_video', url: 'https://cdn.example/b.mp4', id: 'video_1' })
assert.equal((flashRef.body.settings as any).audio, 'native')
assert.equal((flashRef.body.settings as any).aspect_ratio, '16:9')
assert.equal((flashRef.body.contents as any[]).some((item) => item.type === 'voice' || item.type === 'last_frame'), false)
assert.equal(protocol.validateReferences('kling', [{ kind: 'video', url: 'https://cdn.example/b.mp4', duration: 20 }], 'kling-4.0-flash'), null)
assert.match(protocol.validateReferences('kling', [{ kind: 'video', url: 'https://cdn.example/b.mp4', duration: 21 }], 'kling-4.0-flash') || '', /20/)
assert.equal(protocol.validateReferences('kling', [
  { kind: 'video', url: 'https://cdn.example/a.mp4', duration: 10 },
  { kind: 'video', url: 'https://cdn.example/b.mp4', duration: 10 },
], 'kling-4.0-flash'), null)
assert.match(protocol.validateReferences('kling', [
  { kind: 'video', url: 'https://cdn.example/a.mp4', duration: 10 },
  { kind: 'video', url: 'https://cdn.example/b.mp4', duration: 11 },
], 'kling-4.0-flash') || '', /20/)
assert.equal(protocol.validateReferences('kling', [{ kind: 'video', url: 'https://cdn.example/b.mp4', duration: 21 }], 'kling-4.0'), null)

const flashSeed = CANONICAL_LOGICAL_MODELS.find((item) => item.code === 'kling-4.0-flash')
assert.equal(flashSeed?.name, '可灵 4.0 Flash')
assert.equal(flashSeed?.kind, 'video')
assert.equal(flashSeed?.sale_pricing, undefined)
assert.deepEqual(flashSeed?.default_params.resolutions, ['720P'])
assert.equal(flashSeed?.default_params.durationMin, 3)
assert.equal(flashSeed?.default_params.durationMax, 20)
assert.equal(flashSeed?.default_params.audio, false)
assert.deepEqual(flashSeed?.default_params.aspectRatios, ['adaptive', '21:9', '16:9', '9:16', '1:1'])
const protocolSource = fs.readFileSync(path.resolve('server/src/providers/videoProtocol.ts'), 'utf8')
const klingAdapterSource = fs.readFileSync(path.resolve('server/src/providers/klingVideo.ts'), 'utf8')
const seedSource = fs.readFileSync(path.resolve('server/src/db/seedVideoChannels.ts'), 'utf8')
assert.doesNotMatch(protocolSource, /text-to-video/)
assert.doesNotMatch(klingAdapterSource, /text-to-video/)
assert.match(seedSource, /modelId: 'kling-4\.0-flash'/)
assert.equal((seedSource.match(/code: 'kling'/g) || []).length, 1)
assert.doesNotMatch(seedSource, /KLING_API_KEY|process\.env/)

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

const seedanceSeed = CANONICAL_LOGICAL_MODELS.find((item) => item.code === 'seedance-2.0')
assert.equal(seedanceSeed?.name, 'Seedance 2.0')
assert.equal(seedanceSeed?.kind, 'video')
assert.equal(seedanceSeed?.sale_pricing, undefined)
assert.equal(seedanceSeed?.default_params.audio, true)
assert.equal(seedanceSeed?.default_params.smartDuration, true)
assert.equal(seedanceSeed?.default_params.durationMin, 4)
assert.equal(seedanceSeed?.default_params.durationMax, 15)
assert.deepEqual(seedanceSeed?.default_params.resolutions, ['480p', '720p', '1080p', '4k'])
assert.deepEqual(seedanceSeed?.default_params.aspectRatios, ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'])

const seedanceRef = protocol.buildSeedanceRequest({
  model: 'doubao-seedance-2.0',
  prompt: '',
  mode: 'reference',
  resolution: '1080p',
  ratio: '16:9',
  duration: 5,
  references: [
    { kind: 'image', url: 'https://cdn.example/a.jpg' },
    { kind: 'video', url: 'https://cdn.example/b.mp4', duration: 4 },
    { kind: 'audio', url: 'https://cdn.example/c.mp3', duration: 3 },
  ],
  parts: [
    { type: 'text', text: '让' },
    { type: 'image', index: 1 },
    { type: 'text', text: '跟着' },
    { type: 'video', index: 1 },
    { type: 'text', text: '，配上' },
    { type: 'audio', index: 1 },
  ],
})
assert.equal(seedanceRef.path, '/api/v3/contents/generations/tasks')
assert.equal(seedanceRef.body.model, 'doubao-seedance-2.0')
assert.equal(seedanceRef.body.resolution, '1080p')
assert.equal(seedanceRef.body.ratio, '16:9')
assert.equal(seedanceRef.body.duration, 5)
assert.equal(seedanceRef.body.watermark, false)
assert.equal(seedanceRef.body.generate_audio, true)
assert.equal(seedanceRef.body.frames, undefined)
assert.equal(seedanceRef.body.callback_url, undefined)
assert.deepEqual(seedanceRef.body.content, [
  { type: 'text', text: '让图片1跟着视频1，配上音频1' },
  { type: 'image_url', image_url: { url: 'https://cdn.example/a.jpg' }, role: 'reference_image' },
  { type: 'video_url', video_url: { url: 'https://cdn.example/b.mp4' }, role: 'reference_video' },
  { type: 'audio_url', audio_url: { url: 'https://cdn.example/c.mp3' }, role: 'reference_audio' },
])

const seedanceImage = protocol.buildSeedanceRequest({
  model: 'doubao-seedance-2.0',
  prompt: '猫转头',
  mode: 'image',
  resolution: '720p',
  ratio: 'adaptive',
  duration: -1,
  audio: false,
  firstFrameUrl: 'https://cdn.example/start.jpg',
  lastFrameUrl: 'https://cdn.example/end.jpg',
  references: [{ kind: 'audio', url: 'https://cdn.example/voice.wav', duration: 5 }],
})
assert.equal(seedanceImage.body.generate_audio, false)
assert.equal(seedanceImage.body.duration, -1)
assert.deepEqual(seedanceImage.body.content, [
  { type: 'text', text: '猫转头' },
  { type: 'image_url', image_url: { url: 'https://cdn.example/start.jpg' }, role: 'first_frame' },
  { type: 'image_url', image_url: { url: 'https://cdn.example/end.jpg' }, role: 'last_frame' },
  { type: 'audio_url', audio_url: { url: 'https://cdn.example/voice.wav' }, role: 'reference_audio' },
])
assert.equal((seedanceImage.body.content as any[]).some((item) => item.role === 'reference_image'), false)
assert.throws(() => protocol.buildSeedanceRequest({
  model: 'doubao-seedance-2.0', prompt: 'x', mode: 'text' as 'image', resolution: '720p', duration: 5,
}), /参考生视频/)
assert.throws(() => protocol.buildSeedanceRequest({
  model: 'doubao-seedance-2.0', prompt: 'x', mode: 'image', resolution: '2k', duration: 5,
  firstFrameUrl: 'https://cdn.example/a.jpg',
}), /4k/)
assert.throws(() => protocol.buildSeedanceRequest({
  model: 'doubao-seedance-2.0', prompt: 'x', mode: 'image', resolution: '720p', duration: 3,
  firstFrameUrl: 'https://cdn.example/a.jpg',
}), /4/)
assert.throws(() => protocol.buildSeedanceRequest({
  model: 'doubao-seedance-2.0', prompt: 'x', mode: 'image', resolution: '720p', duration: 5,
  firstFrameUrl: 'https://cdn.example/a.jpg',
  references: [{ kind: 'video', url: 'https://cdn.example/b.mp4', duration: 4 }],
}), /参考视频/)
assert.match(protocol.validateReferences('seedance', [{ kind: 'audio', url: 'https://cdn.example/c.mp3', duration: 16 }]) || '', /15/)
assert.match(protocol.validateReferences('seedance', [{ kind: 'video', url: 'https://cdn.example/b.mp4', duration: 1 }]) || '', /2/)
assert.equal(protocol.validateReferences('wan', [{ kind: 'audio', url: 'https://cdn.example/c.mp3', duration: 3 }]), '该模型不支持参考音频')
assert.equal(protocol.parseSeedanceSubmit({ id: 'task_public_abc123' }), 'task_public_abc123')
assert.throws(() => protocol.parseSeedanceSubmit({ error: { message: 'model is required', type: 'new_api_error', code: '' } }), /model is required/)
assert.equal(protocol.parseSeedanceQuery({ status: 'queued' }).status, 'queued')
assert.equal(protocol.parseSeedanceQuery({ status: 'running' }).status, 'in_progress')
assert.deepEqual(protocol.parseSeedanceQuery({
  status: 'succeeded',
  content: { video_url: 'https://cdn.example.com/generated/v.mp4' },
}), { status: 'completed', progress: 100, videoUrl: 'https://cdn.example.com/generated/v.mp4' })
assert.equal(protocol.parseSeedanceQuery({ status: 'failed', error: { code: '', message: 'content policy violation' } }).errorMessage, 'content policy violation')
assert.equal(protocol.parseSeedanceQuery({ status: 'failed', error: { code: '', message: 'content policy violation' } }).status, 'failed')
assert.equal(protocol.parseSeedanceQuery({ status: 'cancelled' }).status, 'failed')
assert.equal(protocol.parseSeedanceQuery({ status: 'expired' }).errorMessage, '任务超时')
assert.equal(protocol.parseSeedanceQuery({ code: 'task_not_exist', message: 'task_not_exist', data: null }).status, 'failed')
assert.equal(protocol.resolveSeedanceBase(''), 'https://tk.jlyy.wang')
assert.equal(protocol.resolveSeedanceBase('https://tk.jlyy.wang/'), 'https://tk.jlyy.wang')
assert.equal(protocol.resolveSeedanceBase('https://gateway.example/v1'), 'https://gateway.example')
assert.equal(protocol.resolveSeedanceBase('https://gateway.example/api/v3'), 'https://gateway.example')
const seedanceAdapterSource = fs.readFileSync(path.resolve('server/src/providers/seedanceVideo.ts'), 'utf8')
assert.match(seedanceAdapterSource, /SEEDANCE_TASKS_PATH/)
assert.match(protocolSource, /\/api\/v3\/contents\/generations\/tasks/)
assert.match(seedanceAdapterSource, /Bearer/)
assert.doesNotMatch(seedanceAdapterSource, /seedance-gateway|CreateAsset|CreateVisualValidateSession|sk-/)
assert.doesNotMatch(protocolSource, /seedance-gateway|CreateAsset|sk-/)
assert.match(seedSource, /code: 'seedance'/)
assert.match(seedSource, /adapter: 'seedance_video'/)
assert.match(seedSource, /modelId: 'doubao-seedance-2\.0'/)
assert.match(protocolSource, /https:\/\/tk\.jlyy\.wang/)
assert.match(seedSource, /resolveSeedanceBase\(''\)/)
assert.equal((seedSource.match(/code: 'seedance'/g) || []).length, 1)
assert.doesNotMatch(seedSource, /sk-|SEEDANCE_API_KEY|process\.env/)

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
  INSERT INTO ai_logical_models (id, code, name, kind, status, default_params) VALUES (
    2, 'kling-4.0', '可灵 4.0', 'video', 'active',
    '{"resolutions":["720P","1080P"],"aspectRatios":["adaptive","21:9","16:9","9:16","1:1"],"durationMin":3,"durationMax":30,"smartDuration":false,"audio":false,"maxPromptChars":11000}'
  );
  INSERT INTO ai_logical_models (id, code, name, kind, status, default_params) VALUES (
    3, 'kling-4.0-flash', '可灵 4.0 Flash', 'video', 'active',
    '{"resolutions":["720P"],"aspectRatios":["adaptive","21:9","16:9","9:16","1:1"],"durationMin":3,"durationMax":20,"smartDuration":false,"audio":false,"maxPromptChars":11000}'
  );
  INSERT INTO api_providers (id, code, name, base_url, adapter, status) VALUES
    (2, 'kling', '可灵', 'https://api-beijing.klingai.com', 'kling_video', 'active');
  INSERT INTO api_provider_keys (id, provider_id, encrypted_key, key_iv, key_tag, status, priority)
    VALUES (1, 2, 'shared-kling-key', '', '', 'active', 1);
  INSERT INTO ai_logical_models (id, code, name, kind, status, default_params) VALUES (
    4, 'seedance-2.0', 'Seedance 2.0', 'video', 'active',
    '{"resolutions":["480p","720p","1080p","4k"],"aspectRatios":["16:9","4:3","1:1","3:4","9:16","21:9","adaptive"],"durationMin":4,"durationMax":15,"smartDuration":true,"audio":true,"maxPromptChars":20000}'
  );
  INSERT INTO ai_models (id, provider_id, model_id, logical_model_id, supports_video, status, route_enabled, route_priority)
  VALUES (1, 1, 'wan3.0-video', 1, 1, 'active', 1, 1),
         (2, 2, 'kling-4.0', 2, 1, 'active', 1, 1),
         (3, 2, 'kling-4.0-flash', 3, 1, 'active', 1, 2);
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
  assert.equal(models.json.data[0].lastFrame, true)
  assert.equal(models.json.data[0].refVideoMax, 15)
  const klingListed = models.json.data.find((item: { code: string }) => item.code === 'kling-4.0')
  const flashListed = models.json.data.find((item: { code: string }) => item.code === 'kling-4.0-flash')
  assert.equal(klingListed.name, '可灵 4.0')
  assert.equal(klingListed.ready, true)
  assert.equal(klingListed.lastFrame, true)
  assert.equal(klingListed.durationMax, 30)
  assert.deepEqual(klingListed.resolutions, ['720P', '1080P'])
  assert.equal(flashListed.name, '可灵 4.0 Flash')
  assert.equal(flashListed.family, 'kling')
  assert.equal(flashListed.ready, true)
  assert.equal(flashListed.lastFrame, false)
  assert.equal(flashListed.audio, false)
  assert.equal(flashListed.durationMin, 3)
  assert.equal(flashListed.durationMax, 20)
  assert.equal(flashListed.refVideoMin, 3)
  assert.equal(flashListed.refVideoMax, 20)
  assert.equal(flashListed.refVideoTotalMax, 20)
  assert.deepEqual(flashListed.resolutions, ['720P'])
  assert.deepEqual(flashListed.aspectRatios, ['adaptive', '21:9', '16:9', '9:16', '1:1'])
  assert.deepEqual(flashListed.credits, {})
  assert.equal(models.json.data.some((item: { code: string }) => item.code === 'seedance-2.0'), false)
  const sharedKeys = db.prepare(`SELECT COUNT(*) AS c FROM api_provider_keys WHERE provider_id = 2`).get() as { c: number }
  assert.equal(sharedKeys.c, 1)
  const rejectUpstream = async () => { throw new Error('不应请求上游') }
  const originalSubmit = klingVideoAdapter.submitVideo
  klingVideoAdapter.submitVideo = rejectUpstream
  try {
    const flashText = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '小猫', mode: 'text', resolution: '720P', ratio: '16:9', duration: 5,
    })
    assert.equal(flashText.status, 400)
    assert.match(flashText.json.error || '', /图生视频/)
    const flashHd = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'image', resolution: '1080P', ratio: '16:9', duration: 6,
      firstFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg',
    })
    assert.equal(flashHd.status, 400)
    assert.match(flashHd.json.error || '', /1080P|分辨率/)
    const flashLong = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'image', resolution: '720P', ratio: '16:9', duration: 21,
      firstFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg',
    })
    assert.equal(flashLong.status, 400)
    assert.match(flashLong.json.error || '', /20/)
    const flashTail = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'image', resolution: '720P', ratio: '16:9', duration: 6,
      firstFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg',
      lastFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/b.jpg',
    })
    assert.equal(flashTail.status, 400)
    assert.match(flashTail.json.error || '', /首帧/)
    const flashRefTooLong = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, mode: 'reference', resolution: '720P', ratio: '16:9', duration: 5,
      parts: [{ type: 'text', text: '跟着' }, { type: 'video', index: 1 }],
      references: [{ kind: 'video', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.mp4', duration: 21 }],
    })
    assert.equal(flashRefTooLong.status, 400)
    assert.match(flashRefTooLong.json.error || '', /20/)
  } finally {
    klingVideoAdapter.submitVideo = originalSubmit
  }
  klingVideoAdapter.submitVideo = async (req, ctx) => {
    const built = protocol.buildKlingRequest(req)
    assert.equal(ctx.apiKey, 'shared-kling-key')
    assert.equal(req.model, 'kling-4.0-flash')
    assert.equal(built.path, '/image-to-video/kling-4.0-flash')
    assert.equal((built.body.settings as any).duration, 20)
    assert.equal((built.body.contents as any[]).some((item) => item.type === 'last_frame'), false)
    return { providerTaskId: 'flash-local' }
  }
  try {
    const created = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'image', resolution: '720P', ratio: '16:9', duration: 20,
      firstFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg',
    })
    assert.equal(created.status, 200)
    assert.equal(created.json.data.pointsCost, 0)
    assert.equal(created.json.data.model, 'kling-4.0-flash')
    const balance = db.prepare(`SELECT points FROM users WHERE id = 3`).get() as { points: number }
    assert.equal(balance.points, 100)
  } finally {
    klingVideoAdapter.submitVideo = originalSubmit
  }
  db.exec(`
    INSERT INTO api_providers (id, code, name, base_url, adapter, status)
      VALUES (3, 'seedance', 'Seedance', 'https://tk.jlyy.wang', 'seedance_video', 'active');
    INSERT INTO ai_models (id, provider_id, model_id, logical_model_id, supports_video, status, route_enabled, route_priority)
      VALUES (4, 3, 'doubao-seedance-2.0', 4, 1, 'active', 1, 1);
  `)
  const hiddenSeedance = await call('/api/videos/models', videoUserToken)
  assert.equal(hiddenSeedance.json.data.some((item: { code: string }) => item.code === 'seedance-2.0'), false)
  const missingSeedanceKey = await call('/api/videos', videoUserToken, 'POST', {
    logicalModelId: 4, prompt: '小猫', mode: 'image', resolution: '720p', ratio: '16:9', duration: 5,
    firstFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg',
  })
  assert.equal(missingSeedanceKey.status, 400)
  assert.match(missingSeedanceKey.json.error || '', /Seedance API Key/)
  db.prepare(`INSERT INTO api_provider_keys (id, provider_id, encrypted_key, key_iv, key_tag, status, priority) VALUES (2, 3, 'seedance-channel-key', '', '', 'active', 1)`).run()
  const shown = await call('/api/videos/models', videoUserToken)
  const seedanceListed = shown.json.data.find((item: { code: string }) => item.code === 'seedance-2.0')
  assert.equal(seedanceListed.name, 'Seedance 2.0')
  assert.equal(seedanceListed.ready, true)
  assert.equal(seedanceListed.family, 'seedance')
  assert.equal(seedanceListed.audio, true)
  assert.equal(seedanceListed.referenceAudio, true)
  assert.equal(seedanceListed.smartDuration, true)
  assert.equal(seedanceListed.durationMin, 4)
  assert.equal(seedanceListed.durationMax, 15)
  assert.equal(seedanceListed.refImageMax, 9)
  assert.equal(seedanceListed.refVideoCountMax, 3)
  assert.equal(seedanceListed.refAudioCountMax, 3)
  assert.equal(seedanceListed.refVideoMin, 2)
  assert.equal(seedanceListed.imageMaxMb, 30)
  assert.equal(seedanceListed.videoMaxMb, 200)
  assert.equal(seedanceListed.audioMaxMb, 15)
  assert.deepEqual(seedanceListed.credits, {})
  assert.deepEqual(seedanceListed.resolutions, ['480p', '720p', '1080p', '4k'])
  const originalSeedanceSubmit = seedanceVideoAdapter.submitVideo
  seedanceVideoAdapter.submitVideo = async (req, ctx) => {
    const built = protocol.buildSeedanceRequest(req)
    assert.equal(ctx.apiKey, 'seedance-channel-key')
    assert.equal(ctx.baseUrl, 'https://tk.jlyy.wang')
    assert.equal(req.model, 'doubao-seedance-2.0')
    assert.equal(built.body.generate_audio, true)
    assert.equal(built.body.watermark, false)
    const content = built.body.content as Array<Record<string, any>>
    assert.equal(content.some((item) => item.role === 'reference_image'), true)
    assert.equal(content.some((item) => item.role === 'reference_video'), true)
    assert.equal(content.some((item) => item.role === 'reference_audio'), true)
    assert.equal(content.some((item) => item.role === 'first_frame'), false)
    return { providerTaskId: 'seedance-ref' }
  }
  try {
    const created = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 4,
      mode: 'reference',
      resolution: '720p',
      ratio: '16:9',
      duration: 5,
      audio: true,
      parts: [
        { type: 'text', text: '让' },
        { type: 'image', index: 1 },
        { type: 'video', index: 1 },
        { type: 'audio', index: 1 },
      ],
      references: [
        { kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg' },
        { kind: 'video', url: 'https://example.oss-cn-beijing.aliyuncs.com/b.mp4', duration: 4 },
        { kind: 'audio', url: 'https://example.oss-cn-beijing.aliyuncs.com/c.mp3', duration: 3 },
      ],
    })
    assert.equal(created.status, 200, created.json.error)
    assert.equal(created.json.data.pointsCost, 0)
    assert.equal(created.json.data.model, 'doubao-seedance-2.0')
    assert.equal(created.json.data.audio, true)
    const balance = db.prepare(`SELECT points FROM users WHERE id = 3`).get() as { points: number }
    assert.equal(balance.points, 100)
  } finally {
    seedanceVideoAdapter.submitVideo = originalSeedanceSubmit
  }
  seedanceVideoAdapter.submitVideo = async (req) => {
    const built = protocol.buildSeedanceRequest(req)
    const content = built.body.content as Array<Record<string, any>>
    assert.equal(content.find((item) => item.role === 'first_frame')?.image_url.url, 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg')
    assert.equal(content.find((item) => item.role === 'reference_audio')?.audio_url.url, 'https://example.oss-cn-beijing.aliyuncs.com/c.mp3')
    assert.equal(built.body.generate_audio, false)
    return { providerTaskId: 'seedance-image' }
  }
  try {
    const created = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 4,
      prompt: '转头',
      mode: 'image',
      resolution: '4k',
      ratio: '9:16',
      duration: 5,
      audio: false,
      firstFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg',
      references: [{ kind: 'audio', url: 'https://example.oss-cn-beijing.aliyuncs.com/c.mp3', duration: 3 }],
    })
    assert.equal(created.status, 200, created.json.error)
    assert.equal(created.json.data.audio, false)
    assert.equal(created.json.data.pointsCost, 0)
  } finally {
    seedanceVideoAdapter.submitVideo = originalSeedanceSubmit
  }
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
  assert.doesNotMatch(page, /text-to-video/)
  assert.doesNotMatch(page, /kling-4\.0-flash/)
  assert.doesNotMatch(page, />参考生视频</)
  assert.match(page, /全模态参考生视频/)
  assert.match(page, /全能参考生视频/)
  assert.match(page, /allowsLastFrame/)
  assert.match(page, /refVideoMax/)
  assert.match(page, /未定价/)
  assert.match(page, /参考音频/)
  assert.match(page, /referenceAudio/)
  assert.match(page, /'参考生视频'/)
  assert.doesNotMatch(page, /积分/)
  assert.doesNotMatch(page, /seedance-gateway|sk-/)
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
