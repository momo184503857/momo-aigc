/**
 * Reliable cross-origin image download helper.
 *
 * Browsers ignore the `download` attribute on <a> tags when the href is
 * cross-origin, opening a new tab instead. This utility tries to reuse
 * original response bytes via HTTP cache, then falls back to a server proxy
 * and finally a new tab. Never re-encode DOM pixels or download a thumbnail.
 */

function triggerSave(blob: Blob, filename: string) {
  const blobUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = blobUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // Delay revocation so the browser has time to start the download
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}

export { triggerSave as downloadBlob }

/** 可下载的结果图 URL：OSS 公网地址，或直接传模式的本站 /api/files/ 本地地址 */
export function isOssImageUrl(url: string): boolean {
  if (url.startsWith('/api/files/')) return true
  try {
    return new URL(url, window.location.href).hostname.endsWith('.aliyuncs.com')
  } catch {
    return false
  }
}

export interface DownloadItem { url: string; filename: string }

export interface FetchedImage {
  blob: Blob
  contentType: string
}

/** 批量保存。逐张触发浏览器下载。 */
export async function downloadBatch(items: DownloadItem[]): Promise<number> {
  let count = 0
  for (const item of items) {
    try {
      await downloadUrl(item.url, item.filename)
      count++
      // Small delay between downloads to avoid browser throttling
      await new Promise((resolve) => setTimeout(resolve, 300))
    } catch { /* skip */ }
  }
  return count
}

// ── 1) Cached fetch — use browser HTTP cache populated by the <img> tag ──
// `force-cache` returns the cached response even if stale, avoiding a
// network round-trip for images that were already displayed on the page.
async function fetchCachedImage(url: string): Promise<(FetchedImage & { fromCache: string }) | null> {
  try {
    const resp = await fetch(url, { cache: 'force-cache' })
    if (!resp.ok) return null
    const blob = await resp.blob()
    return {
      blob,
      contentType: resp.headers.get('content-type') || blob.type || '',
      fromCache: resp.headers.get('X-Cache') || (resp.redirected ? 'redirected' : 'unknown'),
    }
  } catch {
    return null
  }
}

// ── 2) Server proxy — POST /api/proxy/image, bypasses CORS ──
async function fetchProxiedImage(url: string): Promise<FetchedImage | null> {
  try {
    const token = localStorage.getItem('auth_token')
    const resp = await fetch('/api/proxy/image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ url }),
    })
    if (!resp.ok) return null
    const blob = await resp.blob()
    return { blob, contentType: resp.headers.get('content-type') || blob.type || '' }
  } catch {
    return null
  }
}

/**
 * 取结果图的原始字节：先走 HTTP 缓存，失败再走服务端代理。
 * 不经过 canvas，也不改用缩略图。非 OSS / 本站文件地址返回 null。
 */
export async function fetchOriginalImage(url: string): Promise<FetchedImage | null> {
  if (!isOssImageUrl(url)) return null
  return (await fetchCachedImage(url)) ?? (await fetchProxiedImage(url))
}

export async function downloadUrl(url: string, filename: string): Promise<void> {
  if (!isOssImageUrl(url)) {
    throw new Error('结果图片尚未转存完成，无法下载')
  }

  const cached = await fetchCachedImage(url)
  if (cached) {
    console.log('[下载] ⚡ 策略1: HTTP缓存', { size: cached.blob.size, fromCache: cached.fromCache, filename })
    triggerSave(cached.blob, filename)
    return
  }

  console.log('[下载] 🔄 策略3: 服务端代理...')
  const proxied = await fetchProxiedImage(url)
  if (proxied) {
    console.log('[下载] ✅ 策略2: 服务端代理完成', { size: proxied.blob.size, filename })
    triggerSave(proxied.blob, filename)
    return
  }

  // ── 3) Last resort — open in new tab ──
  console.log('[下载] ❌ 前两层全部失败，打开新标签页')
  window.open(url, '_blank')
}
