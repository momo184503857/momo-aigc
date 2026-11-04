'use strict'

// 本地壳的静态服务：固定 loopback 源提供 Vite dist，并把站点原本的
// 相对路径 /api、/docs、/releases 转到现有后端。不保存 Key，不改请求契约。
// /releases 让壳里的网页读到服务器上的 Windows 版本清单，而不是安装包里的占位文件。

const http = require('node:http')
const https = require('node:https')
const fs = require('node:fs')
const path = require('node:path')

const SHELL_HOST = '127.0.0.1'
const SHELL_PORT = 47273
const UPSTREAM_TIMEOUT_MS = 10 * 60 * 1000

const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'proxy-connection',
]

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
}

function normalizeApiOrigin(value) {
  const url = new URL(value)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('EASYAI_API_ORIGIN 只能是 http 或 https')
  }
  if (url.username || url.password) {
    throw new Error('EASYAI_API_ORIGIN 不能带账号密码')
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('EASYAI_API_ORIGIN 只能是源，不能带路径')
  }
  return `${url.protocol}//${url.host}`
}

function resolveApiOrigin({ runtimeOrigin, packagedOrigin } = {}) {
  return normalizeApiOrigin(runtimeOrigin || packagedOrigin || 'https://example.com')
}

function isProxyPath(pathname) {
  return pathname === '/api'
    || pathname.startsWith('/api/')
    || pathname === '/docs'
    || pathname.startsWith('/docs/')
    || pathname === '/releases'
    || pathname.startsWith('/releases/')
}

function resolveDistFile(distDir, urlPath) {
  const query = urlPath.indexOf('?')
  const raw = query === -1 ? urlPath : urlPath.slice(0, query)
  let decoded
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    return null
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null
  const segments = decoded.split('/').filter((segment) => segment !== '' && segment !== '.')
  if (segments.some((segment) => segment === '..')) return null
  const root = path.resolve(distDir)
  if (segments.length === 0) return path.join(root, 'index.html')
  return path.resolve(root, segments.join(path.sep))
}

