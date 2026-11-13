/** 官方图片请求组装与种子。不调用真实上游，也不写入任何 Key。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-minimax-image-'))
process.env.MOMO_DB_PATH = path.join(directory, 'test.db')

const { formatRmbFromCredits } = await import('../src/services/userFacingChannels.ts')
const { formatModelPrice } = await import('../src/services/billingMode.ts')
const {
  MINIMAX_IMAGE_CHANNEL_CREDITS,
  MINIMAX_IMAGE_SALE_YUAN,
  MINIMAX_IMAGE_TIMEOUT_MS,
  MINIMAX_IMAGE_UPSTREAM_MODEL,
  buildMinimaxImageCall,
  readMinimaxImages,
  resolveMinimaxImageBase,
} = await import('../server/src/providers/minimaxImageProtocol.ts')

const SECRET = 'unit-test-key'
const FORBIDDEN_UI = /MiniMax-H3|minimax-H3|MiniMax-H3-Image/

assert.equal(MINIMAX_IMAGE_TIMEOUT_MS, 600_000)
assert.equal(MINIMAX_IMAGE_UPSTREAM_MODEL, 'MiniMax-H3-Image')
assert.equal(resolveMinimaxImageBase(''), 'https://api.minimax.cn/v1')
assert.equal(resolveMinimaxImageBase('https://api.minimax.cn/v1/'), 'https://api.minimax.cn/v1')
assert.equal(MINIMAX_IMAGE_SALE_YUAN, 0.25)
assert.equal(formatModelPrice('minimax-h3', MINIMAX_IMAGE_SALE_YUAN), '¥0.25')
assert.equal(Math.round(1000 * 0.01 / 35 * 1e6) / 1e6, MINIMAX_IMAGE_CHANNEL_CREDITS)
assert.equal(formatRmbFromCredits(MINIMAX_IMAGE_CHANNEL_CREDITS), '¥0.01')
assert.equal(formatModelPrice('gpt-image-2', 0.1), '0.10 积分')

for (const ratio of ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9', '3:1', '1:3']) {
  for (const area of ['1K', '2K', '4K']) {
    const call = buildMinimaxImageCall({ prompt: '一只猫', aspectRatio: ratio, resolution: area })
    assert.equal(call.path, '/v1/images/generations')
    assert.equal(call.body.model, 'MiniMax-H3-Image')
    assert.equal(call.body.size, 'auto')
    assert.equal(call.body.aspect_ratio, ratio)
    assert.equal(call.body.area, area)
    assert.equal(call.body.response_format, 'url')
    assert.equal(call.body.output_format, 'jpeg')
    assert.equal(call.body.n, 1)
    assert.equal(Object.hasOwn(call.body, 'images'), false)
    assert.equal(Object.hasOwn(call.body, 'stream'), false)
    assert.equal(Object.hasOwn(call.body, 'disable_prompt_enhanced'), false)
    assert.doesNotMatch(String(call.body.size), /^\d+x\d+$/)
    assert.equal(JSON.stringify(call.body).includes(SECRET), false)
  }
}

const edited = buildMinimaxImageCall({
  prompt: '把@图片1换成@图片2',
  aspectRatio: '3:4',
  resolution: '2K',
  imageUrls: ['https://cdn.example/a.jpg', 'https://cdn.example/b.png'],
})
assert.equal(edited.path, '/v1/images/edits')
assert.equal(edited.body.prompt, '把图1换成图2')
assert.deepEqual(edited.body.images, [
  { image_url: 'https://cdn.example/a.jpg' },
  { image_url: 'https://cdn.example/b.png' },
])
assert.equal(edited.body.size, 'auto')
assert.equal(edited.body.aspect_ratio, '3:4')
assert.equal(edited.body.area, '2K')

assert.throws(() => buildMinimaxImageCall({ prompt: '猫', aspectRatio: '1:4', resolution: '1K' }), /1:3/)
assert.throws(() => buildMinimaxImageCall({ prompt: '猫', aspectRatio: '8:1', resolution: '1K' }), /1:3/)
assert.throws(() => buildMinimaxImageCall({ prompt: '猫', aspectRatio: '1:1', resolution: '512' }), /清晰度/)
assert.throws(() => buildMinimaxImageCall({
  prompt: '猫', aspectRatio: '1:1', resolution: '1K', imageUrls: Array.from({ length: 17 }, () => 'https://cdn.example/a.jpg'),
}), /16/)
assert.deepEqual(readMinimaxImages({
  data: [
    { url: 'https://cdn.example/ok.jpg', size: '1024x1024' },
    { error: { code: '1027', message: 'output image failed content safety check' } },
  ],
}), [{ url: 'https://cdn.example/ok.jpg', mimeType: 'image/jpeg' }])
assert.throws(() => readMinimaxImages({ data: [{ error: { message: 'failed' } }] }), /failed/)

for (const file of [
  'src/components/GenerationForm.vue',
  'src/composables/useGenerationModelOptions.ts',
  'src/services/billingMode.ts',
  'src/views/free-gen/FreeGenPage.vue',
  'server/src/db/logicalModels.ts',
]) {
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), FORBIDDEN_UI, file)
}
assert.equal(fs.readFileSync('server/src/db/seedMinimaxImage.ts', 'utf8').includes('api_provider_keys'), false)
assert.match(fs.readFileSync('server/src/providers/minimaxImage.ts', 'utf8'), /MINIMAX_IMAGE_TIMEOUT_MS/)
assert.doesNotMatch(fs.readFileSync('server/src/providers/minimaxImage.ts', 'utf8'), /console\.(log|info|debug|warn)/)

const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { seedMinimaxImageChannel } = await import('../server/src/db/seedMinimaxImage.js')
const { seedCanonicalLogicalModelPricing, syncCanonicalLogicalModels } = await import('../server/src/db/logicalModels.js')
const { yuanFromCredits } = await import('../server/src/db/channelPrices.js')
const { buildPointsImageModels } = await import('../server/src/utils/imageCatalog.js')
const { minimaxImageAdapter } = await import('../server/src/providers/minimaxImage.js')
const { joinUrl } = await import('../server/src/providers/http.js')

initSchema()
const logical = db.prepare(`SELECT * FROM ai_logical_models WHERE code = 'minimax-h3'`).get() as any
const provider = db.prepare(`SELECT * FROM api_providers WHERE code = 'minimax'`).get() as any
const channel = db.prepare(`SELECT * FROM ai_models WHERE provider_id = ? AND model_id = 'minimax-h3'`).get(provider.id) as any
assert.equal(logical.name, 'minimax H3')
assert.equal(logical.code, 'minimax-h3')
assert.equal(logical.status, 'active')
assert.deepEqual(JSON.parse(logical.sale_pricing), { '1K': 0.25, '2K': 0.25, '4K': 0.25 })
assert.equal(JSON.parse(logical.default_params).maxReferenceImages, 16)
assert.equal(provider.base_url, 'https://api.minimax.cn/v1')
assert.equal(provider.adapter, 'minimax_image')
assert.equal(channel.model_id, 'minimax-h3')
assert.equal(channel.display_name, 'minimax H3')
assert.equal(channel.supports_image_gen, 1)
assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM api_provider_keys WHERE provider_id = ?`).get(provider.id) as any).n, 0)
for (const resolution of ['1K', '2K', '4K']) {
  const row = db.prepare(`SELECT credits FROM channel_model_prices WHERE provider_id = ? AND logical_model_id = ? AND resolution = ?`).get(provider.id, logical.id, resolution) as any
  assert.equal(row.credits, MINIMAX_IMAGE_CHANNEL_CREDITS)
  assert.equal(formatRmbFromCredits(row.credits), '¥0.01')
  assert.equal(yuanFromCredits(row.credits), 0.01)
}
assert.equal(buildPointsImageModels().some((model) => model.logicalCode === 'minimax-h3'), false)

const previousSale = JSON.stringify({ '1K': 0.01, '2K': 0.01, '4K': 0.01 })
db.prepare(`UPDATE ai_logical_models SET name = '神秘模型 3', status = 'disabled', sale_pricing = ? WHERE id = ?`).run(previousSale, logical.id)
db.prepare(`UPDATE ai_models SET display_name = '神秘模型 3' WHERE id = ?`).run(channel.id)
syncCanonicalLogicalModels()
seedCanonicalLogicalModelPricing()
seedMinimaxImageChannel()
const migrated = db.prepare(`SELECT name, status, sale_pricing FROM ai_logical_models WHERE id = ?`).get(logical.id) as any
assert.equal(migrated.name, 'minimax H3')
assert.equal(migrated.status, 'active')
assert.deepEqual(JSON.parse(migrated.sale_pricing), { '1K': 0.25, '2K': 0.25, '4K': 0.25 })
assert.equal((db.prepare(`SELECT display_name FROM ai_models WHERE id = ?`).get(channel.id) as any).display_name, 'minimax H3')

db.prepare(`UPDATE ai_logical_models SET name = '自定义名称', sale_pricing = ? WHERE id = ?`).run(JSON.stringify({ '1K': 0.02, '2K': 0.02, '4K': 0.02 }), logical.id)
db.prepare(`UPDATE ai_models SET display_name = '自定义名称' WHERE id = ?`).run(channel.id)
db.prepare(`UPDATE channel_model_prices SET credits = 1 WHERE logical_model_id = ?`).run(logical.id)
db.prepare(`UPDATE api_providers SET base_url = 'https://example.invalid/v1' WHERE id = ?`).run(provider.id)
seedMinimaxImageChannel()
seedCanonicalLogicalModelPricing()
assert.equal((db.prepare(`SELECT name FROM ai_logical_models WHERE id = ?`).get(logical.id) as any).name, '自定义名称')
assert.equal((db.prepare(`SELECT display_name FROM ai_models WHERE id = ?`).get(channel.id) as any).display_name, '自定义名称')
assert.equal((db.prepare(`SELECT sale_pricing FROM ai_logical_models WHERE id = ?`).get(logical.id) as any).sale_pricing, JSON.stringify({ '1K': 0.02, '2K': 0.02, '4K': 0.02 }))
assert.equal((db.prepare(`SELECT credits FROM channel_model_prices WHERE logical_model_id = ? AND resolution = '1K'`).get(logical.id) as any).credits, 1)
assert.equal((db.prepare(`SELECT base_url FROM api_providers WHERE id = ?`).get(provider.id) as any).base_url, 'https://example.invalid/v1')
db.prepare(`UPDATE ai_logical_models SET name = 'minimax H3', sale_pricing = ? WHERE id = ?`).run(JSON.stringify({ '1K': 0.25, '2K': 0.25, '4K': 0.25 }), logical.id)
db.prepare(`UPDATE ai_models SET display_name = 'minimax H3' WHERE id = ?`).run(channel.id)
db.prepare(`UPDATE api_providers SET base_url = 'https://api.minimax.cn/v1' WHERE id = ?`).run(provider.id)

db.prepare(`INSERT INTO api_provider_keys (provider_id, name, encrypted_key, key_iv, key_tag, key_hint, status)
  VALUES (?, 'fixture', ?, '', '', 'test', 'active')`).run(provider.id, SECRET)
const listed = buildPointsImageModels().find((model) => model.logicalCode === 'minimax-h3')
assert.ok(listed)
assert.equal(listed.displayName, 'minimax H3')
assert.deepEqual(listed.pricing, { '1K': 0.25, '2K': 0.25, '4K': 0.25 })
assert.deepEqual(listed.capabilities.resolutions, ['1K', '2K', '4K'])
assert.equal(listed.capabilities.maxReferenceImages, 16)
assert.equal(JSON.stringify(listed).includes('MiniMax-H3'), false)

const originalFetch = globalThis.fetch
const logs: string[] = []
const methods = ['log', 'info', 'debug', 'warn', 'error'] as const
const originals = Object.fromEntries(methods.map((method) => [method, console[method]]))
for (const method of methods) {
  console[method] = (...args: unknown[]) => {
    logs.push(args.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join(' '))
  }
}
try {
  const ctx = {
    providerId: provider.id,
    code: 'minimax',
    name: 'MiniMax',
    baseUrl: 'https://api.minimax.cn/v1',
    apiKey: SECRET,
  }
  let calls = 0
  let last: { url: string; init?: RequestInit } | undefined
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls += 1
    last = { url: String(url), init }
    const body = JSON.parse(String(init?.body || '{}'))
    if (body.prompt === 'fail') return new Response(JSON.stringify({ error: { message: `bad ${SECRET}` } }), { status: 500 })
    if (body.prompt === 'partial') {
      return Response.json({ data: [{ error: { message: 'output image failed content safety check' } }], usage: { generated_images: 0 } })
    }
    if (body.prompt === 'mixed') {
      return Response.json({
        output_format: 'jpeg',
        data: [{ url: 'https://cdn.example/out.jpg', size: '1024x1024', revised_prompt: '猫' }, { error: { message: 'failed' } }],
        usage: { generated_images: 1 },
      })
    }
    return Response.json({ data: [{ url: 'https://cdn.example/out.jpg', size: '1024x1024', revised_prompt: '猫' }], usage: { generated_images: 1 } })
  }) as typeof fetch

  const input = {
    model: 'minimax-h3',
    logicalCode: 'minimax-h3',
    prompt: '把@图片1放在窗边',
    aspectRatio: '1:1',
    resolution: '1K',
    n: 1,
    imageUrls: [] as string[],
  }
  assert.deepEqual(await minimaxImageAdapter.submitImageTask(input, ctx), {
    mode: 'sync',
    images: [{ url: 'https://cdn.example/out.jpg', mimeType: 'image/jpeg' }],
  })
  assert.equal(calls, 1)
  assert.equal(last?.url, joinUrl('https://api.minimax.cn/v1', '/v1/images/generations'))
  assert.equal(new Headers(last?.init?.headers).get('authorization'), `Bearer ${SECRET}`)
  const sent = JSON.parse(String(last?.init?.body))
  assert.equal(sent.model, 'MiniMax-H3-Image')
  assert.equal(sent.size, 'auto')
  assert.equal(sent.aspect_ratio, '1:1')
  assert.equal(sent.area, '1K')
  assert.equal(Object.hasOwn(sent, 'images'), false)
  assert.equal(JSON.stringify(sent).includes(SECRET), false)

  calls = 0
  await minimaxImageAdapter.submitImageTask({ ...input, prompt: '换成@图片1', imageUrls: ['https://cdn.example/ref.jpg'] }, ctx)
  assert.equal(calls, 1)
  assert.equal(last?.url, 'https://api.minimax.cn/v1/images/edits')
  const editBody = JSON.parse(String(last?.init?.body))
  assert.equal(editBody.prompt, '换成图1')
  assert.deepEqual(editBody.images, [{ image_url: 'https://cdn.example/ref.jpg' }])
  assert.equal(editBody.model, 'MiniMax-H3-Image')

  calls = 0
  await assert.rejects(() => minimaxImageAdapter.submitImageTask({ ...input, prompt: 'fail' }, ctx), /bad \*\*\*/)
  assert.equal(calls, 1)
  calls = 0
  await assert.rejects(() => minimaxImageAdapter.submitImageTask({ ...input, prompt: 'partial' }, ctx), /content safety/)
  assert.equal(calls, 1)
  calls = 0
  const mixed = await minimaxImageAdapter.submitImageTask({ ...input, prompt: 'mixed' }, ctx)
  assert.equal(mixed.images?.length, 1)
  assert.equal(calls, 1)

  calls = 0
  globalThis.fetch = (async () => {
    calls += 1
    throw new Error(`socket ${SECRET}`)
  }) as typeof fetch
  await assert.rejects(() => minimaxImageAdapter.submitImageTask(input, ctx), (error: any) => {
    assert.equal(String(error.message).includes(SECRET), false)
    assert.match(String(error.message), /socket/)
    return true
  })
  assert.equal(calls, 1)
  assert.equal(logs.some((line) => line.includes(SECRET)), false)
  originals.log('minimax image: request, edit routing, price, seed and no key leakage passed')
} finally {
  for (const method of methods) console[method] = originals[method]
  globalThis.fetch = originalFetch
  db.close()
  fs.rmSync(directory, { recursive: true, force: true })
}
