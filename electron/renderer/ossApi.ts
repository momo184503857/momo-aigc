import { imageTransfer, imageStorageMode } from './imageTransfer'
import { ossApi as webOss } from '../../src/services/ossApi'
export type { OssUploadToken, StorageModeInfo, UploadedFile } from '../../src/services/ossApi'

/** Compatibility facade for existing forms; local mode never calls a cloud API. */
export const ossApi = {
  async getMode() {
    return imageStorageMode.value === 'local' ? { mode: 'direct' as const, ossHost: '' } : webOss.getMode()
  },
  upload: imageTransfer.save,
  importResult: imageTransfer.importResult,
  getUploadToken: webOss.getUploadToken.bind(webOss),
}
