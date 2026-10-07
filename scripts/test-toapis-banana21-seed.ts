import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-banana21-seed-'))
const databasePath = path.join(directory, 'test.db')
process.env.MOMO_DB_PATH = databasePath
const { db } = await import('../server/src/db/index.js')
const { seedToapisBanana21 } = await import('../server/src/db/seedApiProviders.js')
try {
  db.exec(`
    CREATE TABLE system_config (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE api_providers (id INTEGER PRIMARY KEY, code TEXT, owner_user_id INTEGER);
    CREATE TABLE ai_logical_models (id INTEGER PRIMARY KEY, code TEXT, deleted_at TEXT);
    CREATE TABLE ai_models (
      id INTEGER PRIMARY KEY, provider_id INTEGER, model_id TEXT, display_name TEXT,
      supports_vision INTEGER, supports_image_gen INTEGER, supports_chat INTEGER,
      logical_model_id INTEGER, param_overrides TEXT, pricing TEXT, cost_pricing TEXT,
      route_priority INTEGER, route_enabled INTEGER, status TEXT, remark TEXT,
      created_at TEXT, updated_at TEXT, UNIQUE(provider_id, model_id)
    );
  `)
  seedToapisBanana21()
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM system_config').get().total, 0)
  db.exec(`
    INSERT INTO api_providers VALUES (1, 'toapis', NULL);
    INSERT INTO ai_logical_models VALUES (10, 'gemini-nano-banana-2.1', NULL), (11, 'gemini-nano-banana-2.1-vip', NULL);
    INSERT INTO ai_models (provider_id, model_id, display_name, logical_model_id, status, route_priority, route_enabled, cost_pricing)
      VALUES (1, 'gemini-nano-banana-2.1', '自定义名称', 10, 'disabled', 9, 0, '{"1K":0.42}');
  `)
  const existing = db.prepare('SELECT * FROM ai_models').get()
  seedToapisBanana21()
  assert.deepEqual(db.prepare('SELECT * FROM ai_models WHERE model_id = ?').get('gemini-nano-banana-2.1'), existing)
  const vip = db.prepare('SELECT * FROM ai_models WHERE model_id = ?').get('gemini-nano-banana-2.1-vip') as Record<string, unknown>
  assert.equal(vip.logical_model_id, 11)
  assert.equal(vip.status, 'active')
  assert.equal(vip.supports_vision, 1)
  assert.equal(vip.supports_image_gen, 1)
  assert.equal(vip.supports_chat, 0)
  assert.equal(vip.cost_pricing, null)
  assert.equal(vip.route_priority, 1)
  assert.equal(vip.route_enabled, 1)
  seedToapisBanana21()
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM ai_models').get().total, 2)
  db.exec(`DELETE FROM ai_models; DELETE FROM system_config;`)
  seedToapisBanana21()
  const seeded = db.prepare('SELECT model_id, logical_model_id, status FROM ai_models ORDER BY logical_model_id').all()
  assert.deepEqual(seeded, [
    { model_id: 'gemini-nano-banana-2.1', logical_model_id: 10, status: 'active' },
    { model_id: 'gemini-nano-banana-2.1-vip', logical_model_id: 11, status: 'active' },
  ])
  console.log('ToAPIs banana 2.1 seed checks passed: prerequisites, preserved configuration, mappings, defaults, idempotence')
} finally {
  db.close()
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(databasePath + suffix)) fs.unlinkSync(databasePath + suffix)
  fs.rmdirSync(directory)
}
