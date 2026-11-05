import { clearTaskListCaches } from '../../src/services/taskListCache'
import { desktopBridge, desktopOwner, type CloudMigrationState } from './bridge'

const listeners = new Set<() => void>()
let disconnect: (() => void) | undefined

export function notifyImportedHistory(result: { owner: string; state: CloudMigrationState }) {
  if (!result.state.generations.added || ['reading', 'importing'].includes(result.state.status)) return
  try { if (result.owner !== desktopOwner()) return } catch { return }
  clearTaskListCaches()
  for (const listener of listeners) listener()
}

export function onImportedHistory(listener: () => void) {
  if (!disconnect) disconnect = desktopBridge().onCloudMigrationFinished(notifyImportedHistory)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) { disconnect?.(); disconnect = undefined }
  }
}

/** A cached, in-flight list read may predate the import. Wait for it, then read again.
 * An import finishing during a manual refresh queues another read instead of being lost. */
export function createHistoryRefresher(load: () => Promise<void>, isLoading: () => boolean) {
  let pending: Promise<void> | null = null, requested = false
  return function refresh(): Promise<void> {
    requested = true
    if (pending) return pending
    pending = (async () => {
      while (requested) {
        requested = false
        const previousRead = isLoading()
        await load()
        if (previousRead) await load()
      }
    })().finally(() => { pending = null })
    return pending
  }
}
