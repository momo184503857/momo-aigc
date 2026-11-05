'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const { createDesktopStorage } = require('./desktop-storage.cjs')
const { createCloudLibraryMigration } = require('./cloud-library.cjs')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64')
const host = 'bucket.oss-cn-hangzhou.aliyuncs.com'
const prompt = { id: 'cloud-prompt', name: '光线', content: '柔和自然光', tags: ['摄影'], segments: { lighting: '自然光' },
  is_starred: true, sort_order: 4, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-02-01T00:00:00.000Z' }
const template = { id: 1, name: '白衬衫', public_url: `https://${host}/templates/1/one.png`, oss_bucket: 'bucket',
  oss_object_key: 'templates/1/one.png', tags: [{ id: 9, name: '服装' }], original_filename: 'shirt.png',
  width: 1, height: 1, is_starred: 1, sort_order: 3, created_at: prompt.created_at, updated_at: prompt.updated_at }
const generation = { id: 101, user_id: 1, task_no: 'gen-cloud-101', model: 'gpt-image-2', status: 'completed', progress: 100,
  prompt: '完整提示词，'.repeat(150), user_prompt: '用户描述', system_prompt: '系统描述', prompt_segments: { lighting: '自然光' },
  negative_prompt: '模糊', remark: '云端备注', resolution: '2K', aspect_ratio: '3:4', n: 1,
  feature_id: 'change-clothes', template_image_ids: [1], points_cost: 3,
  input_image_urls: [template.public_url], result_image_urls: [`https://${host}/results/1/result.png`],
  supplementaryImages: [{ name: '背景', url: `https://${host}/materials/1/background.png` }],
  created_at: '2026-02-01 12:00:00', completed_at: '2026-02-01 12:01:00', updated_at: '2026-02-01 12:01:00' }
function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-cloud-library-'))
  const calls = [], prompts = options.prompts || [structuredClone(prompt)]
  const templates = options.templates || [structuredClone(template), { ...structuredClone(template), id: 2, name: '同图另一模板', sort_order: 1 }]
  const generations = options.generations || [structuredClone(generation)], waits = []
  const storage = createDesktopStorage({ root, apiOrigin: 'https://app.example' })
  const fetchImpl = async (input, init) => {
    const url = new URL(input), call = { url, method: init.method, authorization: new Headers(init.headers).get('authorization') }
    calls.push(call)
    if (options.intercept) {
      const response = await options.intercept(url, init)
      if (response) return response
    }
    const json = data => Response.json({ success: true, data })
    if (url.origin === 'https://app.example') {
      assert.equal(call.authorization, 'Bearer fixture-session')
      assert.equal(init.redirect, 'error')
      if (url.pathname === '/api/me') return json({ id: 1 })
      if (url.pathname === '/api/prompts') return json(prompts)
      if (url.pathname === '/api/oss/mode') return json({ mode: 'oss', ossHost: host })
      if (url.pathname === '/api/templates') {
        const page = Number(url.searchParams.get('page'))
        assert.equal(Number(url.searchParams.get('pageSize')), 100)
        return json({ records: templates.slice((page - 1) * 100, page * 100), total: templates.length, page })
      }
      if (url.pathname === '/api/generations') {
        const page = Number(url.searchParams.get('page'))
        assert.equal(Number(url.searchParams.get('pageSize')), 50)
        const records = generations.slice((page - 1) * 50, page * 50).map(item => ({ ...item, prompt: item.prompt.slice(0, 500), prompt_truncated: true,
          supplementaryImages: undefined, system_prompt: undefined, prompt_segments: undefined }))
        return json({ records, total: generations.length, page, pageSize: 50 })
      }
      const task = /^\/api\/tasks\/(\d+)$/.exec(url.pathname)
      if (task) return json(generations.find(item => item.id === Number(task[1])))
    }
    assert.equal(call.authorization, null, 'cloud image must never receive the session or channel Key')
    assert.equal(init.redirect, 'manual')
    return new Response(PNG, { headers: { 'content-type': 'image/png' } })
  }
  const migration = createCloudLibraryMigration({ storage, apiOrigin: 'https://app.example', fetchImpl, onSettled: options.onSettled,
    waitImpl: async (ms, signal) => { waits.push(ms); signal.throwIfAborted(); if (options.waitImpl) await options.waitImpl(ms, signal) } })
  t.after(() => {
    migration.stop()
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep))
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { root, calls, prompts, templates, generations, waits, storage, migration, fetchImpl }
}
function call(storage, method, path, data = {}, params = {}, owner = '1') { return storage.api({ owner, method, path, data, params }).data }
function start(migration, selected = {}) { migration.start({ owner: '1', token: 'fixture-session', ...selected }); return migration.settled() }

