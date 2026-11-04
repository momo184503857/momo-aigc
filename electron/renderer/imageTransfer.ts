import { desktopBridge, desktopFetch, desktopOwner } from './bridge'
import { channelImageTransfer, type ChannelDownloadContext } from './channels/imageTransfer'

export type ImageScope = 'inputs' | 'results' | 'templates' | 'materials'
export interface StoredImage { objectKey: string; publicUrl: string; ossBucket: string }
/** Persistence stays independent of each channel's upload and download contract. */
export interface ImageStorageBackend { save(file: File, scope: ImageScope): Promise<StoredImage> }

const localBackend: ImageStorageBackend = {
  async save(file, scope) {
    return desktopBridge().saveImage({ owner: desktopOwner(), scope, bytes: new Uint8Array(await file.arrayBuffer()) })
  },
}
export const imageTransfer = {
  save(file: File, scope: ImageScope = 'inputs') { return localBackend.save(file, scope) },
  async importResult(_taskId: string, sourceUrl: string, channel = 'toapis', context: Omit<ChannelDownloadContext, 'fetch'> = {}) {
    const blob = await channelImageTransfer(channel).download(sourceUrl, { ...context, fetch: desktopFetch })
    return localBackend.save(new File([blob], 'result.png', { type: blob.type || 'image/png' }), 'results')
  },
}
