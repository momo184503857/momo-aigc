import { imageTransfer } from './imageTransfer'
export type { OssUploadToken, StorageModeInfo, UploadedFile } from '../../src/services/ossApi'

/** Compatibility facade for shared forms; the desktop has no cloud backend. */
export const ossApi = {
  async getMode() {
    return { mode: 'direct' as const, ossHost: '' }
  },
  upload: imageTransfer.save,
  importResult: imageTransfer.importResult,
  async getUploadToken(): Promise<never> { throw new Error('桌面版仅支持本地存储') },
}
