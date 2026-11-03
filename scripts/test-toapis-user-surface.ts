import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { allowsApiKeyBody } from '../src/services/generationCallModeState.ts'
import {
  creditsToRmb,
  formatRmbFromCredits,
  isUserFacingToapisRoute,
  listKeyedToapisChannels,
  pickToapisRoute,
  toapisModelPriceDescription,
  toapisPriceLabels,
} from '../src/services/userFacingChannels.ts'

assert.equal(allowsApiKeyBody('/me/relay-keys/3', 'put'), true)
assert.equal(allowsApiKeyBody('/api/me/relay-keys/12/test', 'POST'), true)
assert.equal(allowsApiKeyBody('/generations', 'post'), false)
assert.equal(allowsApiKeyBody('/me/relay-keys/3', 'get'), false)
assert.equal(allowsApiKeyBody('/me/relay-keys/nope', 'put'), false)
assert.equal(creditsToRmb(1000), 35)
assert.equal(creditsToRmb(6), 0.21)
assert.equal(formatRmbFromCredits(1000), '¥35.00')
assert.equal(formatRmbFromCredits(3), '¥0.11')
assert.equal(formatRmbFromCredits(4), '¥0.14')
assert.equal(formatRmbFromCredits(4.5), '¥0.16')
assert.equal(formatRmbFromCredits(5), '¥0.18')
assert.equal(formatRmbFromCredits(6), '¥0.21')
assert.equal(formatRmbFromCredits(7.5), '¥0.26')
assert.equal(formatRmbFromCredits(8), '¥0.28')
assert.equal(formatRmbFromCredits(10), '¥0.35')
assert.equal(formatRmbFromCredits(12), '¥0.42')
assert.equal(formatRmbFromCredits(Number.NaN), '—')
const samplePrices = toapisPriceLabels(['1K', '2K', '4K'], { '1K': 3, '2K': 4, '4K': 5 })
assert.equal(toapisModelPriceDescription(['1K', '2K', '4K'], samplePrices), '1K ¥0.11 / 2K ¥0.14 / 4K ¥0.18')
assert.deepEqual(toapisPriceLabels(['1K', '2K'], null), {})
assert.deepEqual(toapisPriceLabels(['1K', '2K'], { '1K': 3 }), { '1K': '¥0.11' })
assert.deepEqual(toapisPriceLabels(['1K', '2K'], {}), {})
for (const label of [formatRmbFromCredits(3), ...Object.values(samplePrices), toapisModelPriceDescription(['1K', '2K', '4K'], samplePrices)]) {
  assert.equal(label.includes('积分'), false)
}
const priceSurfaces = [
  'src/composables/useGenerationModelOptions.ts',
  'src/components/design-system/composites/DsParameterPanel.vue',
  'src/modules/design-canvas/components/EditBar.vue',
  'src/modules/design-canvas/components/ModelParamsBar.vue',
  'src/modules/design-canvas/components/PromptComposer.vue',
  'src/components/GenerationForm.vue',
]
for (const file of priceSurfaces) {
  const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  assert.equal(source.includes('积分'), false, `${file} 的用户侧价格不得出现积分`)
  assert.equal(source.includes('formatCreditsRmb'), false, `${file} 不得再用积分加人民币双显`)
}
const channels = fs.readFileSync(new URL('../src/services/userFacingChannels.ts', import.meta.url), 'utf8')
assert.equal(channels.includes('formatCreditsRmb'), false)
assert.match(channels, /prices\[resolution\] = formatRmbFromCredits\(credits\)/)
assert.equal(isUserFacingToapisRoute({ adapter: 'toapis', keyRef: 'platform:1' }), true)
assert.equal(isUserFacingToapisRoute({ adapter: 'toapis', keyRef: 'mine:2' }), false)
assert.equal(isUserFacingToapisRoute({ adapter: 'openai_image', keyRef: 'platform:3' }), false)

