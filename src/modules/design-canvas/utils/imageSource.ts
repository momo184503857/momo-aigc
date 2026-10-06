import { ossApi } from '@/services/ossApi'
import { thumbnailUrl } from '@/utils/imageDisplay'

/**
 * 画布图片加载地址：本站 /api/files 同源直接用；本站 OSS bucket 走 /api/design/image 同源代理，
 * 保证 Konva 导出（toDataURL）不被跨域图片污染。缩放较小时用 400px 缩略图（LOD）。
 */

let ossHost = ''
let hostPromise: Promise<void> | null = null

export function ensureImageHost(): Promise<void> {
  if (!hostPromise) {
    hostPromise = ossApi.getMode()
      .then((info) => { ossHost = info.ossHost || '' })
      .catch(() => { hostPromise = null })
  }
  return hostPromise
}

function proxied(url: string): string {
  try {
    const parsed = new URL(url, window.location.origin)
    if (parsed.origin === window.location.origin) return parsed.pathname + parsed.search
    if (ossHost && parsed.hostname === ossHost) return `/api/design/image?url=${encodeURIComponent(parsed.toString())}`
  } catch { /* 原样返回 */ }
  return url
}

export function canvasImageSrc(src: string, preferThumbnail = false): string {
  if (/^(blob:|data:)/.test(src)) return src
  const base = preferThumbnail ? thumbnailUrl(src, window.location.origin) ?? src : src
  return proxied(base)
}

/** 读取图片原始尺寸（上传前用本地文件，避免等网络） */
export async function readImageSize(source: File | string): Promise<{ width: number; height: number }> {
  if (source instanceof File) {
    const bitmap = await createImageBitmap(source)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  }
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = canvasImageSrc(source)
  await img.decode()
  return { width: img.naturalWidth, height: img.naturalHeight }
}
