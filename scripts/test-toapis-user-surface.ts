import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { allowsApiKeyBody } from '../src/services/generationCallModeState.ts'
import {
  creditsToRmb,
  formatCreditsRmb,
  formatRmbFromCredits,
  isUserFacingToapisRoute,
  listKeyedToapisChannels,
  pickToapisRoute,
} from '../src/services/userFacingChannels.ts'

assert.equal(allowsApiKeyBody('/me/relay-keys/3', 'put'), true)
assert.equal(allowsApiKeyBody('/api/me/relay-keys/12/test', 'POST'), true)
assert.equal(allowsApiKeyBody('/generations', 'post'), false)
assert.equal(allowsApiKeyBody('/me/relay-keys/3', 'get'), false)
assert.equal(allowsApiKeyBody('/me/relay-keys/nope', 'put'), false)
assert.equal(creditsToRmb(1000), 35)
assert.equal(creditsToRmb(6), 0.21)
assert.equal(formatCreditsRmb(8), '8 积分 · ¥0.28')
assert.equal(formatRmbFromCredits(1000), '¥35.00')
assert.equal(formatRmbFromCredits(8), '¥0.28')
assert.equal(formatRmbFromCredits(6), '¥0.21')
assert.equal(formatRmbFromCredits(Number.NaN), '—')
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
  assert.deepEqual(Object.keys(VERIFIED_TOAPIS_CREDIT_PRICES), ['gemini-3.1-flash-image-preview'])
  assert.deepEqual(VERIFIED_TOAPIS_CREDIT_PRICES['gemini-3.1-flash-image-preview'], { '1K': 6, '2K': 8, '4K': 12 })
  db.exec(`
    CREATE TABLE system_config (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE api_providers (id INTEGER PRIMARY KEY, code TEXT, owner_user_id INTEGER);
    CREATE TABLE ai_logical_models (id INTEGER PRIMARY KEY, code TEXT, deleted_at TEXT, default_params TEXT);
  `)
  initChannelPrices(db)
  seedVerifiedToapisCreditPrices(db)
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM system_config`).get() as { total: number }).total, 0)
  db.exec(`
    INSERT INTO api_providers VALUES (1, 'toapis', NULL);
    INSERT INTO ai_logical_models VALUES (7, 'gpt-image-2', NULL, '{"resolutions":["1K","2K","4K"]}');
  `)
  seedVerifiedToapisCreditPrices(db)
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM channel_model_prices`).get() as { total: number }).total, 0)
  db.exec(`INSERT INTO ai_logical_models VALUES (8, 'gemini-3.1-flash-image-preview', NULL, '{"resolutions":["1K","2K","4K"]}')`)
  seedVerifiedToapisCreditPrices(db)
  const seeded = db.prepare(`SELECT resolution, credits FROM channel_model_prices WHERE logical_model_id = 8 ORDER BY resolution`).all()
  assert.deepEqual(seeded, [
    { resolution: '1K', credits: 6 },
    { resolution: '2K', credits: 8 },
    { resolution: '4K', credits: 12 },
  ])
  assert.equal((db.prepare(`SELECT COUNT(*) AS total FROM channel_model_prices WHERE logical_model_id = 7`).get() as { total: number }).total, 0)
  db.prepare(`UPDATE channel_model_prices SET credits = 9 WHERE logical_model_id = 8 AND resolution = '1K'`).run()
  seedVerifiedToapisCreditPrices(db)
  assert.equal((db.prepare(`SELECT credits AS credits FROM channel_model_prices WHERE logical_model_id = 8 AND resolution = '1K'`).get() as { credits: number }).credits, 9)
  console.log('ToAPIs user surface checks passed: credits, channel gate, verified price seed')
} finally {
  db.close()
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(databasePath + suffix)) fs.unlinkSync(databasePath + suffix)
  fs.rmdirSync(directory)
}
