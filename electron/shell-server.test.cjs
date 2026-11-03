'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  SHELL_HOST,
  SHELL_PORT,
  createShellServer,
  normalizeApiOrigin,
  resolveApiOrigin,
  realOrSelf,
} = require('./shell-server.cjs')

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: options.method || 'GET', headers: options.headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }))
    })
    req.on('error', reject)
    if (options.body) req.write(options.body)
    req.end()
  })
}

function listen(handler) {
  const server = http.createServer(handler)
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({
        server,
        origin: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}

test('default loopback port stays fixed so BYOK localStorage survives restarts', () => {
  assert.equal(SHELL_HOST, '127.0.0.1')
  assert.equal(SHELL_PORT, 47273)
})

test('packaged asar paths are not passed to realpath', () => {
  const archived = path.join(os.tmpdir(), 'app.asar', 'dist', 'missing.html')
  assert.equal(realOrSelf(archived), archived)
})

test('api origin is scheme and host only', () => {
  assert.equal(normalizeApiOrigin('https://example.com'), 'https://example.com')
  assert.equal(normalizeApiOrigin('http://127.0.0.1:3000'), 'http://127.0.0.1:3000')
  assert.throws(() => normalizeApiOrigin('https://example.com/api'), /路径/)
  assert.throws(() => normalizeApiOrigin('file:///tmp/app'), /http/)
})

test('packaged API origin works without an environment variable and runtime overrides it', () => {
  assert.equal(resolveApiOrigin({ packagedOrigin: 'http://production.test/' }), 'http://production.test')
  assert.equal(resolveApiOrigin({ runtimeOrigin: 'http://127.0.0.1:3000', packagedOrigin: 'https://production.test' }), 'http://127.0.0.1:3000')
  assert.equal(resolveApiOrigin(), 'https://example.com')
  assert.throws(() => resolveApiOrigin({ packagedOrigin: 'https://production.test/api' }), /路径/)
  assert.throws(() => resolveApiOrigin({ runtimeOrigin: 'file:///tmp', packagedOrigin: 'https://production.test' }), /http/)
})

test('serves dist, blocks traversal, and proxies /api, /docs, and /releases', async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-shell-'))
  const outside = path.join(dist, '..', `secret-${path.basename(dist)}`)
  fs.writeFileSync(outside, 'secret')
  fs.writeFileSync(path.join(dist, 'index.html'), '<title>简单ai</title>')
  fs.mkdirSync(path.join(dist, 'assets'))
  fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)')

  const seen = []
  const upstream = await listen((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      seen.push({
        method: req.method,
        url: req.url,
        host: req.headers.host,
        origin: req.headers.origin,
        body: Buffer.concat(chunks).toString('utf8'),
      })
      if (req.url.startsWith('/api/redirect')) {
        res.writeHead(302, {
          location: `${upstream.origin}/api/next`,
          'strict-transport-security': 'max-age=999',
          'alt-svc': 'h3=":443"',
        })
        res.end()
        return
      }
      res.writeHead(201, { 'content-type': 'application/json', 'x-upstream': 'yes' })
      res.end(JSON.stringify({ ok: true, path: req.url }))
    })
  })

  const shell = await createShellServer({
    distDir: dist,
    apiOrigin: upstream.origin,
    host: '127.0.0.1',
    port: 0,
  })

  try {
    const page = await request(shell.url)
    assert.equal(page.status, 200)
    assert.match(page.headers['content-type'], /text\/html/)
    assert.match(page.body, /简单ai/)

    const asset = await request(`${shell.url}assets/app.js`)
    assert.equal(asset.status, 200)
    assert.match(asset.headers['content-type'], /javascript/)
    assert.equal(asset.body, 'console.log(1)')

    const missing = await request(`${shell.url}nope.html`)
    assert.equal(missing.status, 404)

    const traversal = await request(`${shell.url}..%2f${path.basename(outside)}`)
    assert.equal(traversal.status, 404)
    assert.equal(traversal.body.includes('secret'), false)

    const post = await request(`${shell.url}api/generations?x=1`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: shell.url.replace(/\/$/, ''),
        referer: `${shell.url}#/home`,
      },
      body: '{"prompt":"coat"}',
    })
    assert.equal(post.status, 201)
    assert.equal(post.headers['x-upstream'], 'yes')
    assert.deepEqual(JSON.parse(post.body), { ok: true, path: '/api/generations?x=1' })
    assert.equal(seen[0].host, new URL(upstream.origin).host)
    assert.equal(seen[0].origin, upstream.origin)
    assert.equal(seen[0].body, '{"prompt":"coat"}')

    const docs = await request(`${shell.url}docs/help`)
    assert.equal(docs.status, 201)

    const release = await request(`${shell.url}releases/desktop-windows.json`)
    assert.equal(release.status, 201)
    assert.equal(seen.at(-1).url, '/releases/desktop-windows.json')
    assert.equal(seen.at(-1).host, new URL(upstream.origin).host)

    const notRelease = await request(`${shell.url}releases-other`)
    assert.equal(notRelease.status, 404)

    const notApi = await request(`${shell.url}apiv2`)
    assert.equal(notApi.status, 404)

    const blocked = await request(`${shell.url}api/generations`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(blocked.status, 403)

    const redirect = await request(`${shell.url}api/redirect`)
    assert.equal(redirect.status, 302)
    assert.equal(redirect.headers.location, '/api/next')
    assert.equal(redirect.headers['strict-transport-security'], undefined)
    assert.equal(redirect.headers['alt-svc'], undefined)

    const head = await request(shell.url, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.body, '')
  } finally {
    await shell.close()
    await upstream.close()
    fs.rmSync(dist, { recursive: true, force: true })
    fs.rmSync(outside, { force: true })
  }
})

