import { createStoredImageResolver as createBaseResolver } from '../../src/services/storedImageResolver'
import { desktopFetch } from './bridge'

export function createStoredImageResolver(options: Parameters<typeof createBaseResolver>[0]) {
  return createBaseResolver({ ...options, ossHost: '', fetchImage: desktopFetch })
}
