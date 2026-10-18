import type { RequestHandler } from 'express'
import { db } from '../db/index.js'
import { getStorageConfig } from './storageConfig.js'
import { UPLOADS_ROOT, THUMBNAILS_ROOT } from './storagePaths.js'
import { createRetentionStorage } from './retentionStorage.js'
import { createImageRetention, imageUrls, type ImageRetention } from './imageRetention.js'
import { imageReferenceGate } from './imageReferenceGate.js'

let instance: ImageRetention | undefined
export function imageRetention() {
  return instance ??= createImageRetention({ db, config: getStorageConfig, io: createRetentionStorage(getStorageConfig, UPLOADS_ROOT, THUMBNAILS_ROOT), gate: imageReferenceGate })
}
export const imageReferenceMiddleware: RequestHandler = async (req, res, next) => {
  const release = await imageReferenceGate.enter()
  res.once('finish', release); res.once('close', release)
  try {
    if (['POST','PUT','PATCH'].includes(req.method)) imageRetention().assertAvailable(imageUrls(req.body, getStorageConfig()))
    let file = req.path.startsWith('/files/') ? req.path.slice('/files/'.length) : undefined
    if (req.path.startsWith('/thumbnails/v1/')) file = req.path.slice('/thumbnails/v1/'.length)
    if (file) imageRetention().assertAvailable([`/api/files/${file}`])
    next()
  } catch (error) { res.status((error as { status?: number }).status || 500).json({ success: false, error: (error as Error).message }) }
}
let schedulerStatus = { enabled: false, nextRunAt: null as number | null, reason: 'not started' }
export function imageRetentionSchedulerStatus() { return { ...schedulerStatus } }
export function startImageRetentionScheduler() {
  // Process-local reference coordination must never silently run in cluster mode.
  const enabled = process.env.exec_mode !== 'cluster_mode' && (!process.env.NODE_APP_INSTANCE || process.env.NODE_APP_INSTANCE === '0')
  let stopping = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: Promise<void> | undefined
  schedulerStatus = { enabled, nextRunAt: null, reason: enabled ? '' : 'cluster mode requires cross-process coordination' }
  const schedule = (delay: number) => {
    if (stopping || !enabled) return
    schedulerStatus.nextRunAt = Date.now() + delay
    timer = setTimeout(() => { current = tick() }, delay)
    timer.unref()
  }
  const tick = async () => {
    if (stopping || !enabled) return
    schedulerStatus.nextRunAt = null
    let delay = 60 * 60 * 1000
    try {
      const summary = await imageRetention().run()
      console.log('[image-retention]', JSON.stringify(summary))
      if ('busy' in summary && (summary.busy || summary.deleted >= 200)) delay = 60_000
      if ('error' in summary && summary.error) delay = 15 * 60 * 1000
    } catch (error) {
      console.error('[image-retention]', (error as Error).message)
      delay = 15 * 60 * 1000
    } finally { schedule(delay) }
  }
  schedule(30_000)
  console.log(`[image-retention] ${enabled ? 'enabled' : 'disabled in cluster mode'}; days=15; interval=1h; batch=200`)
  return async () => { stopping = true; schedulerStatus.enabled = false; schedulerStatus.nextRunAt = null; if (timer) clearTimeout(timer); await current }
}