test('upstream failure is a 502', async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-shell-'))
  fs.writeFileSync(path.join(dist, 'index.html'), 'ok')
  const dead = await listen((_req, res) => res.end())
  const origin = dead.origin
  await dead.close()
  const shell = await createShellServer({
    distDir: dist,
    apiOrigin: origin,
    host: '127.0.0.1',
    port: 0,
  })
  try {
    const res = await request(`${shell.url}api/health`)
    assert.equal(res.status, 502)
    assert.match(res.headers['content-type'], /application\/json/)
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.deepEqual(JSON.parse(res.body), {
      success: false,
      error: '暂时无法连接服务器，请检查网络后重试',
    })
  } finally {
    await shell.close()
    fs.rmSync(dist, { recursive: true, force: true })
  }
})

test('DNS failure returns a readable login error without echoing request secrets', async (t) => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-shell-dns-'))
  fs.writeFileSync(path.join(dist, 'index.html'), 'ok')
  const originalRequest = http.request
  t.mock.method(http, 'request', function (options, ...args) {
    if (options.hostname === 'unavailable.test') {
      options = {
        ...options,
        lookup(_hostname, _options, callback) {
          callback(Object.assign(new Error('getaddrinfo ENOTFOUND unavailable.test'), { code: 'ENOTFOUND' }))
        },
      }
    }
    return originalRequest.call(this, options, ...args)
  })
  const shell = await createShellServer({ distDir: dist, apiOrigin: 'http://unavailable.test', port: 0 })
  try {
    const res = await request(`${shell.url}api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: new URL(shell.url).origin },
      body: JSON.stringify({ account: 'test-account', password: 'never-echo-this-password' }),
    })
    assert.equal(res.status, 502)
    assert.match(res.headers['content-type'], /application\/json/)
    assert.deepEqual(JSON.parse(res.body), {
      success: false,
      error: '无法解析服务器地址，请检查网络或联系管理员',
    })
    assert.equal(res.body.includes('test-account'), false)
    assert.equal(res.body.includes('never-echo-this-password'), false)
  } finally {
    await shell.close()
    fs.rmSync(dist, { recursive: true, force: true })
  }
})
