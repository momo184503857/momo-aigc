'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const { createDesktopStorage } = require('./desktop-storage.cjs')
const { createShellServer } = require('./shell-server.cjs')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64')
const route = { adapter: 'toapis', baseUrl: 'https://channel.example', keyRef: 'platform:1', upstreamModelId: 'gpt-image-2', logicalCode: 'gpt-image-2', providerName: 'TA' }
function fixture(t, fetchImpl) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-storage-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return { root, storage: createDesktopStorage({ root, apiOrigin: 'http://app.example', fetchImpl }) }
}
function call(storage, method, path, data = {}, params = {}, owner = '1') {
  return storage.api({ owner, method, path, data, params }).data
}
test('local is default; images and task state survive a new process without any network', t => {
  const { root, storage } = fixture(t, () => { throw new Error('unexpected network') })
  assert.equal(storage.snapshot().mode, 'local')
  const input = storage.saveImage({ owner: '1', bytes: PNG, scope: 'inputs' })
  const result = storage.saveImage({ owner: '1', bytes: PNG, scope: 'results' })
  const created = call(storage, 'POST', '/generations', { prompt: 'a', desktopRoute: route, refImageUrls: [input.publicUrl] })
  const id = created.tasks[0].id
  assert.throws(() => storage.pause(), /等待/)
  call(storage, 'POST', `/generations/${id}/client-progress`, { providerTaskId: 'upstream-1', progress: 50 })
  const again = createDesktopStorage({ root, apiOrigin: 'http://app.example' })
  assert.equal(call(again, 'GET', `/generations/${id}/status`).providerTaskId, 'upstream-1')
  call(again, 'POST', `/generations/${id}/client-complete`, { resultUrls: [result.publicUrl] })
  assert.deepEqual(call(again, 'GET', `/generations/${id}/status`).resultUrls, [result.publicUrl])
  assert.deepEqual(fs.readFileSync(again.localFile(result.publicUrl)), PNG)
  assert.equal(call(again, 'GET', '/generations/summary').active, 0)
  again.assertIdle()
  assert.equal(call(again, 'GET', '/generations').total, 1)
})
test('local references and results cannot silently point to OSS or another account', t => {
  const { storage } = fixture(t)
  const other = storage.saveImage({ owner: '2', bytes: PNG, scope: 'inputs' })
  for (const url of ['https://bucket.oss-cn-hangzhou.aliyuncs.com/a.png', other.publicUrl]) {
    assert.throws(() => call(storage, 'POST', '/generations', { desktopRoute: route, refImageUrls: [url] }), /参考图/)
  }
  const created = call(storage, 'POST', '/generations', { desktopRoute: route })
  assert.equal(call(storage, 'GET', '/generations', {}, {}, '2').total, 0)
  assert.throws(() => call(storage, 'POST', `/generations/${created.tasks[0].id}/client-complete`, { resultUrls: [other.publicUrl] }), /保存/)
  assert.equal(storage.localFile('/api/files/inputs/desktop/../../secret.png'), null)
  assert.throws(() => storage.saveImage({ owner: '../x', bytes: PNG }), /登录/)
  assert.throws(() => storage.saveImage({ owner: '1', bytes: Buffer.from('text') }), /仅支持/)
})
test('old cloud preference is ignored; desktop remains local only', t => {
  const { root } = fixture(t)
  fs.writeFileSync(path.join(root, 'settings.json'), JSON.stringify({ mode: 'cloud' }))
  const storage = createDesktopStorage({ root, apiOrigin: 'http://app.example' })
  assert.equal(storage.snapshot().mode, 'local')
  const image = storage.saveImage({ owner: '1', bytes: PNG })
  assert.deepEqual(fs.readFileSync(storage.localFile(image.publicUrl)), PNG)
  assert.equal(storage.setMode, undefined)
})
test('native download rejects OSS before network, including redirect; strips channel key on cross-origin redirect', async t => {
  const calls = []
  const { storage } = fixture(t, async (url, init) => {
    calls.push({ url: String(url), authorization: init.headers.get('authorization') })
    if (String(url).endsWith('/oss')) return new Response(null, { status: 302, headers: { location: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/a.png' } })
    if (String(url).endsWith('/redirect')) return new Response(null, { status: 302, headers: { location: 'https://result.example/a.png' } })
    return new Response(PNG, { headers: { 'content-type': 'image/png' } })
  })
  await assert.rejects(storage.request({ url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/a.png' }), /不会访问 OSS/)
  assert.equal(calls.length, 0)
  await assert.rejects(storage.request({ url: 'https://channel.example/oss' }), /不会访问 OSS/)
  const result = await storage.request({ url: 'https://channel.example/redirect', headers: { authorization: 'test-only-key' } })
  assert.equal(calls.at(-1).authorization, null)
  assert.deepEqual(Buffer.from(result.bytes), PNG)
  await assert.rejects(storage.request({ url: 'file:///C:/secret' }), /无效/)
})
test('shell serves desktop image bytes and blocks cloud image APIs in local mode', async t => {
  const { root, storage } = fixture(t)
  const dist = path.join(root, 'dist'); fs.mkdirSync(dist); fs.writeFileSync(path.join(dist, 'index.html'), 'desktop')
  const file = storage.saveImage({ owner: '1', bytes: PNG })
  const shell = await createShellServer({ distDir: dist, apiOrigin: 'http://127.0.0.1:1', port: 0, desktopStorage: storage })
  t.after(() => shell.close())
  const response = await fetch(new URL(file.publicUrl, shell.url))
  assert.equal(response.status, 200)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG)
  assert.equal((await fetch(new URL('/api/oss/upload', shell.url), { method: 'POST' })).status, 409)
  assert.equal((await fetch(new URL('/api/proxy/image', shell.url), { method: 'POST' })).status, 409)
})

test('desktop blocks every OSS route including the removed cloud configuration probe', async t => {
  const { root, storage } = fixture(t)
  const requests = []
  const upstream = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ success: true, data: { mode: 'oss', ossHost: 'fixture.oss-cn-hangzhou.aliyuncs.com' } }))
  })
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => upstream.close(resolve)))
  const dist = path.join(root, 'dist'); fs.mkdirSync(dist); fs.writeFileSync(path.join(dist, 'index.html'), 'desktop')
  const shell = await createShellServer({ distDir: dist, apiOrigin: `http://127.0.0.1:${upstream.address().port}`, port: 0, desktopStorage: storage })
  t.after(() => shell.close())
  for (const [method, pathname] of [
    ['GET', '/api/oss/mode'], ['POST', '/api/oss/mode'], ['GET', '/api/oss/upload-token'], ['POST', '/api/oss/upload-token'],
    ['POST', '/api/oss/upload'], ['POST', '/api/oss/upload-complete'], ['POST', '/api/oss/import-result'],
    ['POST', '/api/proxy/image'], ['GET', '/api/design/image?url=https://fixture.oss-cn-hangzhou.aliyuncs.com/a.png'],
    ['POST', '/api/design/ops/crop'],
  ]) {
    assert.equal((await fetch(new URL(pathname, shell.url), { method })).status, 409, `${method} ${pathname}`)
  }
  assert.deepEqual(requests, [])
  assert.equal(storage.snapshot().mode, 'local')
})