test('native completion publishes committed history once, including partial imports, without a settings-page poller', async t => {
  const events = []
  let storage
  const f = fixture(t, { generations: [structuredClone(generation), { ...structuredClone(generation), id: 102 }],
    intercept: url => url.pathname === '/api/tasks/102' ? new Response(null, { status: 503 }) : null,
    onSettled: result => events.push({ ...result, committed: call(storage, 'GET', '/tasks').total }) })
  storage = f.storage
  await start(f.migration, { prompts: false, templates: false, generations: true })
  assert.equal(events.length, 1); assert.equal(events[0].owner, '1'); assert.equal(events[0].committed, 1)
  assert.equal(events[0].state.status, 'partial'); assert.equal(events[0].state.generations.added, 1)
  assert.equal(events[0].state.generations.failed, 1)
  events[0].state.generations.added = 999
  assert.equal(f.migration.snapshot('1').generations.added, 1)
})

test('imports cloud prompts and original template bytes with tags, favorites and ordering; never writes to cloud', async t => {
  const { storage, migration, calls } = fixture(t)
  const result = await start(migration)
  assert.equal(result.status, 'completed'); assert.equal(result.total, 3)
  assert.deepEqual(result.prompts, { added: 1, skipped: 0, failed: 0 })
  assert.deepEqual(result.templates, { added: 2, skipped: 0, failed: 0 })
  const p = call(storage, 'GET', '/prompts')[0]
  assert.equal(p.content, prompt.content); assert.deepEqual(p.segments, prompt.segments); assert.deepEqual(p.tags, prompt.tags)
  assert.equal(p.is_starred, true); assert.equal(p.created_at, prompt.created_at); assert.equal(p.sort_order, 4)
  const items = call(storage, 'GET', '/templates', {}, { starred: true }).records
  assert.equal(items[0].name, '同图另一模板')
  assert.equal(items[0].public_url, items[1].public_url)
  assert.equal(items[0].oss_bucket, 'desktop-local')
  assert.deepEqual(fs.readFileSync(storage.localFile(items[0].public_url)), PNG)
  const tag = call(storage, 'GET', '/templates/tags')[0]
  assert.equal(tag.name, '服装'); assert.equal(tag.usage_count, 2); assert.notEqual(tag.id, 9)
  assert.equal(items[0].tags[0].id, tag.id)
  assert.equal(calls.filter(c => c.url.hostname === host).length, 1, 'same URL is downloaded only once per import')
  assert.ok(calls.every(c => c.method === 'GET'))
  assert.equal(calls.some(c => c.url.pathname === '/api/generations' || c.url.pathname.startsWith('/api/tasks/')), false, 'generation history is opt-in')
  await assert.rejects(storage.request({ url: template.public_url }), /不会访问 OSS/)
})

