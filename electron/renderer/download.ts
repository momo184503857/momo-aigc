import { downloadBlob as triggerSave } from '../../src/utils/download'
import { desktopBridge, desktopFetch } from './bridge'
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
// The desktop saves batches into the configured download folder instead of one save dialog per image.
const BATCH_CHUNK = 8
export async function downloadBatch(items: Array<{ url: string; filename: string }>) {
  let saved = 0, failure: unknown = null
  for (let index = 0; index < items.length; index += BATCH_CHUNK) {
    const files: Array<{ filename: string; mime: string; bytes: Uint8Array }> = []
    for (const item of items.slice(index, index + BATCH_CHUNK)) {
      try {
        const response = await desktopFetch(item.url)
        if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）`)
        const blob = await response.blob()
        files.push({ filename: downloadFilename(item.filename, blob.type), mime: blob.type,
          bytes: new Uint8Array(await blob.arrayBuffer()) })
      } catch (error) { failure = failure || error }
    }
    if (!files.length) continue
    try { saved += (await desktopBridge().saveDownloads(files)).saved }
    catch (error) { failure = failure || error }
  }
  if (!saved && failure) throw failure
  return saved
}
