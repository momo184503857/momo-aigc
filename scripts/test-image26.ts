/** 独立临时库 + 模拟 HTTP 响应；验证 image2.6 接口契约，不产生付费调用。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-image26-'))
process.env.MOMO_DB_PATH = path.join(directory, 'test.db')
const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { seedToapisGptImage26 } = await import('../server/src/db/seedApiProviders.js')
const { seedCanonicalLogicalModelPricing } = await import('../server/src/db/logicalModels.js')
const { buildImageModels, buildPointsImageModels } = await import('../server/src/utils/imageCatalog.js')
const { toapisImageAdapter } = await import('../server/src/providers/toapisImage.js')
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
  assert.equal(pointsModel.capabilities.aspectRatiosByResolution['4K'].length, 10)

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
