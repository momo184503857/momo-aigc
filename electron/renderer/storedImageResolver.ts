import { createStoredImageResolver as createBaseResolver } from '../../src/services/storedImageResolver'
import { desktopFetch } from './bridge'
import { imageStorageMode } from './imageTransfer'

export function createStoredImageResolver(options: Parameters<typeof createBaseResolver>[0]) {
  const resolver = createBaseResolver({ ...options, fetchImage: desktopFetch })
  const cloudLocalCache = new Map<string, Promise<string>>()
  return {
    resolveFile: resolver.resolveFile,
    resolveUrl(url: string): Promise<string> {
      if (imageStorageMode.value === 'cloud' && url.startsWith('/api/files/')) {
        let pending = cloudLocalCache.get(url)
        if (!pending) {
          pending = desktopFetch(url).then(async response => {
            if (!response.ok) throw new Error('本地参考图不存在，请重新选择')
            const blob = await response.blob()
            return options.upload(new File([blob], 'reference.png', { type: blob.type }))
          })
          cloudLocalCache.set(url, pending)
        }
        return pending
      }
      return resolver.resolveUrl(url)
    },
  }
}
