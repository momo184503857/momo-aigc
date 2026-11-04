export * from '../../src/utils/imageDisplay'
import { thumbnailUrl as webThumbnailUrl } from '../../src/utils/imageDisplay'
export function thumbnailUrl(source: string | undefined, origin?: string) {
  if (source && /^\/api\/files\/(inputs|results|templates|materials)\/desktop\//.test(source)) return source
  return webThumbnailUrl(source, origin)
}
