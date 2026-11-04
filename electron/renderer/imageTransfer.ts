import { ref } from 'vue'
import { desktopBridge, desktopFetch, desktopOwner, type ImageStorageMode } from './bridge'
import { ossApi as webOss } from '../../src/services/ossApi'
import { channelImageTransfer, type ChannelDownloadContext } from './channels/imageTransfer'

export type ImageScope = 'inputs' | 'results' | 'templates' | 'materials'
export interface StoredImage { objectKey: string; publicUrl: string; ossBucket: string }
/** Storage is independent of the channel. A new backend only implements persistence. */
export interface ImageStorageBackend {
  save(file: File, scope: ImageScope): Promise<StoredImage>
}

export const imageStorageMode = ref<ImageStorageMode>(desktopBridge().initialSettings.mode)
export const imageStorageDirectory = ref(desktopBridge().initialSettings.directory)
const localBackend: ImageStorageBackend = {
  async save(file, scope) {
    return desktopBridge().saveImage({ owner: desktopOwner(), scope, bytes: new Uint8Array(await file.arrayBuffer()) })
  },
}
const cloudBackend: ImageStorageBackend = {
  async save(file, scope) {
    if ((await webOss.getMode()).mode !== 'oss') throw new Error('服务器尚未启用 OSS，暂时不能使用云端存储')
    return webOss.upload(file, scope)
  },
}
const storageBackends: Record<ImageStorageMode, ImageStorageBackend> = { local: localBackend, cloud: cloudBackend }

export const imageTransfer = {
  save(file: File, scope: ImageScope = 'inputs') { return storageBackends[imageStorageMode.value].save(file, scope) },
  async importResult(_taskId: string, sourceUrl: string, channel = 'toapis', context: Omit<ChannelDownloadContext, 'fetch'> = {}) {
    const blob = await channelImageTransfer(channel).download(sourceUrl, { ...context, fetch: desktopFetch })
    return storageBackends[imageStorageMode.value].save(new File([blob], 'result.png', { type: blob.type || 'image/png' }), 'results')
  },
  async setMode(mode: ImageStorageMode) {
    if (mode === 'cloud' && (await webOss.getMode()).mode !== 'oss') throw new Error('服务器尚未启用 OSS，暂时不能使用云端存储')
    const result = await desktopBridge().setMode(mode)
    imageStorageMode.value = result.mode
    imageStorageDirectory.value = result.directory
    // Change affects subsequent tasks. Keep both local files and cloud files intact.
    window.location.reload()
  },
}
