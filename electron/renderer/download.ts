import { downloadBlob as triggerSave } from '../../src/utils/download'
import { desktopFetch } from './bridge'
export function downloadFilename(filename: string, mime: string) {
  const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
  const extension = extensions[mime.split(';')[0]!.trim()]
  if (!extension) return filename
  return filename.replace(/\.(?:png|jpe?g|webp|gif)$/i, '') + '.' + extension
}
export function downloadBlob(blob: Blob, filename: string) {
  triggerSave(blob, downloadFilename(filename, blob.type))
}
// Shared callers use this predicate to recognize persistent images, including local desktop files.
export function isOssImageUrl(value: string) {
  try {
    const url = new URL(value, window.location.href)
    return url.origin === window.location.origin && url.pathname.startsWith('/api/files/')
  } catch { return false }
}
export async function downloadUrl(url: string, filename: string) {
  const response = await desktopFetch(url)
  if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）`)
  downloadBlob(await response.blob(), filename)
}
