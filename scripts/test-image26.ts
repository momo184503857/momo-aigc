/** 独立临时库 + 模拟 HTTP 响应；验证 image2.6 接口契约，不产生付费调用。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-image26-'))
process.env.MOMO_DB_PATH = path.join(directory, 'test.db')
const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { seedOpenAiGptImage26Sunburst, seedToapisGptImage26 } = await import('../server/src/db/seedApiProviders.js')
const { seedCanonicalLogicalModelPricing } = await import('../server/src/db/logicalModels.js')
const { buildImageModels, buildPointsImageModels } = await import('../server/src/utils/imageCatalog.js')
const { toapisImageAdapter } = await import('../server/src/providers/toapisImage.js')
const { openaiImageAdapter } = await import('../server/src/providers/openaiImage.js')
const { toOpenAiGptImage26Size, parsePixelSize } = await import('../server/src/utils/imageSize.js')
const { initAiProviderMigration } = await import('../server/src/db/migrateAiProvider.js')
const { encryptKey, resolveKeyPlain } = await import('../server/src/utils/crypto.js')
const { submitToapis, pollToapis } = await import('../src/services/directUpstream.js')
const originalFetch = globalThis.fetch
try {
  initSchema()
  const logical = db.prepare(`SELECT * FROM ai_logical_models WHERE code = 'gpt-image-2.6'`).get() as any
  const channel = db.prepare(`SELECT * FROM ai_models WHERE logical_model_id = ?`).get(logical.id) as any
  const prices = { '1K': 0.13, '2K': 0.17, '4K': 0.21 }
  assert.equal(logical.name, 'image2.6')
  assert.deepEqual(JSON.parse(logical.sale_pricing), prices)
  assert.equal(channel.model_id, 'gpt-image-2.6-sunburst')
  assert.equal(channel.route_enabled, 1)
  assert.deepEqual(JSON.parse(channel.cost_pricing), prices)
  // 使网页目录可用：仅在临时库添加测试 Key。
  db.prepare(`INSERT INTO api_provider_keys
    (provider_id, name, encrypted_key, key_iv, key_tag, key_hint, status)
    VALUES (?, 'fixture', 'test-only', '', '', 'test', 'active')`).run(channel.provider_id)
  const directModel = buildImageModels().find(m => m.id === logical.id)!
  const pointsModel = buildPointsImageModels().find(m => m.id === logical.id)!
  assert.equal(buildImageModels()[0]?.id, logical.id)
  assert.equal(buildPointsImageModels()[0]?.id, logical.id)
  assert.ok(pointsModel)
  assert.deepEqual(pointsModel.pricing, prices)
  assert.deepEqual(directModel.pricing, { '1K': 3.6, '2K': 4.8, '4K': 6 })
  assert.equal(directModel.routes[0]?.upstreamModelId, 'gpt-image-2.6-sunburst')
  assert.equal(pointsModel.capabilities.maxReferenceImages, 10)
  assert.equal(directModel.capabilities.maxReferenceImages, 10)
  assert.deepEqual(pointsModel.capabilities.resolutions, ['1K', '2K', '4K'])
  assert.equal(pointsModel.capabilities.aspectRatiosByResolution['4K'].length, 11)
  assert.equal(pointsModel.capabilities.aspectRatiosByResolution['4K'][0], 'auto')

  const sunburst = db.prepare(`SELECT * FROM ai_logical_models WHERE code = 'gpt-image-2.6-sunburst'`).get() as any
  const officialRoute = db.prepare(`
    SELECT m.*, p.code AS provider_code, p.base_url, p.adapter
    FROM ai_models m JOIN api_providers p ON p.id = m.provider_id WHERE m.logical_model_id = ?
  `).get(sunburst.id) as any
  assert.equal(sunburst.name, 'gpt-image-2.6-sunburst')
  assert.equal(sunburst.status, 'active')
  assert.notEqual(sunburst.id, logical.id)
  assert.deepEqual(JSON.parse(sunburst.sale_pricing), prices)
  assert.equal(officialRoute.provider_code, 'openai-official')
  assert.equal(officialRoute.base_url, 'https://api.openai.com')
  assert.equal(officialRoute.adapter, 'openai_image')
  assert.equal(officialRoute.model_id, sunburst.code)
  assert.equal(JSON.parse(officialRoute.param_overrides).imageQuality, 'low')
  assert.equal(buildPointsImageModels().some(m => m.id === sunburst.id), false)
  const encryptedKey = encryptKey('test-only')
  const officialKey = db.prepare(`INSERT INTO api_provider_keys
    (provider_id, name, encrypted_key, key_iv, key_tag) VALUES (?, 'official fixture', ?, ?, ?)`)
    .run(officialRoute.provider_id, encryptedKey.ciphertext, encryptedKey.iv, encryptedKey.tag)
  initAiProviderMigration()
  const storedKey = db.prepare('SELECT encrypted_key, key_iv, key_tag FROM api_provider_keys WHERE id=?')
    .get(officialKey.lastInsertRowid) as Parameters<typeof resolveKeyPlain>[0]
  assert.equal(storedKey.key_iv, encryptedKey.iv)
  assert.equal(resolveKeyPlain(storedKey), 'test-only')
  // 验证此前配置在 image2.6 下的本地官方渠道可以原地迁移，保留渠道、Key 和已有配置。
  db.prepare(`UPDATE ai_models SET logical_model_id = ?, route_priority = 10 WHERE id = ?`).run(logical.id, officialRoute.id)
  db.prepare(`DELETE FROM system_config WHERE key = 'seed_openai_gpt_image_26_sunburst_v1'`).run()
  seedOpenAiGptImage26Sunburst()
  assert.deepEqual(db.prepare(`SELECT logical_model_id, route_priority FROM ai_models WHERE id = ?`).get(officialRoute.id),
    { logical_model_id: sunburst.id, route_priority: 10 })
  assert.equal(db.prepare(`SELECT logical_model_id FROM ai_models WHERE id = ?`).pluck().get(channel.id), logical.id)
  const authorizedUserId = Number(db.prepare(`
    INSERT INTO users (username, password_hash, sunburst_enabled) VALUES ('sunburst-fixture', 'unused', 1)
  `).run().lastInsertRowid)
  assert.deepEqual(buildPointsImageModels(authorizedUserId).find(m => m.id === sunburst.id)?.pricing, prices)
  db.prepare(`UPDATE ai_models SET route_enabled = 0 WHERE id = ?`).run(officialRoute.id)
  seedOpenAiGptImage26Sunburst()
  assert.equal(buildPointsImageModels(authorizedUserId).some(m => m.id === sunburst.id), false)

  const ctx = { providerId: channel.provider_id, code: 'toapis', name: 'mock', baseUrl: 'https://mock.invalid', apiKey: 'test-only' }
  let lastBody: any
  globalThis.fetch = (async (url, init) => {
    assert.match(String(url), /^https:\/\/mock\.invalid\/v1\/images\/generations/)
    if (init?.method === 'POST') {
      lastBody = JSON.parse(String(init.body))
      return Response.json({ id: 'image26-test-task', status: 'pending' })
    }
    return Response.json({ status: 'completed', progress: 100, result: { data: [{ url: 'https://images.invalid/result.png' }] } })
  }) as typeof fetch
  for (const resolution of ['1K', '2K', '4K']) {
    for (const imageUrls of [[], ['https://images.invalid/reference.png']]) {
      const input = { logicalCode: logical.code, model: channel.model_id, prompt: '商品图', aspectRatio: '3:4', resolution, n: 1, imageUrls }
      const expected = {
        model: 'gpt-image-2.6-sunburst', prompt: '商品图', n: 1, size: '3:4', resolution, quality: 'high',
        ...(imageUrls.length ? { reference_images: imageUrls } : {}),
      }
      assert.deepEqual(await toapisImageAdapter.submitImageTask(input, ctx), { mode: 'async', providerTaskId: 'image26-test-task' })
      assert.deepEqual(lastBody, expected)
      assert.deepEqual(await submitToapis({ ...input, baseUrl: ctx.baseUrl, apiKey: ctx.apiKey, refs: imageUrls.map(url => ({ url })) }), { providerTaskId: 'image26-test-task' })
      assert.deepEqual(lastBody, expected)
    }
  }
  assert.deepEqual((await toapisImageAdapter.queryImageTask('image26-test-task', ctx)).resultUrls, ['https://images.invalid/result.png'])
  assert.deepEqual((await pollToapis(ctx.baseUrl, ctx.apiKey, 'image26-test-task')).resultUrls, ['https://images.invalid/result.png'])
  // 保持原有模型的协议分支。
  for (const [code, quality] of [['gpt-image-2', 'low'], ['gpt-image-2.5', 'max']]) {
    await toapisImageAdapter.submitImageTask({ model: code!, logicalCode: code, prompt: 'test', aspectRatio: '1:1', resolution: '1K', n: 1, imageUrls: [] }, ctx)
    assert.equal(lastBody.quality, quality)
  }
  // auto 比例在 ToAPIs 透传 size: 'auto'（ToAPIs 允许值含 auto）
  await toapisImageAdapter.submitImageTask({
    logicalCode: logical.code, model: channel.model_id, prompt: '自动比例', aspectRatio: 'auto', resolution: '2K', n: 1, imageUrls: [],
  }, ctx)
  assert.equal(lastBody.size, 'auto')
  assert.equal(lastBody.resolution, '2K')
  await submitToapis({
    logicalCode: logical.code, model: channel.model_id, prompt: '自动比例', aspectRatio: 'auto', resolution: '2K',
    baseUrl: ctx.baseUrl, apiKey: ctx.apiKey, refs: [],
  })
  assert.equal(lastBody.size, 'auto')
  assert.equal(lastBody.resolution, '2K')

  for (const [resolution, ratios] of Object.entries(pointsModel.capabilities.aspectRatiosByResolution)) {
    for (const ratio of ratios) {
      if (ratio === 'auto') continue
      const [width, height] = parsePixelSize(toOpenAiGptImage26Size(ratio, resolution))
      assert.equal(width % 16 + height % 16, 0)
      assert.ok(Math.max(width, height) <= 3840)
      assert.ok(width * height >= 655_360 && width * height <= 8_294_400)
      const [requestedWidth, requestedHeight] = ratio.split(':').map(Number) as [number, number]
      assert.ok(Math.abs(width / height - requestedWidth / requestedHeight) < 0.04)
    }
  }
  assert.throws(() => toOpenAiGptImage26Size('1:1', '1K', { maxEdge: 512 }), /不兼容/)
  const official = { ...ctx, code: 'openai-official', baseUrl: 'https://api.openai.com' }
  const request = {
    model: channel.model_id, prompt: 'product photo', negativePrompt: 'logos', aspectRatio: '1:1', resolution: '1K', n: 1,
    imageQuality: 'low' as const, imageComplexity: 'high' as const, imageUrls: [],
  }
  const expectedBody = { model: channel.model_id, prompt: 'product photo\n\nAvoid: logos', size: '1024x1024', n: 1, output_format: 'png', quality: 'low', complexity: 'high' }
  let officialCalls = 0
  globalThis.fetch = (async (url, init) => {
    if (String(url) === 'https://images.invalid/reference.png') {
      return new Response('reference', { headers: { 'content-type': 'image/png' } })
    }
    officialCalls++
    if (init?.body instanceof FormData) {
      assert.equal(String(url), 'https://api.openai.com/v1/images/edits')
      assert.deepEqual(Object.fromEntries(Array.from(init.body).filter(([key]) => key !== 'image[]')), { ...expectedBody, n: '1' })
      assert.equal(init.body.getAll('image[]').length, 2)
    } else {
      assert.equal(String(url), 'https://api.openai.com/v1/images/generations')
      assert.deepEqual(JSON.parse(String(init?.body)), expectedBody)
      if (officialCalls === 3) return Response.json({ error: { message: 'invalid request' } }, { status: 400 })
    }
    return Response.json({ data: [{ b64_json: 'aW1hZ2U=' }] })
  }) as typeof fetch
  const officialResult = { mode: 'sync', images: [{ base64: 'aW1hZ2U=', mimeType: 'image/png' }] }
  assert.deepEqual(await openaiImageAdapter.submitImageTask(request, official), officialResult)
  assert.deepEqual(await openaiImageAdapter.submitImageTask({ ...request, imageUrls: Array(2).fill('https://images.invalid/reference.png') }, official), officialResult)
  await assert.rejects(openaiImageAdapter.submitImageTask(request, official), /invalid request/)
  assert.equal(officialCalls, 3)
  // 管理员后续改价、禁用渠道后，重新启动的种子不得覆盖。
  db.prepare(`UPDATE ai_models SET status = 'disabled', cost_pricing = '{"1K":0.5}' WHERE id = ?`).run(channel.id)
  db.prepare(`UPDATE ai_logical_models SET sale_pricing = '{"1K":0.6}' WHERE id = ?`).run(logical.id)
  db.prepare(`UPDATE channel_model_prices SET credits = 99 WHERE logical_model_id = ? AND resolution = '1K'`).run(logical.id)
  db.prepare(`UPDATE system_config SET value = '["gpt-image-2","gpt-image-2.6"]' WHERE key = 'image_model_display_order'`).run()
  seedToapisGptImage26()
  seedCanonicalLogicalModelPricing()
  assert.equal((db.prepare(`SELECT status FROM ai_models WHERE id = ?`).get(channel.id) as any).status, 'disabled')
  assert.equal((db.prepare(`SELECT cost_pricing FROM ai_models WHERE id = ?`).get(channel.id) as any).cost_pricing, '{"1K":0.5}')
  assert.equal((db.prepare(`SELECT sale_pricing FROM ai_logical_models WHERE id = ?`).get(logical.id) as any).sale_pricing, '{"1K":0.6}')
  assert.equal((db.prepare(`SELECT credits FROM channel_model_prices WHERE logical_model_id = ? AND resolution = '1K'`).get(logical.id) as any).credits, 99)
  assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM ai_models WHERE logical_model_id = ?`).get(logical.id) as any).n, 1)
  assert.equal((db.prepare(`SELECT value FROM system_config WHERE key = 'image_model_display_order'`).get() as any).value, '["gpt-image-2","gpt-image-2.6"]')
  console.log('image2.6: seed, catalog, pricing, server/direct request contracts, polling and idempotence passed')
} finally {
  globalThis.fetch = originalFetch
  db.close()
  fs.rmSync(directory, { recursive: true, force: true })
}