test('repeat/restart skips imported source IDs, preserves local edits, and stays isolated between accounts', async t => {
  const { root, storage, migration, fetchImpl, calls, prompts } = fixture(t)
  await start(migration)
  const p = call(storage, 'GET', '/prompts')[0]
  call(storage, 'PATCH', `/prompts/${p.id}`, { content: '本机修改' })
  prompts[0].content = '云端再次修改'
  const again = createDesktopStorage({ root, apiOrigin: 'https://app.example' })
  const restarted = createCloudLibraryMigration({ storage: again, apiOrigin: 'https://app.example', fetchImpl })
  calls.length = 0
  const result = await start(restarted)
  assert.deepEqual(result.prompts, { added: 0, skipped: 1, failed: 0 })
  assert.deepEqual(result.templates, { added: 0, skipped: 2, failed: 0 })
  assert.equal(calls.filter(c => c.url.hostname === host).length, 0)
  assert.equal(call(again, 'GET', '/prompts')[0].content, '本机修改')
  assert.equal(call(again, 'GET', '/prompts', {}, {}, '2').length, 0)
  assert.equal(restarted.snapshot('2').status, 'idle')
})

test('opting in to all three libraries remaps cloud template IDs in archived generation records', async t => {
  const { storage, migration } = fixture(t)
  const result = await start(migration, { generations: true })
  assert.equal(result.total, 4); assert.equal(result.generations.added, 1)
  const localTemplate = call(storage, 'GET', '/templates').records.find(item => item.cloud_source_id === '1')
  const history = call(storage, 'GET', '/tasks').records[0]
  assert.deepEqual(history.template_image_ids, [localTemplate.id])
  assert.equal(history.prompt, generation.prompt)
  assert.equal(history.input_image_urls[0], localTemplate.public_url)
})

test('template pagination imports beyond the first 100; duplicate image content occupies one file', async t => {
  const items = Array.from({ length: 101 }, (_, index) => ({ ...structuredClone(template), id: index + 1, name: `图 ${index}` }))
  const { storage, migration, calls } = fixture(t, { templates: items })
  const result = await start(migration, { prompts: false })
  assert.equal(result.templates.added, 101)
  assert.equal(calls.filter(c => c.url.pathname === '/api/templates').length, 2)
  assert.equal(calls.some(c => c.url.pathname === '/api/prompts'), false)
  const records = call(storage, 'GET', '/templates', {}, { pageSize: 100 }).records
  assert.equal(records.length, 100)
  assert.equal(call(storage, 'GET', '/templates', {}, { page: 2, pageSize: 100 }).records.length, 1)
  assert.equal(fs.readdirSync(path.dirname(storage.localFile(records[0].public_url))).length, 1)
})

test('expired login or mismatched account cannot import any private cloud data', async t => {
  for (const response of [Response.json({ success: true, data: { id: 2 } }), new Response('expired', { status: 401 })]) {
    const { storage, migration, calls } = fixture(t, { intercept: url => url.pathname === '/api/me' ? response : null })
    const result = await start(migration)
    assert.equal(result.status, 'failed')
    assert.match(result.error, /账号|登录/)
    assert.equal(calls.length, 1)
    assert.equal(call(storage, 'GET', '/prompts').length, 0)
    assert.equal(call(storage, 'GET', '/templates').total, 0)
  }
})

test('one bad image is reported individually; retry imports only the failed item', async t => {
  let fail = true
  const items = [structuredClone(template), { ...structuredClone(template), id: 2, public_url: `https://${host}/missing.png` }]
  const { storage, migration } = fixture(t, { templates: items,
    intercept: url => fail && url.pathname === '/missing.png' ? new Response('missing', { status: 404 }) : null })
  const partial = await start(migration)
  assert.equal(partial.status, 'partial'); assert.equal(partial.errors.length, 1)
  assert.deepEqual(partial.templates, { added: 1, skipped: 0, failed: 1 })
  assert.equal(call(storage, 'GET', '/templates').total, 1)
  fail = false
  const retried = await start(migration)
  assert.equal(retried.status, 'completed')
  assert.deepEqual(retried.templates, { added: 1, skipped: 1, failed: 0 })
  assert.equal(call(storage, 'GET', '/templates').total, 2)
})

