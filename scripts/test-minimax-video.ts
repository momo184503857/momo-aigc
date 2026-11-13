/** 官方视频 V2：请求体、模式互斥、分辨率/时长、Lite 比例、时长容差、共用生图 Key。不调用真实上游。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-minimax-video-'))
process.env.MOMO_DB_PATH = path.join(directory, 'test.db')
process.env.MOMO_UPLOADS_ROOT = path.join(directory, 'uploads')
process.env.MOMO_THUMBNAILS_ROOT = path.join(directory, 'thumbs')
process.env.JWT_SECRET = 'isolated-minimax-video-test-only'

const protocol = await import('../server/src/providers/videoProtocol.ts')
const { joinUrl } = await import('../server/src/providers/http.ts')
const { resolveMinimaxImageBase } = await import('../server/src/providers/minimaxImageProtocol.ts')

const SECRET = 'unit-test-minimax-video-key'
const IMAGE = 'https://example.oss-cn-beijing.aliyuncs.com/a.jpg'
const LAST = 'https://example.oss-cn-beijing.aliyuncs.com/b.png'
const VIDEO = 'https://example.oss-cn-beijing.aliyuncs.com/c.mp4'
const AUDIO = 'https://example.oss-cn-beijing.aliyuncs.com/d.mp3'

assert.equal(protocol.resolveMinimaxVideoOrigin(''), 'https://api.minimax.cn')
assert.equal(protocol.resolveMinimaxVideoOrigin('https://api.minimax.cn/v1'), 'https://api.minimax.cn')
assert.equal(protocol.resolveMinimaxVideoOrigin('https://api.minimax.cn/v1/'), 'https://api.minimax.cn')
assert.equal(protocol.resolveMinimaxVideoOrigin('https://api.minimax.cn/v2'), 'https://api.minimax.cn')
assert.equal(protocol.resolveMinimaxVideoOrigin('https://api.minimax.cn/v2/video_generation'), 'https://api.minimax.cn')
assert.equal(joinUrl(protocol.resolveMinimaxVideoOrigin('https://api.minimax.cn/v1'), '/v2/video_generation'), 'https://api.minimax.cn/v2/video_generation')
assert.equal(joinUrl(resolveMinimaxImageBase('https://api.minimax.cn/v1'), '/v1/images/generations'), 'https://api.minimax.cn/v1/images/generations')

const reference = protocol.buildMinimaxRequest({
  model: 'MiniMax-H3',
  prompt: '',
  mode: 'reference',
  resolution: '2K',
  ratio: 'adaptive',
  duration: 5,
  references: [
    { kind: 'image', url: IMAGE },
    { kind: 'video', url: VIDEO, duration: 15.03 },
    { kind: 'audio', url: AUDIO, duration: 4 },
  ],
  parts: [
    { type: 'text', text: '让' },
    { type: 'image', index: 1 },
    { type: 'text', text: '跟着' },
    { type: 'video', index: 1 },
    { type: 'text', text: '并参考' },
    { type: 'audio', index: 1 },
  ],
})
assert.equal(reference.path, '/v2/video_generation')
assert.equal(reference.body.model, 'MiniMax-H3')
assert.equal(reference.body.resolution, '2K')
assert.equal(reference.body.duration, 5)
assert.equal(reference.body.ratio, 'adaptive')
assert.equal(reference.body.aigc_watermark, false)
assert.equal(Object.hasOwn(reference.body, 'extra'), false)
assert.equal((reference.body.content as any[])[0].text, '让图片1跟着视频1并参考音频1')
assert.deepEqual((reference.body.content as any[]).slice(1), [
  { type: 'image_url', image_url: { url: IMAGE }, role: 'reference_image' },
  { type: 'video_url', video_url: { url: VIDEO }, role: 'reference_video' },
  { type: 'audio_url', audio_url: { url: AUDIO }, role: 'reference_audio' },
])
assert.equal((reference.body.content as any[]).some((item) => item.role === 'first_frame' || item.role === 'last_frame'), false)

const framed = protocol.buildMinimaxRequest({
  model: 'MiniMax-H3-Highspeed',
  prompt: '转头',
  mode: 'image',
  resolution: '480P',
  ratio: '16:9',
  duration: 4,
  firstFrameUrl: IMAGE,
  lastFrameUrl: LAST,
})
assert.equal(framed.body.model, 'MiniMax-H3-Highspeed')
assert.equal(framed.body.ratio, 'adaptive')
assert.equal(framed.body.resolution, '480P')
assert.deepEqual(framed.body.content, [
  { type: 'text', text: '转头' },
  { type: 'image_url', image_url: { url: IMAGE }, role: 'first_frame' },
  { type: 'image_url', image_url: { url: LAST }, role: 'last_frame' },
])
assert.equal((framed.body.content as any[]).some((item) => String(item.role || '').startsWith('reference_')), false)

const maxCall = protocol.buildMinimaxRequest({
  model: 'minimax-h3-max',
  prompt: '海边',
  mode: 'image',
  resolution: '768P',
  duration: 5,
  firstFrameUrl: IMAGE,
  promptExpansionMode: 'quality',
})
assert.equal(maxCall.body.model, 'MiniMax-H3-Max')
assert.deepEqual(maxCall.body.extra, { prompt_expansion_mode: 'quality' })

assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3', prompt: '海边', mode: 'text' as 'image', resolution: '768P', duration: 5,
}), /图生视频|多模态参考/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3', prompt: '海边', mode: 'image', resolution: '768P', duration: 5,
  firstFrameUrl: IMAGE,
  references: [{ kind: 'image', url: LAST }],
}), /参考素材/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3', prompt: '海边', mode: 'reference', resolution: '768P', duration: 5,
  firstFrameUrl: IMAGE,
  references: [{ kind: 'image', url: IMAGE }],
  parts: [{ type: 'text', text: '海边' }],
}), /首尾帧/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3', prompt: '   ', mode: 'image', resolution: '768P', duration: 5, firstFrameUrl: IMAGE,
}), /提示词/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3', prompt: '海边', mode: 'image', resolution: '480P', duration: 5, firstFrameUrl: IMAGE,
}), /768P|2K/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3-Lite', prompt: '海边', mode: 'image', resolution: '2K', duration: 5, firstFrameUrl: IMAGE,
}), /2K|480P/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3', prompt: '海边', mode: 'image', resolution: '768P', duration: 3, firstFrameUrl: IMAGE,
}), /4/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3-Max', prompt: '海边', mode: 'image', resolution: '768P', duration: 4, firstFrameUrl: IMAGE,
}), /5/)
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3-Lite', prompt: '海边', mode: 'reference', resolution: '768P', ratio: 'adaptive', duration: 5,
  references: [{ kind: 'image', url: IMAGE }],
  parts: [{ type: 'text', text: '海边' }],
}), /具体比例/)
assert.doesNotThrow(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3-Lite', prompt: '海边', mode: 'reference', resolution: '768P', ratio: '9:16', duration: 15,
  references: [{ kind: 'image', url: IMAGE }],
  parts: [{ type: 'text', text: '海边' }],
}))
assert.throws(() => protocol.buildMinimaxRequest({
  model: 'MiniMax-H3', prompt: '海边', mode: 'image', resolution: '768P', duration: 5, firstFrameUrl: IMAGE,
  promptExpansionMode: 'balanced',
}), /Max/)
assert.equal(protocol.validateReferences('minimax', [{ kind: 'video', url: VIDEO, duration: 15.03 }]), null)
assert.match(protocol.validateReferences('minimax', [{ kind: 'video', url: VIDEO, duration: 15.06 }]) || '', /15/)
assert.equal(protocol.validateReferences('minimax', [
  { kind: 'video', url: VIDEO, duration: 10 },
  { kind: 'video', url: VIDEO, duration: 5.03 },
]), null)
assert.match(protocol.validateReferences('minimax', [
  { kind: 'audio', url: AUDIO, duration: 10 },
  { kind: 'audio', url: AUDIO, duration: 5.06 },
]) || '', /15/)
assert.match(protocol.validateReferences('minimax', [{ kind: 'image', url: 'https://example.oss-cn-beijing.aliyuncs.com/a.gif' }]) || '', /JPG|HEIC/)
assert.equal(protocol.validateReferences('minimax', Array.from({ length: 9 }, () => ({ kind: 'image' as const, url: IMAGE }))), null)
assert.match(protocol.validateReferences('minimax', Array.from({ length: 10 }, () => ({ kind: 'image' as const, url: IMAGE }))) || '', /9/)
assert.match(protocol.validateReferences('wan', [{ kind: 'video', url: VIDEO, duration: 15.03 }]) || '', /15/)

assert.equal(protocol.parseMinimaxSubmit({ task_id: '424010985738629' }), '424010985738629')
assert.equal(protocol.parseMinimaxSubmit({ task: { id: 'task-flat' } }), 'task-flat')
const signed = 'https://cdn.hailuoai.com/output.mp4?Expires=1&OSSAccessKeyId=fixture&Signature=fixture'
assert.equal(protocol.parseMinimaxQuery({
  task: { status: 'succeeded', content: { url: signed } },
}).videoUrl, signed)
assert.equal(protocol.parseMinimaxQuery({ status: 'running' }).status, 'in_progress')
assert.equal(protocol.parseMinimaxQuery({ status: 'queued' }).status, 'queued')
assert.equal(protocol.parseMinimaxQuery({
  task: { status: 'failed', error: { code: '1026', message: `sensitive ${SECRET}` } },
}).errorMessage, `sensitive ${SECRET}`)
assert.equal(protocol.parseMinimaxQuery({ status: 'cancelled' }).status, 'failed')

const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { videosRouter, advanceVideoTask } = await import('../server/src/routes/videos.js')
const express = (await import('express')).default

initSchema()
const provider = db.prepare(`SELECT * FROM api_providers WHERE code = 'minimax'`).get() as any
const providers = db.prepare(`SELECT COUNT(*) AS n FROM api_providers WHERE code = 'minimax'`).get() as { n: number }
assert.equal(providers.n, 1)
assert.equal(provider.adapter, 'minimax_image')
assert.equal(provider.base_url, 'https://api.minimax.cn/v1')
const imageLogical = db.prepare(`SELECT * FROM ai_logical_models WHERE code = 'minimax-h3'`).get() as any
assert.equal(imageLogical.kind, 'image')
assert.equal(imageLogical.name, 'minimax H3')
const imageChannel = db.prepare(`SELECT * FROM ai_models WHERE provider_id = ? AND model_id = 'minimax-h3'`).get(provider.id) as any
assert.equal(imageChannel.supports_image_gen, 1)
assert.equal(imageChannel.supports_video, 0)
for (const [modelId, logicalCode] of [
  ['MiniMax-H3', 'minimax-h3-video'],
  ['MiniMax-H3-Highspeed', 'minimax-h3-highspeed'],
  ['MiniMax-H3-Lite', 'minimax-h3-lite'],
  ['MiniMax-H3-Max', 'minimax-h3-max'],
] as const) {
  const logical = db.prepare(`SELECT id FROM ai_logical_models WHERE code = ?`).get(logicalCode) as { id: number }
  const channel = db.prepare(`SELECT * FROM ai_models WHERE provider_id = ? AND model_id = ?`).get(provider.id, modelId) as any
  assert.equal(channel.provider_id, provider.id)
  assert.equal(channel.logical_model_id, logical.id)
  assert.equal(channel.supports_video, 1)
  assert.equal(channel.supports_image_gen, 0)
  const prices = db.prepare(`SELECT COUNT(*) AS n FROM channel_model_prices WHERE logical_model_id = ?`).get(logical.id) as { n: number }
  assert.equal(prices.n, 0)
}

const userId = Number(db.prepare(`
  INSERT INTO users (username, password_hash, role, status, points, video_enabled)
  VALUES ('minimax-video', 'unused', 'user', 'active', 20, 1)
`).run().lastInsertRowid)
const token = signToken({ userId, username: 'minimax-video', role: 'user' })
const app = express()
app.use(express.json())
app.use('/api/videos', videosRouter)
const server = app.listen(0, '127.0.0.1')
await new Promise<void>((resolve) => server.once('listening', () => resolve()))
const port = (server.address() as { port: number }).port

async function call(pathname: string, method = 'GET', body?: unknown) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await response.json() as { success: boolean; error?: string; data?: any }
  return { status: response.status, json }
}

const codes = ['minimax-h3-video', 'minimax-h3-highspeed', 'minimax-h3-lite', 'minimax-h3-max']
try {
  const hidden = await call('/api/videos/models')
  assert.equal(hidden.json.data.some((item: { code: string }) => codes.includes(item.code)), false)
  db.prepare(`INSERT INTO api_provider_keys (provider_id, name, encrypted_key, key_iv, key_tag, key_hint, priority, status)
    VALUES (?, 'fixture', ?, '', '', 'fixture', 1, 'active')`).run(provider.id, SECRET)
  const shown = await call('/api/videos/models')
  const listed = shown.json.data.filter((item: { code: string }) => codes.includes(item.code))
  assert.equal(listed.length, 4)
  assert.equal(shown.json.data.some((item: { code: string }) => item.code === 'minimax-h3'), false)
  const byCode = Object.fromEntries(listed.map((item: { code: string }) => [item.code, item]))
  assert.equal(byCode['minimax-h3-video'].name, 'MiniMax H3')
  assert.equal(byCode['minimax-h3-video'].family, 'minimax')
  assert.equal(byCode['minimax-h3-video'].ready, true)
  assert.equal(byCode['minimax-h3-video'].lastFrame, true)
  assert.equal(byCode['minimax-h3-video'].referenceAudio, false)
  assert.equal(byCode['minimax-h3-video'].audio, false)
  assert.equal(byCode['minimax-h3-video'].smartDuration, false)
  assert.equal(byCode['minimax-h3-video'].durationMin, 4)
  assert.equal(byCode['minimax-h3-video'].durationMax, 15)
  assert.equal(byCode['minimax-h3-video'].maxPromptChars, 7000)
  assert.deepEqual(byCode['minimax-h3-video'].resolutions, ['768P', '2K'])
  assert.deepEqual(byCode['minimax-h3-video'].aspectRatios, ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
  assert.deepEqual(byCode['minimax-h3-video'].credits, {})
  assert.deepEqual(byCode['minimax-h3-video'].promptExpansionModes, [])
  assert.equal(byCode['minimax-h3-video'].refImageMax, 9)
  assert.equal(byCode['minimax-h3-video'].refVideoCountMax, 3)
  assert.equal(byCode['minimax-h3-video'].refAudioCountMax, 3)
  assert.equal(byCode['minimax-h3-video'].refVideoMin, 2)
  assert.equal(byCode['minimax-h3-video'].refVideoMax, 15)
  assert.equal(byCode['minimax-h3-video'].refVideoTotalMax, 15)
  assert.equal(byCode['minimax-h3-video'].refAudioMin, 2)
  assert.equal(byCode['minimax-h3-video'].refAudioTotalMax, 15)
  assert.equal(byCode['minimax-h3-video'].imageMaxMb, 30)
  assert.equal(byCode['minimax-h3-video'].videoMaxMb, 50)
  assert.equal(byCode['minimax-h3-video'].audioMaxMb, 15)
  assert.equal(byCode['minimax-h3-video'].imageMinPx, 256)
  assert.equal(byCode['minimax-h3-video'].imageMaxPx, 5760)
  assert.equal(byCode['minimax-h3-video'].aspectMin, 0.4)
  assert.equal(byCode['minimax-h3-video'].aspectMax, 2.5)
  for (const code of ['minimax-h3-highspeed', 'minimax-h3-lite', 'minimax-h3-max']) {
    assert.deepEqual(byCode[code].resolutions, ['480P', '768P'])
    assert.equal(byCode[code].resolutions.includes('2K'), false)
  }
  assert.equal(byCode['minimax-h3-highspeed'].durationMin, 4)
  assert.equal(byCode['minimax-h3-lite'].aspectRatios.includes('adaptive'), false)
  assert.equal(byCode['minimax-h3-max'].durationMin, 5)
  assert.deepEqual(byCode['minimax-h3-max'].promptExpansionModes, ['disabled', 'balanced', 'quality'])
  assert.equal(byCode['minimax-h3-max'].promptExpansionDefault, 'balanced')

  db.prepare(`UPDATE api_providers SET status = 'disabled' WHERE id = ?`).run(provider.id)
  const disabled = await call('/api/videos/models')
  assert.equal(disabled.json.data.some((item: { code: string }) => codes.includes(item.code)), false)
  db.prepare(`UPDATE api_providers SET status = 'active' WHERE id = ?`).run(provider.id)
  db.prepare(`UPDATE api_provider_keys SET status = 'disabled' WHERE provider_id = ?`).run(provider.id)
  const noKey = await call('/api/videos/models')
  assert.equal(noKey.json.data.some((item: { code: string }) => codes.includes(item.code)), false)
  db.prepare(`UPDATE api_provider_keys SET status = 'active' WHERE provider_id = ?`).run(provider.id)

  const ids = Object.fromEntries(listed.map((item: { code: string; id: number }) => [item.code, item.id]))
  const textMode = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-video'], prompt: '小猫', mode: 'text', resolution: '768P', ratio: '16:9', duration: 5,
  })
  assert.equal(textMode.status, 400)
  assert.match(textMode.json.error || '', /图生视频/)
  const emptyPrompt = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-video'], prompt: '  ', mode: 'image', resolution: '768P', ratio: '16:9', duration: 5,
    firstFrameUrl: IMAGE,
  })
  assert.equal(emptyPrompt.status, 400)
  assert.match(emptyPrompt.json.error || '', /提示词/)
  const liteRatio = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-lite'], mode: 'reference', resolution: '768P', ratio: 'adaptive', duration: 5,
    parts: [{ type: 'text', text: '海边' }],
    references: [{ kind: 'image', url: IMAGE }],
  })
  assert.equal(liteRatio.status, 400)
  assert.match(liteRatio.json.error || '', /比例/)
  const maxShort = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-max'], prompt: '海边', mode: 'image', resolution: '768P', ratio: '16:9', duration: 4,
    firstFrameUrl: IMAGE,
  })
  assert.equal(maxShort.status, 400)
  assert.match(maxShort.json.error || '', /5/)
  const lite2k = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-lite'], prompt: '海边', mode: 'image', resolution: '2K', ratio: '16:9', duration: 5,
    firstFrameUrl: IMAGE,
  })
  assert.equal(lite2k.status, 400)
  assert.match(lite2k.json.error || '', /分辨率|2K/)
  const mixed = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-video'], mode: 'reference', resolution: '768P', ratio: '16:9', duration: 5,
    firstFrameUrl: IMAGE,
    parts: [{ type: 'text', text: '海边' }],
    references: [{ kind: 'image', url: IMAGE }],
  })
  assert.equal(mixed.status, 400)
  assert.match(mixed.json.error || '', /首尾帧/)
  const slack = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-video'], mode: 'reference', resolution: '768P', ratio: '16:9', duration: 5,
    parts: [{ type: 'text', text: '跟着' }, { type: 'video', index: 1 }],
    references: [{ kind: 'video', url: VIDEO, duration: 15.06 }],
  })
  assert.equal(slack.status, 400)
  assert.match(slack.json.error || '', /15/)
  const expansion = await call('/api/videos', 'POST', {
    logicalModelId: ids['minimax-h3-video'], prompt: '海边', mode: 'image', resolution: '768P', duration: 5,
    firstFrameUrl: IMAGE, promptExpansionMode: 'quality',
  })
  assert.equal(expansion.status, 400)
  assert.match(expansion.json.error || '', /Max/)

  const originalFetch = globalThis.fetch
  const logs: string[] = []
  const methods = ['log', 'info', 'debug', 'warn', 'error'] as const
  const originals = Object.fromEntries(methods.map((method) => [method, console[method]]))
  for (const method of methods) {
    console[method] = (...args: unknown[]) => {
      logs.push(args.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join(' '))
    }
  }
  let upstream: { url: string; init?: RequestInit } | undefined
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const href = String(url)
    if (href.startsWith('http://127.0.0.1:')) return originalFetch(url, init)
    upstream = { url: href, init }
    const body = JSON.parse(String(init?.body || '{}'))
    if (body.prompt === 'fail' || (Array.isArray(body.content) && body.content.some((item: { text?: string }) => item.text === 'fail'))) {
      return new Response(JSON.stringify({ error: { message: `bad ${SECRET}` } }), { status: 500 })
    }
    return Response.json({ task_id: 'task-h3' })
  }) as typeof fetch
  try {
    const created = await call('/api/videos', 'POST', {
      logicalModelId: ids['minimax-h3-video'],
      mode: 'reference',
      resolution: '2K',
      ratio: 'adaptive',
      duration: 5,
      parts: [
        { type: 'text', text: '让' },
        { type: 'image', index: 1 },
        { type: 'video', index: 1 },
        { type: 'audio', index: 1 },
      ],
      references: [
        { kind: 'image', url: IMAGE },
        { kind: 'video', url: VIDEO, duration: 15.03 },
        { kind: 'audio', url: AUDIO, duration: 4 },
      ],
    })
    assert.equal(created.status, 200, created.json.error)
    assert.equal(created.json.data.pointsCost, 0)
    assert.equal(created.json.data.model, 'MiniMax-H3')
    assert.equal((db.prepare(`SELECT points FROM users WHERE id = ?`).get(userId) as { points: number }).points, 20)
    assert.equal(upstream?.url, 'https://api.minimax.cn/v2/video_generation')
    assert.equal(new Headers(upstream?.init?.headers).get('authorization'), `Bearer ${SECRET}`)
    const sent = JSON.parse(String(upstream?.init?.body))
    assert.equal(sent.model, 'MiniMax-H3')
    assert.equal(sent.aigc_watermark, false)
    assert.equal(sent.ratio, 'adaptive')
    assert.equal(JSON.stringify(sent).includes(SECRET), false)
    assert.equal(sent.content.some((item: { role?: string }) => item.role === 'first_frame'), false)
    assert.equal(sent.content.some((item: { role?: string }) => item.role === 'reference_audio'), true)

    const imageTask = await call('/api/videos', 'POST', {
      logicalModelId: ids['minimax-h3-max'],
      prompt: '转头',
      mode: 'image',
      resolution: '480P',
      ratio: '16:9',
      duration: 5,
      firstFrameUrl: IMAGE,
      lastFrameUrl: LAST,
      promptExpansionMode: 'balanced',
    })
    assert.equal(imageTask.status, 200, imageTask.json.error)
    const imageBody = JSON.parse(String(upstream?.init?.body))
    assert.equal(imageBody.model, 'MiniMax-H3-Max')
    assert.equal(imageBody.ratio, 'adaptive')
    assert.deepEqual(imageBody.extra, { prompt_expansion_mode: 'balanced' })
    assert.equal(imageBody.content.find((item: { role?: string }) => item.role === 'first_frame')?.image_url.url, IMAGE)
    assert.equal(imageBody.content.find((item: { role?: string }) => item.role === 'last_frame')?.image_url.url, LAST)
    assert.equal(imageBody.content.some((item: { role?: string }) => String(item.role || '').startsWith('reference_')), false)

    const failed = await call('/api/videos', 'POST', {
      logicalModelId: ids['minimax-h3-video'],
      prompt: 'fail',
      mode: 'image',
      resolution: '768P',
      duration: 5,
      firstFrameUrl: IMAGE,
    })
    assert.equal(failed.status, 502)
    assert.equal(String(failed.json.error || '').includes(SECRET), false)
    assert.match(failed.json.error || '', /bad \*\*\*/)
    assert.equal(logs.some((line) => line.includes(SECRET)), false)
  } finally {
    globalThis.fetch = originalFetch
    for (const method of methods) console[method] = originals[method]
  }

  const logicalId = (db.prepare(`SELECT id FROM ai_logical_models WHERE code = 'minimax-h3-video'`).get() as { id: number }).id
  const channelId = (db.prepare(`SELECT id FROM ai_models WHERE provider_id = ? AND model_id = 'MiniMax-H3'`).get(provider.id) as { id: number }).id
  const taskId = Number(db.prepare(`
    INSERT INTO video_tasks (
      task_no, user_id, logical_model_id, channel_model_id, channel_provider_id, provider_code,
      provider_task_id, mode, prompt, resolution, ratio, duration, audio, input_media, status, progress, points_cost
    ) VALUES ('vid-minimax-import', ?, ?, ?, ?, 'minimax', 'task-9', 'image', '转头', '768P', 'adaptive', 5, 0, '[]', 'queued', 10, 0)
  `).run(userId, logicalId, channelId, provider.id).lastInsertRowid)
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const href = String(url)
    if (href.startsWith('http://127.0.0.1:')) return originalFetch(url, init)
    if (href === 'https://api.minimax.cn/v2/query/video_generation/task-9') {
      assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${SECRET}`)
      return Response.json({ task: { id: 'task-9', status: 'succeeded', content: { url: signed } } })
    }
    if (href === signed) return new Response(Buffer.from('fake-mp4'), { status: 200, headers: { 'content-type': 'video/mp4' } })
    return new Response('no', { status: 404 })
  }) as typeof fetch
  try {
    await advanceVideoTask(taskId)
    const stored = db.prepare(`SELECT status, result_url FROM video_tasks WHERE id = ?`).get(taskId) as { status: string; result_url: string }
    assert.equal(stored.status, 'completed')
    assert.match(stored.result_url, /^\/api\/files\//)
    assert.equal(stored.result_url.includes('Signature'), false)
    assert.equal(stored.result_url.includes(SECRET), false)
  } finally {
    globalThis.fetch = originalFetch
  }
} finally {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  db.close()
}
