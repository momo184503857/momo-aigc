import crypto from 'node:crypto'
import dns from 'node:dns/promises'
import net from 'node:net'

const MAX_REDIRECTS = 3

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message)
    this.statusCode = statusCode
  }
}

function env(name) {
  const value = (process.env[name] || '').trim()
  if (!value) throw new HttpError(500, `${name} is not configured`)
  return value
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  }
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }
  const lower = ip.toLowerCase()
  if (lower === '::1' || lower === '::') return true
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true
  if (lower.startsWith('::ffff:')) return isPrivateIp(lower.slice(7))
  if (lower.startsWith('ff')) return true
  return false
}

export async function validateSourceUrl(raw) {
  let url
  try {
    url = new URL(String(raw || '').trim())
  } catch {
    throw new HttpError(400, 'Invalid sourceUrl')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HttpError(400, 'sourceUrl must use http or https')
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) throw new HttpError(400, 'sourceUrl missing hostname')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    throw new HttpError(400, 'sourceUrl cannot target local/internal host')
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new HttpError(400, 'sourceUrl cannot target private or reserved IP')
    }
    return url.toString()
  }
  let resolved
  try {
    resolved = await dns.lookup(host, { all: true })
  } catch {
    throw new HttpError(400, `Failed to resolve sourceUrl host: ${host}`)
  }
  if (!resolved.length || resolved.some((r) => isPrivateIp(r.address))) {
    throw new HttpError(400, 'sourceUrl resolved to private or reserved IP')
  }
  return url.toString()
}

function constantTimeEquals(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a)).digest()
  const hashB = crypto.createHash('sha256').update(String(b)).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return ''
  const target = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? String(v[0] || '') : String(v || '')
    }
  }
  return ''
}

export function verifyWorkerSecret(headers, payload) {
  const expected = env('OSS_RESULT_IMPORT_WORKER_SECRET')
  const headerSecret = getHeader(headers, 'x-worker-secret').trim()
  const authHeader = getHeader(headers, 'authorization').trim()
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const bodySecret = typeof payload?.workerSecret === 'string' ? payload.workerSecret.trim() : ''
  const provided = headerSecret || bearerSecret || bodySecret
  if (!provided || !constantTimeEquals(provided, expected)) {
    throw new HttpError(401, 'Unauthorized: invalid worker secret')
  }
}

async function fetchSourceSafe(rawUrl) {
  let currentUrl = await validateSourceUrl(rawUrl)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const resp = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(120000),
    })
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location')
      if (!location) throw new HttpError(502, `Source redirect (${resp.status}) without location`)
      if (hop === MAX_REDIRECTS) throw new HttpError(502, 'Too many source redirects')
      currentUrl = await validateSourceUrl(new URL(location, currentUrl).toString())
      continue
    }
    if (!resp.ok) {
      throw new HttpError(502, `Source download failed (${resp.status})`)
    }
    if (!resp.body) {
      throw new HttpError(502, 'Source response has no readable body')
    }
    return resp
  }
  throw new HttpError(502, 'Too many source redirects')
}

async function putOssObject(body, objectKey, contentType, contentLength) {
  const bucket = env('OSS_BUCKET')
  const endpoint = env('OSS_ENDPOINT')
  const accessKeyId = env('OSS_ACCESS_KEY_ID')
  const accessKeySecret = env('OSS_ACCESS_KEY_SECRET')
  const host = `${bucket}.${endpoint}`
  const expires = Math.floor(Date.now() / 1000) + 3600
  const stringToSign = `PUT\n\n${contentType}\n${expires}\n/${bucket}/${objectKey}`
  const signature = crypto
    .createHmac('sha1', accessKeySecret)
    .update(stringToSign)
    .digest('base64')

  const url = `https://${host}/${objectKey}?OSSAccessKeyId=${encodeURIComponent(accessKeyId)}&Expires=${expires}&Signature=${encodeURIComponent(signature)}`
  const resp = await fetch(url, {
    method: 'PUT',
    headers: {
      'content-type': contentType,
      'cache-control': 'public, max-age=31536000, immutable',
      ...(contentLength ? { 'content-length': contentLength } : {}),
    },
    body,
    duplex: 'half',
  })

  if (!resp.ok) {
    const text = await resp.text().catch(() => '')
    throw new HttpError(502, `OSS PUT failed (${resp.status})${text ? `: ${text}` : ''}`)
  }

  return `https://${host}/${objectKey}`
}

export async function importResult(payload) {
  const { taskId, userId, sourceUrl, targetObjectKey } = payload || {}
  if (!taskId || !userId || !sourceUrl || !targetObjectKey) {
    throw new HttpError(400, 'Missing taskId, userId, sourceUrl, or targetObjectKey')
  }
  const normalizedKey = String(targetObjectKey)
  if (!normalizedKey.startsWith(`results/${userId}/`) || normalizedKey.includes('..') || normalizedKey.includes('\\')) {
    throw new HttpError(400, 'targetObjectKey must stay under the current user results prefix')
  }

  const startedAt = Date.now()
  const sourceResp = await fetchSourceSafe(sourceUrl)

  const contentType = sourceResp.headers.get('content-type') || 'image/png'
  const contentLength = sourceResp.headers.get('content-length') || undefined
  const sourceConnectedMs = Date.now() - startedAt
  const publicUrl = await putOssObject(
    sourceResp.body,
    normalizedKey,
    contentType,
    contentLength,
  )
  const totalMs = Date.now() - startedAt

  return {
    success: true,
    taskId,
    objectKey: normalizedKey,
    publicUrl,
    contentType,
    sizeBytes: contentLength ? Number(contentLength) : undefined,
    sourceConnectedMs,
    totalMs,
  }
}

export async function handler(event) {
  try {
    // FC 3.0 HTTP trigger: event is a Buffer containing the FC event envelope:
    // { version, rawPath, headers: {...}, body: "<json-string>", ... }
    let eventObj
    if (Buffer.isBuffer(event)) {
      eventObj = JSON.parse(event.toString('utf8'))
    } else if (typeof event === 'string') {
      eventObj = JSON.parse(event)
    } else {
      eventObj = event || {}
    }

    const payload = typeof eventObj.body === 'string'
      ? JSON.parse(eventObj.body)
      : eventObj.body || eventObj

    verifyWorkerSecret(eventObj.headers, payload)

    const result = await importResult(payload)
    return json(200, result)
  } catch (err) {
    return json(err?.statusCode || 500, {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

export default handler
