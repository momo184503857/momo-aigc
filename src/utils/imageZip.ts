/**
 * 把多张结果图打成一个 zip。
 * 图片字节走 download.ts 的原图路径（HTTP 缓存 → /api/proxy/image），不转码、不取缩略图。
 * 买家秀仍用 buyerShowZip.ts 按商品 ID 命名，这里不改那套规则。
 */
import JSZip from 'jszip'
import { downloadBlob, fetchOriginalImage, type DownloadItem } from '@/utils/download'

const IMAGE_EXT = /^(.*?)(\.(?:png|jpe?g|webp|gif))$/i

function extensionFromType(contentType: string): string {
  const type = contentType.toLowerCase()
  if (type.includes('jpeg') || type.includes('jpg')) return 'jpg'
  if (type.includes('webp')) return 'webp'
  if (type.includes('gif')) return 'gif'
  return 'png'
}

/**
 * 压缩包内文件名。已有图片后缀则保留；否则按 Content-Type 补后缀。
 * 重名（忽略大小写）依次加 _2、_3，后缀前插入。
 */
export function allocateZipEntryName(rawName: string, contentType: string, used: Set<string>): string {
  const cleaned = (rawName || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
  const match = cleaned.match(IMAGE_EXT)
  const ext = match?.[2] || `.${extensionFromType(contentType)}`
  let stem = (match ? match[1] : cleaned).replace(/[. ]+$/g, '').trim()
  if (!stem || /^\.+$/.test(stem)) stem = 'image'

  let candidate = `${stem}${ext}`
  let n = 2
  while (used.has(candidate.toLowerCase())) {
    candidate = `${stem}_${n}${ext}`
    n += 1
  }
  used.add(candidate.toLowerCase())
  return candidate
}

/**
 * 打包下载。返回成功写入的张数；0 表示没有抓到任何原图（不触发下载）。
 */
export async function downloadItemsAsZip(items: DownloadItem[], zipFilename: string): Promise<number> {
  const zip = new JSZip()
  const used = new Set<string>()
  let ok = 0
  for (const item of items) {
    const fetched = await fetchOriginalImage(item.url)
    if (!fetched) continue
    const name = allocateZipEntryName(item.filename, fetched.contentType || fetched.blob.type, used)
    zip.file(name, await fetched.blob.arrayBuffer())
    ok++
  }
  if (ok === 0) return 0
  const zipBlob = await zip.generateAsync({ type: 'blob' })
  const filename = zipFilename.toLowerCase().endsWith('.zip') ? zipFilename : `${zipFilename}.zip`
  downloadBlob(zipBlob, filename)
  return ok
}
