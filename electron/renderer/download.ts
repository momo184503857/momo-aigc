export { downloadBlob, isOssImageUrl } from '../../src/utils/download'
import { downloadBlob } from '../../src/utils/download'
import { desktopFetch } from './bridge'
export async function downloadUrl(url: string, filename: string) {
  const response = await desktopFetch(url)
  if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）`)
  downloadBlob(await response.blob(), filename)
}