const routes = [
  { keyRef: 'platform:1', providerName: 'ToAPIs', baseUrl: 'https://toapis.cn', adapter: 'toapis', channelRef: 'platform-model:10' },
  { keyRef: 'platform:1', providerName: 'ToAPIs', baseUrl: 'https://toapis.cn', adapter: 'toapis', channelRef: 'platform-model:11' },
  { keyRef: 'platform:2', providerName: '其他', baseUrl: 'https://example.com', adapter: 'openai_image', channelRef: 'platform-model:12' },
  { keyRef: 'mine:9', providerName: '自建', baseUrl: 'https://toapis.cn', adapter: 'toapis', channelRef: 'mine-model:9' },
]
const keys = new Set(['platform:1', 'platform:2', 'mine:9'])
assert.deepEqual(listKeyedToapisChannels(routes, (key) => keys.has(key)), [
  { keyRef: 'platform:1', label: 'ToAPIs', baseUrl: 'https://toapis.cn' },
])
assert.equal(pickToapisRoute(routes, (key) => keys.has(key), 'platform:1').channelRef, 'platform-model:10')
assert.throws(() => pickToapisRoute(routes, (key) => keys.has(key), 'platform:2'), /ToAPIs Key/)
assert.throws(() => pickToapisRoute(routes, () => false), /个人设置/)
assert.throws(() => pickToapisRoute(routes, () => false, null, 'server'), /服务器 Key/)

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-credit-prices-'))
const databasePath = path.join(directory, 'test.db')
process.env.MOMO_DB_PATH = databasePath
const { db } = await import('../server/src/db/index.js')
const { VERIFIED_TOAPIS_CREDIT_PRICES, initChannelPrices, seedVerifiedToapisCreditPrices } = await import('../server/src/db/channelPrices.js')
try {
  assert.deepEqual(VERIFIED_TOAPIS_CREDIT_PRICES, {
    'gpt-image-2': { '1K': 3, '2K': 4, '4K': 5 },
    'gpt-image-2.5': { '1K': 4.5, '2K': 6, '4K': 7.5 },
    'gemini-3-pro-image-preview': { '1K': 8, '2K': 10, '4K': 12 },
    'gemini-3.1-flash-image-preview': { '1K': 5, '2K': 6, '4K': 8 },
    'gemini-nano-banana-2.1': { '1K': 3, '2K': 4, '4K': 6 },
    'gemini-nano-banana-2.1-vip': { '1K': 4, '2K': 6, '4K': 10 },
  })
  const params = JSON.stringify({ resolutions: ['1K', '2K', '4K'], aspectRatios: ['1:1'] })
  db.exec(`
    CREATE TABLE system_config (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE api_providers (
      id INTEGER PRIMARY KEY, code TEXT, owner_user_id INTEGER,
      name TEXT, display_name TEXT, base_url TEXT, adapter TEXT, status TEXT
    );
    CREATE TABLE ai_logical_models (
      id INTEGER PRIMARY KEY, code TEXT, name TEXT, kind TEXT, status TEXT,
      deleted_at TEXT, default_params TEXT
    );
    CREATE TABLE ai_models (
      id INTEGER PRIMARY KEY, provider_id INTEGER, model_id TEXT, display_name TEXT,
      logical_model_id INTEGER, status TEXT, supports_image_gen INTEGER, param_overrides TEXT
    );
  `)
  initChannelPrices(db)
  seedVerifiedToapisCreditPrices(db)
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM system_config WHERE key = 'seed_toapis_credit_prices_v2'`).get() as { total: number }).total, 0)
  db.exec(`INSERT INTO api_providers (id, code, owner_user_id, name, display_name, base_url, adapter, status)
    VALUES (1, 'toapis', NULL, 'ToAPIs', 'ToAPIs', 'https://toapis.cn', 'toapis', 'active')`)
  db.prepare(`INSERT INTO ai_logical_models (id, code, name, kind, status, deleted_at, default_params) VALUES (1, 'gpt-image-2', 'image2', 'image', 'active', NULL, ?)`).run(params)
  seedVerifiedToapisCreditPrices(db)
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM channel_model_prices`).get() as { total: number }).total, 0)
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM system_config WHERE key = 'seed_toapis_credit_prices_v2'`).get() as { total: number }).total, 0)
  const models: Array<[number, string, string]> = [
    [2, 'gpt-image-2.5', 'image2.5'],
    [3, 'gemini-3-pro-image-preview', 'banana pro'],
    [4, 'gemini-3.1-flash-image-preview', 'banana 2'],
    [5, 'gemini-nano-banana-2.1', 'banana 2.1'],
    [6, 'gemini-nano-banana-2.1-vip', 'banana 2.1 vip'],
  ]
  const insertLogical = db.prepare(`INSERT INTO ai_logical_models (id, code, name, kind, status, deleted_at, default_params) VALUES (?, ?, ?, 'image', 'active', NULL, ?)`)
  for (const [id, code, name] of models) insertLogical.run(id, code, name, params)
  db.prepare(`INSERT INTO ai_logical_models (id, code, name, kind, status, deleted_at, default_params) VALUES (7, 'gpt_web', 'gpt_web', 'image', 'active', NULL, ?)`).run(JSON.stringify({ resolutions: ['1K'], aspectRatios: ['1:1'] }))
  db.prepare(`INSERT INTO ai_logical_models (id, code, name, kind, status, deleted_at, default_params) VALUES (8, 'only-other', '其他', 'image', 'active', NULL, ?)`).run(params)
  db.exec(`
    INSERT INTO api_providers (id, code, owner_user_id, name, display_name, base_url, adapter, status)
      VALUES (2, 'apiyi', NULL, 'API易', 'API易', 'https://example.com', 'openai_image', 'active');
    INSERT INTO channel_model_prices (provider_id, logical_model_id, resolution, credits) VALUES
      (1, 4, '1K', 6), (1, 4, '2K', 8), (1, 4, '4K', 12),
      (1, 7, '1K', 99),
      (2, 1, '1K', 123), (2, 8, '1K', 50);
  `)
  db.prepare(`UPDATE ai_logical_models SET default_params = ? WHERE id = 6`).run(JSON.stringify({ resolutions: ['1K'], aspectRatios: ['1:1'] }))
  seedVerifiedToapisCreditPrices(db)
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM channel_model_prices WHERE provider_id = 1 AND logical_model_id = 4`).get() as { total: number }).total, 3)
  assert.equal((db.prepare(`SELECT credits FROM channel_model_prices WHERE provider_id = 1 AND logical_model_id = 4 AND resolution = '1K'`).get() as { credits: number }).credits, 6)
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM system_config WHERE value = 'done' AND key = 'seed_toapis_credit_prices_v2'`).get() as { total: number }).total, 0)
  db.prepare(`UPDATE ai_logical_models SET default_params = ? WHERE id = 6`).run(params)
  seedVerifiedToapisCreditPrices(db)
  const seeded = db.prepare(`
    SELECT l.code AS code, p.resolution AS resolution, p.credits AS credits
    FROM channel_model_prices p
    JOIN ai_logical_models l ON l.id = p.logical_model_id
    WHERE p.provider_id = 1 AND l.code != 'gpt_web'
    ORDER BY l.id, p.resolution
  `).all()
  assert.deepEqual(seeded, [
    { code: 'gpt-image-2', resolution: '1K', credits: 3 },
    { code: 'gpt-image-2', resolution: '2K', credits: 4 },
    { code: 'gpt-image-2', resolution: '4K', credits: 5 },
    { code: 'gpt-image-2.5', resolution: '1K', credits: 4.5 },
    { code: 'gpt-image-2.5', resolution: '2K', credits: 6 },
    { code: 'gpt-image-2.5', resolution: '4K', credits: 7.5 },
    { code: 'gemini-3-pro-image-preview', resolution: '1K', credits: 8 },
    { code: 'gemini-3-pro-image-preview', resolution: '2K', credits: 10 },
    { code: 'gemini-3-pro-image-preview', resolution: '4K', credits: 12 },
    { code: 'gemini-3.1-flash-image-preview', resolution: '1K', credits: 5 },
    { code: 'gemini-3.1-flash-image-preview', resolution: '2K', credits: 6 },
    { code: 'gemini-3.1-flash-image-preview', resolution: '4K', credits: 8 },
    { code: 'gemini-nano-banana-2.1', resolution: '1K', credits: 3 },
    { code: 'gemini-nano-banana-2.1', resolution: '2K', credits: 4 },
    { code: 'gemini-nano-banana-2.1', resolution: '4K', credits: 6 },
    { code: 'gemini-nano-banana-2.1-vip', resolution: '1K', credits: 4 },
    { code: 'gemini-nano-banana-2.1-vip', resolution: '2K', credits: 6 },
    { code: 'gemini-nano-banana-2.1-vip', resolution: '4K', credits: 10 },
  ])
  assert.equal((db.prepare(`SELECT credits FROM channel_model_prices WHERE provider_id = 1 AND logical_model_id = 7 AND resolution = '1K'`).get() as { credits: number }).credits, 99)
  assert.equal((db.prepare(`SELECT credits FROM channel_model_prices WHERE provider_id = 2 AND logical_model_id = 1 AND resolution = '1K'`).get() as { credits: number }).credits, 123)
  db.prepare(`UPDATE channel_model_prices SET credits = 1.5 WHERE provider_id = 1 AND logical_model_id = 4 AND resolution = '1K'`).run()
  seedVerifiedToapisCreditPrices(db)
  assert.equal((db.prepare(`SELECT credits FROM channel_model_prices WHERE provider_id = 1 AND logical_model_id = 4 AND resolution = '1K'`).get() as { credits: number }).credits, 1.5)

  const insertChannel = db.prepare(`INSERT INTO ai_models (id, provider_id, model_id, display_name, logical_model_id, status, supports_image_gen) VALUES (?, ?, ?, ?, ?, 'active', 1)`)
  for (const id of [1, 2, 3, 4, 5, 6, 7]) insertChannel.run(id, 1, `upstream-${id}`, `model-${id}`, id)
  insertChannel.run(9, 2, 'other-image2', 'other', 1)
  insertChannel.run(10, 2, 'other-only', 'other-only', 8)
  const { buildImageModels } = await import('../server/src/utils/imageCatalog.js')
  const catalog = buildImageModels()
  const byCode = Object.fromEntries(catalog.map((model) => [model.logicalCode, model.pricing]))
  assert.deepEqual(byCode['gpt-image-2'], { '1K': 3, '2K': 4, '4K': 5 })
  assert.deepEqual(byCode['gpt-image-2.5'], { '1K': 4.5, '2K': 6, '4K': 7.5 })
  assert.deepEqual(byCode['gemini-3-pro-image-preview'], { '1K': 8, '2K': 10, '4K': 12 })
  assert.deepEqual(byCode['gemini-3.1-flash-image-preview'], { '1K': 1.5, '2K': 6, '4K': 8 })
  assert.deepEqual(byCode['gemini-nano-banana-2.1'], { '1K': 3, '2K': 4, '4K': 6 })
  assert.deepEqual(byCode['gemini-nano-banana-2.1-vip'], { '1K': 4, '2K': 6, '4K': 10 })
  assert.deepEqual(byCode.gpt_web, { '1K': 99 })
  assert.equal(byCode['only-other'], null)
  assert.equal(catalog.find((model) => model.logicalCode === 'only-other')?.routes.length, 0)
  assert.equal(catalog.find((model) => model.logicalCode === 'gpt-image-2')?.routes.length, 1)
  console.log('ToAPIs user surface checks passed: credits, channel gate, verified price seed, catalog prices')
} finally {
  db.close()
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(databasePath + suffix)) fs.unlinkSync(databasePath + suffix)
  fs.rmdirSync(directory)
}
