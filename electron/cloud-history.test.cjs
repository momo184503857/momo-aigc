'use strict'
const { test } = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const { createDesktopStorage } = require('./desktop-storage.cjs')
const { createCloudLibraryMigration } = require('./cloud-library.cjs')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64')
const host = 'bucket.oss-cn-hangzhou.aliyuncs.com'
const image = `https://${host}/results/1/result.png`
const original = { id: 101, user_id: 1, task_no: 'gen-cloud-101', model: 'gpt-image-2', status: 'completed', progress: 100,
  prompt: '完整提示词，'.repeat(150), user_prompt: '用户描述', system_prompt: '系统描述', prompt_segments: { lighting: '自然光' },
  negative_prompt: '模糊', remark: '云端备注', resolution: '2K', aspect_ratio: '3:4', n: 1,
  feature_id: 'change-clothes', template_image_ids: [], points_cost: 3, provider_task_id: 'old-provider-id', client_direct: 1,
  input_image_urls: [image], result_image_urls: [image], supplementaryImages: [{ name: '背景', url: image }],
  created_at: '2026-02-01 12:00:00', completed_at: '2026-02-01 12:01:00', updated_at: '2026-02-01 12:01:00' }
function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-cloud-history-'))
  const rows = options.rows || [structuredClone(original)], calls = [], waits = []
  const storage = createDesktopStorage({ root, apiOrigin: 'https://app.example' })
  const fetchImpl = async (input, init) => {
    const url = new URL(input); calls.push({ url: url.href, method: init.method })
    assert.equal(init.method, 'GET')
    if (options.intercept) { const result = await options.intercept(url, init); if (result) return result }
    const json = data => Response.json({ success: true, data })
    if (url.origin === 'https://app.example') {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-session')
      assert.equal(init.redirect, 'error')
      if (url.pathname === '/api/me') return json({ id: 1 })
      if (url.pathname === '/api/oss/mode') return json({ mode: 'oss', ossHost: host })
      if (url.pathname === '/api/generations') {
        assert.equal(url.searchParams.get('pageSize'), '50')
        const offset = (Number(url.searchParams.get('page')) - 1) * 50
        return json({ records: rows.slice(offset, offset + 50).map(item => ({ id: item.id, task_no: item.task_no, status: item.status,
          prompt: item.prompt.slice(0, 500), prompt_truncated: true })), total: rows.length, pageSize: 50 })
      }
      const match = /^\/api\/tasks\/(\d+)$/.exec(url.pathname)
      if (match) return json(rows.find(item => String(item.id) === match[1]))
      throw new Error('Unselected cloud library was requested: ' + url.pathname)
    }
    assert.equal(new Headers(init.headers).get('authorization'), null)
    return new Response(PNG, { headers: { 'content-type': 'image/png' } })
  }
  const migration = createCloudLibraryMigration({ storage, apiOrigin: 'https://app.example', fetchImpl,
    waitImpl: async (ms, signal) => { waits.push(ms); signal.throwIfAborted(); if (options.waitImpl) await options.waitImpl(ms, signal) } })
  t.after(() => { migration.stop(); assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep)); fs.rmSync(root, { recursive: true, force: true }) })
  return { root, rows, calls, waits, storage, migration, fetchImpl }
}
const call = (storage, method, path, data = {}, params = {}, owner = '1') => storage.api({ owner, method, path, data, params }).data
const start = migration => { migration.start({ owner: '1', token: 'fixture-session', prompts: false, templates: false, generations: true }); return migration.settled() }