function isInside(root, target) {
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function realOrSelf(filePath) {
  // 安装包里的 app.asar 没有符号链接，且 Node realpath 读不了 asar。
  if (filePath.includes(`${path.sep}app.asar${path.sep}`) || filePath.endsWith(`${path.sep}app.asar`)) return filePath
  return fs.realpathSync(filePath)
}

function droppedHeaderNames(headers) {
  const names = new Set(HOP_BY_HOP)
  const connection = headers.connection
  const listed = Array.isArray(connection) ? connection.join(',') : connection
  if (typeof listed === 'string') {
    for (const part of listed.split(',')) {
      const name = part.trim().toLowerCase()
      if (name) names.add(name)
    }
  }
  return names
}

function copyHeaders(headers, drop) {
  const out = {}
  for (const [name, value] of Object.entries(headers)) {
    if (drop.has(name.toLowerCase())) continue
    out[name] = value
  }
  return out
}

function rewriteLocation(value, apiOrigin) {
  try {
    const loc = new URL(value, apiOrigin)
    if (loc.host !== new URL(apiOrigin).host) return value
    return `${loc.pathname}${loc.search}${loc.hash}`
  } catch {
    return value
  }
}

function contentType(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  res.end('Not found')
}

function createShellServer({ distDir, apiOrigin, host = SHELL_HOST, port = SHELL_PORT, desktopStorage, devRendererOrigin }) {
  const upstreamOrigin = normalizeApiOrigin(apiOrigin)
  const rendererUpstream = devRendererOrigin ? normalizeApiOrigin(devRendererOrigin) : null
  const root = realOrSelf(path.resolve(distDir))
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error(`前端构建产物缺少 index.html：${root}`)
  }

  function sendFile(req, res, filePath, size) {
    let real
    try {
      real = realOrSelf(filePath)
    } catch {
      notFound(res)
      return
    }
    if (!isInside(root, real)) {
      notFound(res)
      return
    }
    res.writeHead(200, {
      'content-type': contentType(real),
      'content-length': size,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(real).on('error', () => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }).pipe(res)
  }

  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' })
      res.end('Method not allowed')
      return
    }
    const filePath = resolveDistFile(root, pathname)
    if (!filePath || !isInside(root, filePath)) {
      notFound(res)
      return
    }
    fs.stat(filePath, (error, stat) => {
      if (error) {
        notFound(res)
        return
      }
      if (stat.isDirectory()) {
        const indexPath = path.join(filePath, 'index.html')
        fs.stat(indexPath, (indexError, indexStat) => {
          if (indexError || !indexStat.isFile()) notFound(res)
          else sendFile(req, res, indexPath, indexStat.size)
        })
        return
      }
      if (!stat.isFile()) {
        notFound(res)
        return
      }
      sendFile(req, res, filePath, stat.size)
    })
  }

  function proxy(req, res, targetOrigin = upstreamOrigin) {
    const api = new URL(targetOrigin)
    const headers = copyHeaders(req.headers, droppedHeaderNames(req.headers))
    headers.host = api.host
    if (headers.origin) headers.origin = targetOrigin
    if (typeof headers.referer === 'string') {
      try {
        const referer = new URL(headers.referer)
        headers.referer = `${targetOrigin}${referer.pathname}${referer.search}${referer.hash}`
      } catch {
        delete headers.referer
      }
    }
    const lib = api.protocol === 'https:' ? https : http
    const upstream = lib.request({
      protocol: api.protocol,
      hostname: api.hostname,
      port: api.port || undefined,
      method: req.method,
      path: req.url,
      headers,
    }, (upstreamRes) => {
      const responseHeaders = copyHeaders(upstreamRes.headers, droppedHeaderNames(upstreamRes.headers))
      for (const name of ['strict-transport-security', 'alt-svc', 'content-security-policy', 'content-security-policy-report-only']) {
        delete responseHeaders[name]
      }
      if (responseHeaders.location) {
        responseHeaders.location = Array.isArray(responseHeaders.location)
          ? responseHeaders.location.map((value) => rewriteLocation(value, targetOrigin))
          : rewriteLocation(responseHeaders.location, targetOrigin)
      }
      res.writeHead(upstreamRes.statusCode || 502, responseHeaders)
      upstreamRes.pipe(res)
    })
    upstream.setTimeout(UPSTREAM_TIMEOUT_MS, () => upstream.destroy(new Error('upstream timeout')))
    upstream.on('error', (error) => {
      console.error('[easyai-shell] proxy', error && error.message)
      if (!res.headersSent) {
        const dnsFailure = error && ['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)
        res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({
          success: false,
          error: dnsFailure
            ? '无法解析服务器地址，请检查网络或联系管理员'
            : '暂时无法连接服务器，请检查网络后重试',
        }))
        return
      }
      res.end()
    })
    req.on('aborted', () => upstream.destroy())
    req.pipe(upstream)
  }

  let selfOrigin = ''
  const server = http.createServer((req, res) => {
    if (!req.url || !req.url.startsWith('/')) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Bad request')
      return
    }
    if (req.headers.origin && req.headers.origin !== selfOrigin) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      res.end('Forbidden')
      return
    }
    let pathname
    try {
      pathname = new URL(req.url, `http://${host}`).pathname
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Bad request')
      return
    }
    const localImage = desktopStorage?.localFile(pathname)
    if (localImage) {
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return }
      fs.stat(localImage, (error, stat) => {
        if (error || !stat.isFile()) { notFound(res); return }
        res.writeHead(200, { 'content-type': contentType(localImage), 'content-length': stat.size,
          'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' })
        if (req.method === 'HEAD') res.end()
        else fs.createReadStream(localImage).on('error', () => res.destroy()).pipe(res)
      })
      return
    }
    // Switching to cloud needs to read server configuration before changing the local mode.
    // This endpoint returns metadata only; keep every image transfer endpoint blocked.
    const storageConfigQuery = req.method === 'GET' && pathname === '/api/oss/mode'
    if (desktopStorage?.snapshot().mode === 'local' && !storageConfigQuery
      && /^\/api\/(oss(?:\/|$)|proxy\/image|design\/image|design\/ops(?:\/|$))/.test(pathname)) {
      res.writeHead(409, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ success: false, error: '桌面本地存储模式不使用云端图片接口' }))
      return
    }
    if (isProxyPath(pathname)) proxy(req, res)
    else if (rendererUpstream) proxy(req, res, rendererUpstream)
    else serveStatic(req, res, pathname)
  })
  server.requestTimeout = 0
  server.headersTimeout = 0
  server.timeout = 0

  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error)
    server.once('error', onError)
    server.listen(port, host, () => {
      server.off('error', onError)
      server.on('error', (error) => console.error('[easyai-shell]', error))
      const address = server.address()
      const boundPort = typeof address === 'object' && address ? address.port : port
      selfOrigin = `http://${host}:${boundPort}`
      resolve({
        url: `http://${host}:${boundPort}/`,
        port: boundPort,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}

module.exports = {
  SHELL_HOST,
  SHELL_PORT,
  createShellServer,
  normalizeApiOrigin,
  resolveApiOrigin,
  isProxyPath,
  resolveDistFile,
  realOrSelf,
}
