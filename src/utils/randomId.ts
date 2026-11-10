/**
 * 浏览器里可用的 UUID v4。
 *
 * 旧版 Chromium（包括部分搜狗）以及非安全上下文没有 randomUUID。
 * 直接调用会抛 “crypto.randomUUID is not a function”，上传失败提示会原样弹出。
 * 这些环境仍有 getRandomValues（普通 HTTP 也可以用）。
 */
export function randomUUID(): string {
  const cryptoObj = globalThis.crypto
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    try {
      const value = cryptoObj.randomUUID()
      if (typeof value === 'string' && value.length > 0) return value
    } catch {
      // Insecure context or a host that exposes the method but rejects the call.
    }
  }
  return uuidFromBytes(randomBytes(cryptoObj))
}

function randomBytes(cryptoObj: Crypto | undefined): Uint8Array {
  const bytes = new Uint8Array(16)
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes)
    return bytes
  }
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return bytes
}

function uuidFromBytes(bytes: Uint8Array): string {
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  let hex = ''
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