test('history-only import keeps full parameters and original time, localizes every image and never resumes a paid task', async t => {
  const { storage, migration, calls, root } = fixture(t)
  const result = await start(migration)
  assert.equal(result.status, 'completed'); assert.deepEqual(result.generations, { added: 1, skipped: 0, failed: 0 })
  const record = call(storage, 'GET', '/tasks').records[0]
  assert.equal(record.prompt, original.prompt); assert.equal(record.prompt_truncated, false)
  assert.equal(record.task_no, original.task_no); assert.equal(record.created_at, original.created_at)
  assert.equal(record.system_prompt, original.system_prompt); assert.deepEqual(record.prompt_segments, original.prompt_segments)
  assert.equal(record.aspectRatio, '3:4'); assert.equal(record.remark, original.remark)
  assert.equal(record.client_direct, false); assert.equal(record.expires_at, null)
  assert.equal(call(storage, 'GET', `/generations/${record.id}/status`).clientDirect, false)
  assert.equal(call(storage, 'GET', '/generations/summary').active, 0)
  assert.equal(call(storage, 'GET', '/tasks', {}, {}, '2').total, 0)
  assert.equal(record.input_image_urls[0], record.result_image_urls[0]); assert.equal(record.supplementaryImages[0].url, record.result_image_urls[0])
  assert.deepEqual(fs.readFileSync(storage.localFile(record.result_image_urls[0])), PNG)
  assert.equal(fs.readdirSync(path.dirname(storage.localFile(record.result_image_urls[0]))).length, 1)
  assert.equal(calls.filter(c => c.url === image).length, 1)
  assert.equal(calls.some(c => /\/status|\/v1\//.test(c.url)), false)
  const again = createDesktopStorage({ root, apiOrigin: 'https://app.example' })
  assert.equal(call(again, 'GET', '/tasks').records[0].id, record.id)
})

test('repeated import skips saved history before fetching details or images and preserves local remarks', async t => {
  const { storage, migration, calls, root, fetchImpl } = fixture(t)
  await start(migration)
  const record = call(storage, 'GET', '/tasks').records[0]
  call(storage, 'PATCH', `/tasks/${record.id}/remark`, { remark: '本地备注' })
  calls.length = 0
  const again = createDesktopStorage({ root, apiOrigin: 'https://app.example' })
  const restarted = createCloudLibraryMigration({ storage: again, apiOrigin: 'https://app.example', fetchImpl })
  const result = await start(restarted)
  assert.deepEqual(result.generations, { added: 0, skipped: 1, failed: 0 })
  assert.equal(calls.some(c => c.url.includes('/api/tasks/') || c.url === image), false)
  assert.equal(call(again, 'GET', '/tasks').records[0].remark, '本地备注')
})

test('pagination honors the 50-row API limit and keeps chronological order despite new local IDs', async t => {
  const rows = Array.from({ length: 51 }, (_, i) => ({ ...structuredClone(original), id: i + 1, status: 'failed',
    created_at: new Date(Date.UTC(2026, 1, 1) - i * 60000).toISOString(), input_image_urls: [], result_image_urls: [], supplementaryImages: [] }))
  const { storage, migration, calls, waits } = fixture(t, { rows })
  const result = await start(migration)
  assert.equal(result.generations.added, 51)
  assert.equal(calls.filter(c => c.url.includes('/api/generations?')).length, 2)
  assert.ok(waits.some(ms => ms >= 1500), 'pagination should respect the 30/minute server limit')
  const saved = call(storage, 'GET', '/tasks', {}, { pageSize: 100 }).records
  assert.equal(saved[0].cloud_source_id, '1'); assert.equal(saved[50].cloud_source_id, '51')
})

test('active tasks are skipped without downloading or locally restarting them', async t => {
  const { storage, migration, calls } = fixture(t, { rows: [{ ...structuredClone(original), status: 'in_progress' }] })
  const result = await start(migration)
  assert.equal(result.status, 'completed'); assert.equal(result.activeRecords, 1); assert.equal(result.processed, 1)
  assert.equal(result.generations.skipped, 1); assert.equal(call(storage, 'GET', '/tasks').total, 0)
  assert.equal(calls.some(c => c.url.includes('/api/tasks/')), false)
})

test('expired images keep the history and available images, while transient failures remain retryable', async t => {
  let transient = true
  const rows = [{ ...structuredClone(original), input_image_urls: [`https://${host}/gone.png`] },
    { ...structuredClone(original), id: 102, result_image_urls: [`https://${host}/temporary.png`] }]
  const { storage, migration } = fixture(t, { rows, intercept: url => {
    if (url.pathname === '/gone.png') return new Response(null, { status: 404 })
    if (transient && url.pathname === '/temporary.png') return new Response(null, { status: 503 })
    return null
  } })
  const partial = await start(migration)
  assert.equal(partial.status, 'partial'); assert.equal(partial.missingImages, 1)
  assert.deepEqual(partial.generations, { added: 1, skipped: 0, failed: 1 })
  const record = call(storage, 'GET', '/tasks').records[0]
  assert.equal(record.expired_input_count, 1); assert.equal(record.result_image_urls.length, 1)
  transient = false
  const retried = await start(migration)
  assert.deepEqual(retried.generations, { added: 1, skipped: 1, failed: 0 })
})

test('inline legacy references and old account-owned OSS buckets are archived locally', async t => {
  const { storage, migration } = fixture(t, { rows: [{ ...structuredClone(original),
    input_image_urls: ['data:image/png;base64,' + PNG.toString('base64')],
    result_image_urls: ['https://oldbucket.oss-cn-hangzhou.aliyuncs.com/results/1/legacy.png'] }] })
  const result = await start(migration)
  assert.equal(result.generations.added, 1)
  const record = call(storage, 'GET', '/tasks').records[0]
  assert.equal(record.input_image_urls[0], record.result_image_urls[0])
})

test('429 retry waits can be cancelled; the default-off selection rejects empty selections', async t => {
  let entered, rateLimited = true
  const waiting = new Promise(resolve => { entered = resolve })
  const { migration } = fixture(t, { intercept: url => rateLimited && url.pathname === '/api/generations'
    ? new Response(null, { status: 429, headers: { 'retry-after': '2' } }) : null,
    waitImpl: async (_ms, signal) => { entered(); return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })) } })
  assert.throws(() => migration.start({ owner: '1', token: 'fixture-session', prompts: false, templates: false }), /至少/)
  const finished = start(migration); await waiting; migration.cancel('1')
  assert.equal((await finished).status, 'cancelled')
  rateLimited = false
  assert.equal((await start(migration)).generations.added, 1)
})