test('cancel aborts an in-flight download and retains already imported items for resumable retry', async t => {
  let block = true, reached
  const blocked = new Promise(resolve => { reached = resolve })
  const items = [structuredClone(template), { ...structuredClone(template), id: 2, public_url: `https://${host}/slow.png` }]
  const { storage, migration } = fixture(t, { templates: items, intercept: async (url, init) => {
    if (block && url.pathname === '/slow.png') {
      reached()
      return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }))
    }
    return null
  } })
  const finished = start(migration, { prompts: false })
  await blocked
  assert.throws(() => migration.start({ owner: '1', token: 'fixture-session' }), /正在导入/)
  migration.cancel('1')
  const stopped = await finished
  assert.equal(stopped.status, 'cancelled'); assert.equal(stopped.templates.added, 1)
  assert.equal(call(storage, 'GET', '/templates').total, 1)
  block = false
  const result = await start(migration, { prompts: false })
  assert.deepEqual(result.templates, { added: 1, skipped: 1, failed: 0 })
})

test('untrusted cloud URLs and redirects cannot turn import into a generic OSS/network bypass', async t => {
  const items = [{ ...structuredClone(template), public_url: 'http://127.0.0.1/private', id: 1 },
    { ...structuredClone(template), public_url: `https://${host}/redirect.png`, id: 2 },
    { ...structuredClone(template), public_url: `https://${host}/oversize.png`, id: 3 }]
  const { storage, migration, calls } = fixture(t, { templates: items, intercept: url => {
    if (url.pathname === '/redirect.png') return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } })
    if (url.pathname === '/oversize.png') return new Response(PNG, { headers: { 'content-length': String(21 * 1024 * 1024) } })
    return null
  } })
  const result = await start(migration, { prompts: false })
  assert.equal(result.templates.failed, 3); assert.equal(call(storage, 'GET', '/templates').total, 0)
  assert.equal(calls.some(c => c.url.hostname === '127.0.0.1' || c.url.hostname === '169.254.169.254'), false)
})

test('local prompt CRUD and favorites persist without contacting the website', t => {
  const { storage, root } = fixture(t)
  const first = call(storage, 'POST', '/prompts', { name: '本机', content: '本机内容', segments: { camera: '50mm' }, tags: ['本地'] })
  assert.throws(() => call(storage, 'POST', '/prompts', { name: ' ', content: 'x' }), /不能为空/)
  call(storage, 'PATCH', `/prompts/${first.id}/favorite`, { is_starred: true })
  call(storage, 'PATCH', `/prompts/${first.id}`, { content: '修改后' })
  const again = createDesktopStorage({ root, apiOrigin: 'https://app.example' })
  const list = call(again, 'GET', '/prompts')
  assert.equal(list[0].is_starred, true); assert.equal(list[0].content, '修改后'); assert.deepEqual(list[0].segments, { camera: '50mm' })
  assert.throws(() => call(again, 'DELETE', `/prompts/${first.id}`, {}, {}, '2'), /不存在/)
  call(again, 'DELETE', `/prompts/${first.id}`)
  assert.equal(call(again, 'GET', '/prompts').length, 0)
})

test('a failed local write does not mark a cloud prompt imported; retry can save it', async t => {
  const { root, storage, migration } = fixture(t)
  const rename = fs.renameSync
  fs.renameSync = (from, to) => {
    if (/^[a-f0-9]{24}\.json$/.test(path.basename(to))) throw new Error('disk full fixture')
    return rename(from, to)
  }
  try {
    const result = await start(migration, { templates: false })
    assert.equal(result.status, 'partial'); assert.equal(result.prompts.failed, 1)
    assert.equal(call(storage, 'GET', '/prompts').length, 0)
    assert.equal(fs.readdirSync(root).some(name => name.endsWith('.tmp')), false)
  } finally { fs.renameSync = rename }
  const retried = await start(migration, { templates: false })
  assert.equal(retried.prompts.added, 1)
})
