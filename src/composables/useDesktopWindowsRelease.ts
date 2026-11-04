import { onMounted, ref } from 'vue'
import {
  DESKTOP_WINDOWS_MANIFEST_PATH,
  DESKTOP_WINDOWS_MANIFEST_URL,
  desktopDownloadView,
  type DesktopDownloadView,
} from '@/services/desktopRelease'

const pending = (): DesktopDownloadView => ({ state: 'pending', version: '', downloadUrl: '', notes: '' })

let shared: Promise<DesktopDownloadView> | null = null

export function loadDesktopWindowsRelease(
  fetcher: typeof fetch = fetch,
  manifestUrl = typeof window === 'undefined'
    ? DESKTOP_WINDOWS_MANIFEST_URL
    : new URL(DESKTOP_WINDOWS_MANIFEST_PATH, window.location.href).toString(),
): Promise<DesktopDownloadView> {
  return (async () => {
    try {
      const response = await fetcher(`${DESKTOP_WINDOWS_MANIFEST_PATH}?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { accept: 'application/json' },
      })
      if (!response.ok) return pending()
      return desktopDownloadView(await response.json(), { manifestUrl })
    } catch {
      return pending()
    }
  })()
}

export function useDesktopWindowsRelease() {
  const loading = ref(true)
  const view = ref<DesktopDownloadView>(pending())
  if (!shared) shared = loadDesktopWindowsRelease()
  onMounted(async () => {
    view.value = await shared!
    loading.value = false
  })
  return { loading, view }
}
