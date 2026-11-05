import { useTaskManager as originalTaskManager } from '../../src/composables/useTaskManager'
import { createHistoryRefresher, onImportedHistory } from './taskHistoryRefresh'
export { patchLoadedTask } from '../../src/composables/useTaskManager'

let refresh: (() => Promise<void>) | undefined
export function useTaskManager() {
  const manager = originalTaskManager()
  if (!refresh) {
    refresh = createHistoryRefresher(() => manager.loadHistory(false), () => manager.loading.value || manager.loadingMore.value)
    // The original task manager is an app-wide singleton; keep one listener for its lifetime.
    onImportedHistory(() => { void refresh!().catch(console.error) })
  }
  return { ...manager, refreshHistory: refresh }
}
