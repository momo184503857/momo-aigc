import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-model-order-'))
const databasePath = path.join(directory, 'test.db')
process.env.MOMO_DB_PATH = databasePath
const { db } = await import('../server/src/db/index.js')
const { saveImageModelOrder, sortImageModels } = await import('../server/src/utils/imageModelOrder.js')
try {
  db.exec(`CREATE TABLE system_config (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE ai_logical_models (code TEXT PRIMARY KEY, kind TEXT, deleted_at TEXT);
    INSERT INTO ai_logical_models VALUES ('first','image',NULL),('second','image',NULL),('disabled','image',NULL),('text','text',NULL),('deleted','image','2026-10-07');`)
  const rows = [{ code: 'first' }, { code: 'second' }, { code: 'disabled' }]
  assert.deepEqual(sortImageModels(rows), rows)
  assert.equal(saveImageModelOrder(['second', 'disabled', 'first']), null)
  assert.deepEqual(sortImageModels(rows).map(row => row.code), ['second', 'disabled', 'first'])
  // A user catalog can omit unavailable models without changing the saved relative order.
  assert.deepEqual(sortImageModels(rows.slice(0, 2)).map(row => row.code), ['second', 'first'])
  for (const invalid of [null, ['first'], ['first', 'first', 'second'], ['first', 'second', 'text'], ['first', 'second', 'deleted']]) {
    assert.ok(saveImageModelOrder(invalid))
    assert.deepEqual(sortImageModels(rows).map(row => row.code), ['second', 'disabled', 'first'])
  }
  db.exec("INSERT INTO ai_logical_models VALUES ('new','image',NULL)")
  assert.ok(saveImageModelOrder(['second', 'disabled', 'first']))
  assert.deepEqual(sortImageModels([...rows, { code: 'new' }]).map(row => row.code), ['second', 'disabled', 'first', 'new'])
  db.prepare('UPDATE system_config SET value = ?').run('bad-json')
  assert.deepEqual(sortImageModels(rows), rows)
  console.log('Model order checks passed: persistence, available subset, duplicates, stale lists, new models, malformed setting')
} finally {
  db.close()
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(databasePath + suffix)) fs.unlinkSync(databasePath + suffix)
  fs.rmdirSync(directory)
}
