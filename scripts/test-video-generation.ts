import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-video-'))
const databasePath = path.join(directory, 'test.db')
process.env.MOMO_DB_PATH = databasePath
process.env.MOMO_UPLOADS_ROOT = path.join(directory, 'uploads')
process.env.JWT_SECRET = 'video-test-secret'

const { db } = await import('../server/src/db/index.js')
const { initVideoSchema } = await import('../server/src/db/videoSchema.js')
const { initImageRetentionSchema } = await import('../server/src/utils/imageRetentionSchema.js')
const { yuanFromCredits } = await import('../server/src/db/channelPrices.js')
const protocol = await import('../server/src/providers/videoProtocol.js')
const { CANONICAL_LOGICAL_MODELS } = await import('../server/src/db/logicalModels.js')
const { klingVideoAdapter } = await import('../server/src/providers/klingVideo.js')
const { seedanceVideoAdapter } = await import('../server/src/providers/seedanceVideo.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { videosRouter } = await import('../server/src/routes/videos.js')
const { adminAiConfigRouter } = await import('../server/src/routes/admin/aiConfig.js')
const { extractTaskReferences, parsePromptToSegments } = await import('../src/components/video/promptParts.ts')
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

const happyWanSeed = CANONICAL_LOGICAL_MODELS.find((item) => item.code === 'happywan')
assert.equal(happyWanSeed?.name, 'HappyWan')
assert.equal(happyWanSeed?.kind, 'video')
assert.equal(happyWanSeed?.sale_pricing, undefined)
assert.deepEqual(happyWanSeed?.default_params.resolutions, ['480P', '720P', '1080P'])
assert.deepEqual(happyWanSeed?.default_params.aspectRatios, ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
assert.equal(happyWanSeed?.default_params.durationMin, 2)
assert.equal(happyWanSeed?.default_params.durationMax, 45)
assert.equal(happyWanSeed?.default_params.smartDuration, true)
assert.equal(happyWanSeed?.default_params.audio, true)
assert.equal(happyWanSeed?.default_params.maxPromptChars, 25000)

const happyWanText = protocol.buildHappyWanBody({
  model: 'happywan',
  prompt: '一只小猫在月光屋顶奔跑',
  mode: 'text',
  resolution: '1080P',
  ratio: '16:9',
  duration: 45,
  audio: true,
})
assert.deepEqual(happyWanText, {
  model: 'happywan',
  input: { prompt: '一只小猫在月光屋顶奔跑' },
  parameters: {
    reference_task_type: 'auto',
    resolution: '1080P',
    ratio: '16:9',
    duration: 45,
    audio: true,
    watermark: false,
  },
})
assert.equal('prompt_extend' in (happyWanText.parameters as Record<string, unknown>), false)

const happyWanRef = protocol.buildHappyWanBody({
  model: 'happywan',
  prompt: '',
  mode: 'reference',
  resolution: '720P',
  ratio: 'adaptive',
  duration: -1,
  audio: false,
  references: [
    { kind: 'image', url: 'https://example.com/a.png' },
    { kind: 'video', url: 'https://example.com/b.mp4', duration: 20 },
    { kind: 'audio', url: 'https://example.com/c.mp3', duration: 15 },
  ],
  parts: [
    { type: 'text', text: '让' },
    { type: 'image', index: 1 },
    { type: 'text', text: '跟着' },
    { type: 'video', index: 1 },
    { type: 'text', text: '并配上' },
    { type: 'audio', index: 1 },
  ],
})
assert.deepEqual(happyWanRef, {
  model: 'happywan',
  input: {
    prompt: '让图1跟着视频1并配上音频1',
    media: [
      { type: 'reference_image', url: 'https://example.com/a.png' },
      { type: 'reference_video', url: 'https://example.com/b.mp4' },
      { type: 'reference_audio', url: 'https://example.com/c.mp3' },
    ],
  },
  parameters: {
    reference_task_type: 'reference',
    resolution: '720P',
    ratio: 'adaptive',
    duration: -1,
    audio: false,
    watermark: false,
  },
})
assert.equal('prompt_extend' in (happyWanRef.parameters as Record<string, unknown>), false)

const happyWanRefNoPrompt = protocol.buildHappyWanBody({
  model: 'happywan',
  prompt: '',
  mode: 'reference',
  resolution: '480P',
  ratio: 'adaptive',
  duration: 5,
  references: [{ kind: 'audio', url: 'https://example.com/c.wav', duration: 45 }],
})
assert.equal('prompt' in (happyWanRefNoPrompt.input as Record<string, unknown>), false)
assert.deepEqual((happyWanRefNoPrompt.input as any).media, [{ type: 'reference_audio', url: 'https://example.com/c.wav' }])

assert.throws(() => protocol.buildHappyWanBody({
  model: 'happywan', prompt: 'x', mode: 'image', resolution: '720P', duration: 5, firstFrameUrl: 'https://example.com/a.png',
}), /已下线/)
assert.throws(() => protocol.buildHappyWanBody({
  model: 'happywan', prompt: 'x', mode: 'text', resolution: '2K', duration: 5,
}), /480P/)
assert.throws(() => protocol.buildHappyWanBody({
  model: 'happywan', prompt: 'x', mode: 'text', resolution: '720P', duration: 46,
}), /45/)
assert.throws(() => protocol.buildHappyWanBody({
  model: 'happywan', prompt: ' ', mode: 'text', resolution: '720P', duration: 5,
}), /提示词/)
assert.match(protocol.validateReferences('happywan', [{ kind: 'video', url: 'https://example.com/v.mp4', duration: 1 }]) || '', /2–45/)
assert.match(protocol.validateReferences('happywan', [{ kind: 'video', url: 'https://example.com/v.mp4', duration: 46 }]) || '', /45/)
assert.match(protocol.validateReferences('happywan', [
  { kind: 'audio', url: 'https://example.com/a1.mp3', duration: 25 },
  { kind: 'audio', url: 'https://example.com/a2.mp3', duration: 21 },
]) || '', /45/)
assert.match(protocol.validateReferences('happywan', Array.from({ length: 51 }, (_, i) => ({ kind: 'image' as const, url: `https://example.com/${i}.png` }))) || '', /50/)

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
assert.match(seedSource, /modelId: HAPPYWAN_MODEL/)
assert.equal((seedSource.match(/code: 'bailian'/g) || []).length, 1)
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
  CREATE TABLE system_config (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE generation_tasks (provider_key_id INTEGER, status TEXT);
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
initImageRetentionSchema(db)

const app = express()
app.use(express.json())
app.use('/api/videos', videosRouter)
app.use('/api/admin/ai-config', adminAiConfigRouter)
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
  assert.match(textGone.json.error || '', /只支持参考生视频/)
  const missingKey = await call('/api/videos', videoUserToken, 'POST', {
    logicalModelId: 1, prompt: '小猫在屋顶跑', mode: 'reference', resolution: '480P', ratio: '16:9', duration: 5,
    references: [{ kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg' }],
  })
  assert.equal(missingKey.status, 400)
  assert.match(missingKey.json.error || '', /API Key/)
  assert.doesNotMatch(missingKey.json.error || '', /BAILIAN_API_KEY|KLING_API_KEY|环境变量/)
  const models = await call('/api/videos/models', videoUserToken)
  assert.equal(models.json.data[0].code, 'wan3.0-video')
  assert.equal(models.json.data[0].ready, false)
  assert.equal(models.json.data[0].lastFrame, false)
  assert.equal(models.json.data[0].refVideoMax, 15)
  const klingListed = models.json.data.find((item: { code: string }) => item.code === 'kling-4.0')
  const flashListed = models.json.data.find((item: { code: string }) => item.code === 'kling-4.0-flash')
  assert.equal(klingListed.name, '可灵 4.0')
  assert.equal(klingListed.ready, true)
  assert.equal(klingListed.lastFrame, false)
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
    assert.match(flashText.json.error || '', /只支持参考生视频/)
    const flashHd = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'reference', resolution: '1080P', ratio: '16:9', duration: 6,
      references: [{ kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg' }],
    })
    assert.equal(flashHd.status, 400)
    assert.match(flashHd.json.error || '', /1080P|分辨率/)
    const flashLong = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'reference', resolution: '720P', ratio: '16:9', duration: 21,
      references: [{ kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg' }],
    })
    assert.equal(flashLong.status, 400)
    assert.match(flashLong.json.error || '', /20/)
    const flashTail = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'image', resolution: '720P', ratio: '16:9', duration: 6,
      firstFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg',
      lastFrameUrl: 'https://example.oss-cn-beijing.aliyuncs.com/b.jpg',
    })
    assert.equal(flashTail.status, 400)
    assert.match(flashTail.json.error || '', /已下线/)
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
    assert.equal(built.path, '/omni-video/kling-4.0-flash')
    assert.equal((built.body.settings as any).duration, 20)
    assert.equal((built.body.contents as any[]).some((item) => item.type === 'last_frame'), false)
    return { providerTaskId: 'flash-local' }
  }
  try {
    const created = await call('/api/videos', videoUserToken, 'POST', {
      logicalModelId: 3, prompt: '转头', mode: 'reference', resolution: '720P', ratio: '16:9', duration: 20,
      references: [{ kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg' }],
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
    logicalModelId: 4, prompt: '小猫', mode: 'reference', resolution: '720p', ratio: '16:9', duration: 5,
    references: [{ kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg' }],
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
  assert.equal(seedanceListed.referenceAudio, false)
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
  const magiSeed = CANONICAL_LOGICAL_MODELS.find((item) => item.code === 'magi-2')!
  const seedance25Seed = CANONICAL_LOGICAL_MODELS.find((item) => item.code === 'seedance-2-5')!
  assert.equal(magiSeed.kind, 'video')
  assert.equal(magiSeed.sale_pricing, undefined)
  db.prepare(`INSERT INTO ai_logical_models VALUES (5, ?, ?, 'video', ?, 'active', NULL)`)
    .run(magiSeed.code, magiSeed.name, JSON.stringify(magiSeed.default_params))
  db.prepare(`INSERT INTO ai_logical_models VALUES (6, ?, ?, 'video', ?, 'active', NULL)`)
    .run(seedance25Seed.code, seedance25Seed.name, JSON.stringify(seedance25Seed.default_params))
  db.exec(`
    INSERT INTO api_providers VALUES (4, 'toapis', 'ToAPIs', 'https://toapis.cn/v1', 'toapis', 'active');
    INSERT INTO ai_models VALUES (5, 4, 'magi-2', 5, 1, 'active', 1, 1);
    INSERT INTO ai_models VALUES (6, 4, 'seedance-2-5', 6, 1, 'active', 1, 1);
    INSERT INTO api_provider_keys VALUES (3, 4, 'magi-test-key', '', '', 'active', 1);
  `)
  const toapisModels = (await call('/api/videos/models', videoUserToken)).json.data as Array<{ code: string; [key: string]: unknown }>
  const magiListed = toapisModels.find((item) => item.code === 'magi-2')!
  assert.equal(magiListed.family, 'magi')
  assert.equal(magiListed.ready, true)
  assert.equal(magiListed.durationMin, 4)
  assert.equal(magiListed.durationMax, 30)
  assert.equal(magiListed.refAudioCountMax, 5)
  assert.equal(magiListed.referenceAudio, false)
  assert.deepEqual(magiListed.resolutions, ['1080p'])
  const seedance25Listed = toapisModels.find((item) => item.code === 'seedance-2-5')!
  assert.equal(seedance25Listed.name, 'Seedance 2.5')
  assert.equal(seedance25Listed.family, 'seedance25')
  assert.equal(seedance25Listed.ready, true)
  assert.equal(seedance25Listed.smartDuration, true)
  assert.equal(seedance25Listed.durationMax, 30)
  assert.equal(seedance25Listed.refImageMax, 30)
  assert.equal(seedance25Listed.refVideoCountMax, 10)
  assert.equal(seedance25Listed.refAudioCountMax, 10)
  assert.equal(seedance25Listed.refCombinedMax, 50)
  assert.deepEqual(seedance25Listed.resolutions, ['720p', '480p', '1080p', '4k'])

  const inputFolder = path.join(directory, 'uploads', 'inputs', '3')
  fs.mkdirSync(inputFolder, { recursive: true })
  fs.writeFileSync(path.join(inputFolder, 'first.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const originalFetch = globalThis.fetch
  const magiRequests: Record<string, unknown>[] = []
  const seedance25Requests: Record<string, unknown>[] = []
  let magiPolls = 0
  const seedanceDownloads: string[] = []
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    if (url === 'https://files.toapis.cn/test.mp4') return new Response('fake mp4')
    if (url.startsWith('https://files.toapis.cn/seedance-')) {
      seedanceDownloads.push(url)
      return url.endsWith('primary.mp4') ? new Response(null, { status: 403 }) : new Response('fake seedance mp4')
    }
    if (!url.startsWith('https://toapis.cn/')) return originalFetch(input, init)
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer magi-test-key')
    if (url.endsWith('/v1/uploads/images')) {
      assert.equal((init?.body as FormData).get('purpose'), 'generation')
      assert.equal(((init?.body as FormData).get('file') as File).type, 'image/png')
      return Response.json({ success: true, data: { url: 'https://files.toapis.cn/first.png' } })
    }
    if (url === 'https://toapis.cn/v1/videos/generations' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      if (body.model === 'seedance-2-5') {
        seedance25Requests.push(body)
        return Response.json({ id: `seedance25-task-${seedance25Requests.length}`, status: 'queued', progress: 0 })
      }
      magiRequests.push(body)
      return Response.json({ id: `magi-task-${magiRequests.length}`, status: 'queued', progress: 0 })
    }
    if (url === 'https://toapis.cn/v1/videos/generations/seedance25-task-2') {
      return Response.json({ status: 'completed', result: { data: [{
        url: 'https://files.toapis.cn/seedance-primary.mp4', fallback_url: 'https://files.toapis.cn/seedance-fallback.mp4',
      }] } })
    }
    assert.equal(url, 'https://toapis.cn/v1/videos/generations/magi-task-1')
    magiPolls++
    if (magiPolls === 1) return Response.json({ status: 'in_progress', progress: 62 })
    return Response.json({ status: 'completed', result: { data: [{ url: 'https://files.toapis.cn/test.mp4' }] } })
  }
  try {
    const payload = { logicalModelId: 5, mode: 'text', prompt: '海边日出', resolution: '1080p', duration: 4, ratio: '9:16' }
    const submitMagi = (body: Record<string, unknown>) => call('/api/videos', videoUserToken, 'POST', { ...payload, ...body })
    const countTasks = db.prepare('SELECT count(*) AS count FROM video_tasks')
    const tasksBeforeRejection = countTasks.get()
    const rejected = await Promise.all([
      submitMagi({ prompt: ' ' }),
      submitMagi({ duration: 31 }),
      submitMagi({ resolution: '720p' }),
      submitMagi({ firstFrameUrl: '/api/files/inputs/3/first.png' }),
      submitMagi({ mode: 'image', firstFrameUrl: '/api/files/inputs/3/first.png' }),
      submitMagi({ mode: 'reference', references: [{ kind: 'image', url: '/api/files/inputs/3/../2/first.png' }] }),
      submitMagi({ mode: 'reference', references: [{ kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/ref.png' }], parts: [{ type: 'image', index: 2 }] }),
    ])
    assert.deepEqual(rejected.map((item) => item.status), [400, 400, 400, 400, 400, 400, 400])
    assert.match(rejected[4].json.error || '', /已下线/)
    assert.equal(magiRequests.length, 0)
    assert.deepEqual(countTasks.get(), tasksBeforeRejection)

    const textTask = await submitMagi({})
    assert.equal(textTask.status, 200, textTask.json.error)
    assert.equal(textTask.json.data.mode, 'text')
    assert.equal(textTask.json.data.pointsCost, 0)
    assert.deepEqual(magiRequests[0], { model: 'magi-2', video_generation_mode: 'text_to_video', prompt: '海边日出', duration: 4, resolution: '1080p', generate_audio: true, aspect_ratio: '9:16' })

    const audioUrl = 'https://example.oss-cn-beijing.aliyuncs.com/ref.wav'
    const videoUrl = 'https://example.oss-cn-beijing.aliyuncs.com/ref.mp4'
    const refTask = await submitMagi({
      mode: 'reference',
      parts: [{ type: 'text', text: '保留' }, { type: 'audio', index: 1 }],
      references: [{ kind: 'image', url: '/api/files/inputs/3/first.png' }, { kind: 'audio', url: audioUrl, duration: 5 }, { kind: 'video', url: videoUrl, duration: 5 }],
    })
    assert.equal(refTask.status, 200, refTask.json.error)
    assert.deepEqual(magiRequests[1], { model: 'magi-2', video_generation_mode: 'reference_to_video', prompt: '保留音频1', duration: 4, resolution: '1080p', generate_audio: true, aspect_ratio: '9:16', image_urls: ['https://files.toapis.cn/first.png'], video_urls: [videoUrl], audio_urls: [audioUrl] })

    const submitSeedance25 = (body: Record<string, unknown>) => call('/api/videos', videoUserToken, 'POST', { ...payload, logicalModelId: 6, ...body })
    const seedanceBeforeRejection = countTasks.get()
    const rejectedSeedance25 = await Promise.all([
      submitSeedance25({ duration: 31 }),
      submitSeedance25({ mode: 'image', firstFrameUrl: '/api/files/inputs/3/first.png' }),
      submitSeedance25({ mode: 'reference', references: [{ kind: 'image', url: '/api/files/inputs/2/first.png' }] }),
      submitSeedance25({ mode: 'reference', references: Array.from({ length: 11 }, () => ({ kind: 'audio', url: audioUrl })) }),
    ])
    assert.deepEqual(rejectedSeedance25.map((item) => item.status), [400, 400, 400, 400])
    assert.deepEqual(countTasks.get(), seedanceBeforeRejection)
    assert.equal(seedance25Requests.length, 0)

    const seedanceText = await submitSeedance25({ duration: -1, resolution: '4k', ratio: 'adaptive', audio: false })
    assert.equal(seedanceText.status, 200, seedanceText.json.error)
    assert.deepEqual(seedance25Requests[0], { model: 'seedance-2-5', video_operation: 'generate', prompt: '海边日出', duration: -1, resolution: '4k', aspect_ratio: 'adaptive', output_format: 'mp4', generate_audio: false })
    const seedanceReference = await submitSeedance25({
      mode: 'reference', duration: 30,
      parts: [{ type: 'image', index: 1 }, { type: 'video', index: 1 }, { type: 'audio', index: 1 }],
      references: [{ kind: 'image', url: '/api/files/inputs/3/first.png' }, { kind: 'video', url: videoUrl }, { kind: 'audio', url: audioUrl }],
    })
    assert.equal(seedanceReference.status, 200, seedanceReference.json.error)
    assert.deepEqual(seedance25Requests[1], {
      model: 'seedance-2-5', video_operation: 'generate', prompt: '图片1视频1音频1', duration: 30, resolution: '1080p',
      aspect_ratio: '9:16', output_format: 'mp4', generate_audio: true,
      image_with_roles: [{ url: 'https://files.toapis.cn/first.png', role: 'reference_image' }],
      video_with_roles: [{ url: videoUrl, role: 'reference_video' }],
      audio_with_roles: [{ url: audioUrl, role: 'reference_audio' }],
    })
    const seedanceAudio = await submitSeedance25({ mode: 'reference', prompt: '', references: [{ kind: 'audio', url: audioUrl }] })
    assert.equal(seedanceAudio.status, 200, seedanceAudio.json.error)
    assert.equal(seedance25Requests[2].prompt, undefined)
    assert.deepEqual(seedance25Requests[2].audio_with_roles, [{ url: audioUrl, role: 'reference_audio' }])

    db.exec(`UPDATE api_provider_keys SET status = 'disabled' WHERE id = 3;
      INSERT INTO api_provider_keys VALUES (4, 4, 'different-key', '', '', 'active', 1);`)
    const keyPath = '/api/admin/ai-config/keys/3'
    assert.equal((await call(keyPath, adminToken, 'PATCH', { key: 'replacement-key' })).status, 409)
    assert.equal((await call(keyPath, adminToken, 'DELETE')).status, 409)
    const taskId = textTask.json.data.id
    const pathname = `/api/videos/${taskId}`
    const allowPoll = db.prepare(`UPDATE video_tasks SET updated_at = datetime('now', '-6 seconds') WHERE id = ?`)
    assert.equal((await call(pathname, videoUserToken)).json.data.status, 'queued')
    assert.equal(magiPolls, 0)
    allowPoll.run(taskId)
    assert.equal((await call(pathname, videoUserToken)).json.data.progress, 62)
    allowPoll.run(taskId)
    const completed = (await call(pathname, videoUserToken)).json.data
    assert.equal(completed.status, 'completed')
    assert.match(completed.resultUrl, /^\/api\/files\/results\/3\/.*\.mp4$/)
    assert.equal(fs.readFileSync(path.join(directory, 'uploads', completed.resultUrl.slice('/api/files/'.length)), 'utf8'), 'fake mp4')
    assert.equal(protocol.parseToapisVideoQuery({ status: 'failed', error: { message: '合成失败' } }).errorMessage, '合成失败')
    allowPoll.run(seedanceReference.json.data.id)
    const seedanceCompleted = (await call(`/api/videos/${seedanceReference.json.data.id}`, videoUserToken)).json.data
    assert.equal(seedanceCompleted.status, 'completed')
    assert.match(seedanceCompleted.resultUrl, /^\/api\/files\/results\/3\/.*\.mp4$/)
    assert.deepEqual(seedanceDownloads, ['https://files.toapis.cn/seedance-primary.mp4', 'https://files.toapis.cn/seedance-fallback.mp4'])

    db.prepare(`INSERT INTO ai_logical_models VALUES (7, ?, ?, 'video', ?, 'active', NULL)`)
      .run(happyWanSeed!.code, happyWanSeed!.name, JSON.stringify(happyWanSeed!.default_params))
    db.exec(`
      INSERT INTO ai_models VALUES (7, 1, 'happywan', 7, 1, 'active', 1, 3);
      INSERT INTO api_provider_keys VALUES (5, 1, 'bailian-test-key', '', '', 'active', 1);
    `)
    const withHappyWan = (await call('/api/videos/models', videoUserToken)).json.data as Array<{ code: string; [key: string]: unknown }>
    const happyListed = withHappyWan.find((item) => item.code === 'happywan')!
    assert.equal(happyListed.name, 'HappyWan')
    assert.equal(happyListed.family, 'happywan')
    assert.equal(happyListed.ready, true)
    assert.deepEqual(happyListed.resolutions, ['480P', '720P', '1080P'])
    assert.equal(happyListed.durationMin, 2)
    assert.equal(happyListed.durationMax, 45)
    assert.equal(happyListed.smartDuration, true)
    assert.equal(happyListed.audio, true)
    assert.equal(happyListed.maxPromptChars, 25000)
    assert.equal(happyListed.refImageMax, 50)
    assert.equal(happyListed.refVideoCountMax, 10)
    assert.equal(happyListed.refAudioCountMax, 10)
    assert.equal(happyListed.refCombinedMax, 70)
    assert.equal(happyListed.refVideoMin, 2)
    assert.equal(happyListed.refVideoMax, 45)
    assert.equal(happyListed.refVideoTotalMax, 45)
    assert.equal(happyListed.refAudioMin, 2)
    assert.equal(happyListed.refAudioMax, 45)
    assert.equal(happyListed.refAudioTotalMax, 45)
    assert.equal(happyListed.imageMaxMb, 30)
    assert.equal(happyListed.videoMaxMb, 200)
    assert.equal(happyListed.audioMaxMb, 15)

    const happyWanRequests: Record<string, unknown>[] = []
    let happyWanPolls = 0
    const prevFetch = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      if (url === 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/happywan/out.mp4') return new Response('fake happywan mp4')
      if (!url.startsWith('https://dashscope.aliyuncs.com/')) return prevFetch(input, init)
      const headers = new Headers(init?.headers)
      assert.equal(headers.get('authorization'), 'Bearer bailian-test-key')
      if (url === 'https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis' && init?.method === 'POST') {
        assert.equal(headers.get('x-dashscope-async'), 'enable')
        const body = JSON.parse(String(init.body))
        happyWanRequests.push(body)
        return Response.json({ output: { task_id: `happywan-task-${happyWanRequests.length}`, task_status: 'PENDING' } })
      }
      assert.equal(url, 'https://dashscope.aliyuncs.com/api/v1/tasks/happywan-task-1')
      happyWanPolls++
      if (happyWanPolls === 1) return Response.json({ output: { task_status: 'RUNNING' } })
      return Response.json({ output: { task_status: 'SUCCEEDED', video_url: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/happywan/out.mp4' } })
    }
    try {
      const submitHappy = (body: Record<string, unknown>) => call('/api/videos', videoUserToken, 'POST', {
        logicalModelId: 7, mode: 'text', prompt: '日落海面', resolution: '720P', ratio: 'adaptive', duration: 5, ...body,
      })
      const beforeHappyReject = countTasks.get()
      const rejectedHappy = await Promise.all([
        submitHappy({ prompt: ' ' }),
        submitHappy({ duration: 46 }),
        submitHappy({ resolution: '1080p' }),
        submitHappy({ mode: 'image', firstFrameUrl: '/api/files/inputs/3/first.png' }),
        submitHappy({ mode: 'reference', references: [{ kind: 'video', url: '/api/files/inputs/3/local.mp4', duration: 5 }] }),
        submitHappy({ mode: 'reference', references: [{ kind: 'audio', url: audioUrl, duration: 46 }] }),
      ])
      assert.deepEqual(rejectedHappy.map((item) => item.status), [400, 400, 400, 400, 400, 400])
      assert.deepEqual(countTasks.get(), beforeHappyReject)
      assert.equal(happyWanRequests.length, 0)

      const happyTextRes = await submitHappy({ duration: 45, resolution: '1080P', ratio: '16:9', audio: true })
      assert.equal(happyTextRes.status, 200, happyTextRes.json.error)
      assert.equal(happyTextRes.json.data.model, 'happywan')
      assert.deepEqual(happyWanRequests[0], {
        model: 'happywan',
        input: { prompt: '日落海面' },
        parameters: {
          reference_task_type: 'auto',
          resolution: '1080P',
          ratio: '16:9',
          duration: 45,
          audio: true,
          watermark: false,
        },
      })

      const happyRefRes = await submitHappy({
        mode: 'reference',
        duration: -1,
        audio: false,
        parts: [{ type: 'image', index: 1 }, { type: 'text', text: '配合' }, { type: 'video', index: 1 }, { type: 'audio', index: 1 }],
        references: [
          { kind: 'image', url: '/api/files/inputs/3/first.png' },
          { kind: 'video', url: videoUrl, duration: 20 },
          { kind: 'audio', url: audioUrl, duration: 15 },
        ],
      })
      assert.equal(happyRefRes.status, 200, happyRefRes.json.error)
      assert.equal((happyWanRequests[1].input as any).prompt, '图1配合视频1音频1')
      assert.equal((happyWanRequests[1].input as any).media[0].type, 'reference_image')
      assert.match((happyWanRequests[1].input as any).media[0].url, /^data:image\/png;base64,/)
      assert.deepEqual((happyWanRequests[1].input as any).media.slice(1), [
        { type: 'reference_video', url: videoUrl },
        { type: 'reference_audio', url: audioUrl },
      ])
      assert.deepEqual(happyWanRequests[1].parameters, {
        reference_task_type: 'reference',
        resolution: '720P',
        ratio: 'adaptive',
        duration: -1,
        audio: false,
        watermark: false,
      })

      const happyRefEmptyPrompt = await submitHappy({
        mode: 'reference',
        prompt: '',
        references: [{ kind: 'audio', url: audioUrl, duration: 10 }],
      })
      assert.equal(happyRefEmptyPrompt.status, 200, happyRefEmptyPrompt.json.error)
      assert.equal('prompt' in (happyWanRequests[2].input as Record<string, unknown>), false)

      const happyTaskPath = `/api/videos/${happyTextRes.json.data.id}`
      assert.equal((await call(happyTaskPath, videoUserToken)).json.data.status, 'in_progress')
      const happyCompleted = (await call(happyTaskPath, videoUserToken)).json.data
      assert.equal(happyCompleted.status, 'completed')
      assert.match(happyCompleted.resultUrl, /^\/api\/files\/results\/3\/.*\.mp4$/)
      assert.equal(fs.readFileSync(path.join(directory, 'uploads', happyCompleted.resultUrl.slice('/api/files/'.length)), 'utf8'), 'fake happywan mp4')
    } finally {
      globalThis.fetch = prevFetch
    }
  } finally {
    globalThis.fetch = originalFetch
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
  assert.match(page, /value="text">文生视频/)
  assert.doesNotMatch(page, /text-to-video/)
  assert.doesNotMatch(page, /kling-4\.0-flash/)
  assert.doesNotMatch(page, />参考生视频</)
  assert.match(page, /全模态参考生视频/)
  assert.match(page, /全能参考生视频/)
  assert.doesNotMatch(page, /firstFrameUrl|lastFrameUrl|frameAudios/)
  assert.match(page, /refVideoMax/)
  assert.match(page, /未定价/)
  assert.match(page, /参考音频/)
  assert.match(page, /'参考生视频'/)
  assert.doesNotMatch(page, /积分/)
  assert.doesNotMatch(page, /seedance-gateway|sk-/)
  const referenceTab = page.indexOf('value="reference"')
  assert.ok(referenceTab !== -1)
  assert.doesNotMatch(page, /value="image"/)
  assert.match(page, /复用剧本/)
  assert.match(page, /reuseTaskScript/)

  // 复用剧本：素材与多协议提示词引用反向解析测试
  const sampleAssets = [
    { id: 'img-1', kind: 'image' as const, label: '图片1', preview: 'https://example.com/1.jpg' },
    { id: 'img-2', kind: 'image' as const, label: '图片2', preview: 'https://example.com/2.jpg' },
    { id: 'vid-1', kind: 'video' as const, label: '视频1', preview: '' },
    { id: 'aud-1', kind: 'audio' as const, label: '音频1', preview: '' },
  ]
  assert.deepEqual(
    parsePromptToSegments('图1穿图2的衣服\n配合视频1与音频1，构图16:9，图9不动', sampleAssets),
    [
      { type: 'asset', asset: sampleAssets[0] },
      { type: 'text', text: '穿' },
      { type: 'asset', asset: sampleAssets[1] },
      { type: 'text', text: '的衣服\n配合' },
      { type: 'asset', asset: sampleAssets[2] },
      { type: 'text', text: '与' },
      { type: 'asset', asset: sampleAssets[3] },
      { type: 'text', text: '，构图16:9，图9不动' },
    ],
  )
  assert.deepEqual(
    parsePromptToSegments('@image_1和@video_1以及图片2', sampleAssets),
    [
      { type: 'asset', asset: sampleAssets[0] },
      { type: 'text', text: '和' },
      { type: 'asset', asset: sampleAssets[2] },
      { type: 'text', text: '以及' },
      { type: 'asset', asset: sampleAssets[1] },
    ],
  )
  assert.deepEqual(
    extractTaskReferences([
      { kind: 'image', url: 'https://example.com/a.jpg' },
      { kind: 'video', url: 'https://example.com/b.mp4', duration: 12.5 },
      { kind: 'invalid', url: 'https://example.com/c.bin' },
    ]),
    [
      { kind: 'image', url: 'https://example.com/a.jpg', duration: undefined },
      { kind: 'video', url: 'https://example.com/b.mp4', duration: 12.5 },
    ],
  )
  console.log('Video generation checks passed: protocol, pricing, permission gate, missing key, script reuse')
} finally {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  db.close()
  fs.rmSync(directory, { recursive: true, force: true })
}