test('same bytes share one file across scopes and restarts; old UUID files are reused', t => {
  const { root, storage } = fixture(t)
  const first = storage.saveImage({ owner: '1', bytes: PNG, scope: 'results' })
  for (const scope of ['inputs', 'templates', 'materials', 'results']) {
    assert.equal(storage.saveImage({ owner: '1', bytes: PNG, scope }).publicUrl, first.publicUrl)
  }
  const again = createDesktopStorage({ root, apiOrigin: 'http://app.example' })
  assert.equal(again.saveImage({ owner: '1', bytes: PNG }).publicUrl, first.publicUrl)
  const legacy = first.publicUrl.replace(/[a-f0-9]{64}\.png$/, '12345678-1234-1234-1234-123456789012.png')
  fs.renameSync(storage.localFile(first.publicUrl), storage.localFile(legacy))
  const upgraded = createDesktopStorage({ root, apiOrigin: 'http://app.example' })
  assert.equal(upgraded.saveImage({ owner: '1', bytes: PNG, scope: 'templates' }).publicUrl, legacy)
  assert.equal(fs.readdirSync(path.dirname(upgraded.localFile(legacy))).length, 1)
  assert.notEqual(upgraded.saveImage({ owner: '2', bytes: PNG }).publicUrl, legacy)
})

test('development uses live Vite assets and preserves native images and API guards', async t => {
  const { root, storage } = fixture(t)
  const apiRequests = [], rendererRequests = []
  async function listen(requests, reply) {
    const server = http.createServer((req, res) => {
      requests.push(req.url)
      res.writeHead(200, { 'content-type': 'text/plain' }); res.end(reply)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => new Promise(resolve => server.close(resolve)))
    return `http://127.0.0.1:${server.address().port}`
  }
  const apiOrigin = await listen(apiRequests, 'api')
  const devRendererOrigin = await listen(rendererRequests, 'live-renderer')
  const dist = path.join(root, 'dist'); fs.mkdirSync(dist); fs.writeFileSync(path.join(dist, 'index.html'), 'stale-build')
  const file = storage.saveImage({ owner: '1', bytes: PNG })
  const shell = await createShellServer({ distDir: dist, apiOrigin, devRendererOrigin, port: 0, desktopStorage: storage })
  t.after(() => shell.close())
  assert.equal(await (await fetch(shell.url)).text(), 'live-renderer')
  assert.equal(await (await fetch(new URL('/@vite/client', shell.url))).text(), 'live-renderer')
  assert.equal(await (await fetch(new URL('/api/feature-prompts/change-clothes', shell.url))).text(), 'api')
  assert.deepEqual(Buffer.from(await (await fetch(new URL(file.publicUrl, shell.url))).arrayBuffer()), PNG)
  assert.equal((await fetch(new URL('/api/oss/upload', shell.url), { method: 'POST' })).status, 409)
  assert.deepEqual(rendererRequests, ['/', '/@vite/client'])
  assert.deepEqual(apiRequests, ['/api/feature-prompts/change-clothes'])
})
