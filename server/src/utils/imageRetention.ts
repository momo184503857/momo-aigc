import type Database from 'better-sqlite3'
import type { StorageConfig } from './storageConfig.js'
import { ImageReferenceGate } from './imageReferenceGate.js'
import { initImageRetentionSchema } from './imageRetentionSchema.js'

export const IMAGE_RETENTION_MS = 15 * 24 * 60 * 60 * 1000
export const IMAGE_RETENTION_BATCH = 200
export function isManagedGenerationKey(key: string) {
  return /^(inputs|results)\/[1-9]\d*\/20\d{2}\/(0[1-9]|1[0-2])\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,64}$/i.test(key)
}
export interface RetainedImage {
  id: string; url: string; storage_mode: 'direct' | 'oss'; bucket: string; endpoint: string
  object_key: string; scope: string; stored_at: number; last_used_at: number | null
  expires_at: number; size_bytes: number; permanent: number; status: string
}
export interface InventoryImage { url: string; storedAt: number; size: number }
export interface RetentionIO {
  inventory(): AsyncIterable<InventoryImage>
  remove(asset: RetainedImage): Promise<number>
}
export class ImageExpiredError extends Error {
  readonly status = 410
  constructor() { super('图片已过期并清理，请重新上传参考图') }
}

export function identifyImage(value: string, cfg: StorageConfig): Omit<RetainedImage, 'stored_at' | 'last_used_at' | 'expires_at' | 'size_bytes' | 'permanent' | 'status'> | undefined {
  let key: string, mode: 'direct' | 'oss', bucket: string, endpoint: string
  try {
    if (value.startsWith('/api/files/')) {
      key = decodeURIComponent(value.slice('/api/files/'.length).split(/[?#]/)[0]); mode = 'direct'; bucket = 'local'; endpoint = ''
    } else {
      const url = new URL(value)
      if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== `${cfg.oss.bucket}.${cfg.oss.endpoint}` || url.port || url.username || url.password) return
      key = decodeURIComponent(url.pathname.slice(1)); mode = 'oss'; bucket = cfg.oss.bucket; endpoint = cfg.oss.endpoint
    }
    const parts = key.split('/')
    if (!['inputs', 'results', 'templates', 'materials'].includes(parts[0]) || parts.length < 2 ||
        parts.some(p => !p || p.startsWith('.') || /[\\\x00-\x1f\x7f:%?#]/.test(p))) return
    const canonical = mode === 'direct' ? `/api/files/${key}` : `https://${bucket}.${endpoint}/${key}`
    return { id: `${mode}:${bucket}:${endpoint}:${key}`, url: canonical, storage_mode: mode, bucket, endpoint, object_key: key, scope: parts[0] }
  } catch { return }
}

/** Extract bounded URLs/keys without parsing historic embedded Base64 blobs. */
export function imageUrls(value: unknown, cfg: StorageConfig): string[] {
  const found = new Set<string>()
  const visit = (v: unknown) => {
    if (typeof v === 'string') {
      if (!/inputs|results|templates|materials/.test(v)) return
      const text = v.replace(/\\+\//g, '/')
      if (identifyImage(text, cfg)) found.add(text)
      for (const m of text.matchAll(/https?:\/\/[^\s"'<>\\\[\]{}]+|\/api\/files\/[^\s"'<>\\\[\]{}]+/g)) {
        if (identifyImage(m[0], cfg)) found.add(m[0])
      }
      if (/^(inputs|results|templates|materials)\//.test(text) && !/\s/.test(text)) {
        found.add(`/api/files/${text}`)
        if (cfg.oss.bucket && cfg.oss.endpoint) found.add(`https://${cfg.oss.bucket}.${cfg.oss.endpoint}/${text}`)
      }
    } else if (Array.isArray(v)) v.forEach(visit)
    else if (v && typeof v === 'object') Object.values(v).forEach(visit)
  }
  visit(value)
  return [...found]
}

export function createImageRetention(opts: { db: Database.Database; config: () => StorageConfig; io: RetentionIO; gate?: ImageReferenceGate; now?: () => number }) {
  const { db, io } = opts
  const now = opts.now ?? Date.now
  const gate = opts.gate ?? new ImageReferenceGate()
  initImageRetentionSchema(db)
  let running = false
  const find = db.prepare('SELECT * FROM image_retention_assets WHERE id = ?')
  function identify(url: string) { return identifyImage(url, opts.config()) }
  function asset(url: string): RetainedImage | undefined {
    const key = identify(url)
    if (key) return find.get(key.id) as RetainedImage | undefined
    // Tombstones from a previous bucket must survive a storage-mode/config switch.
    try {
      const parsed = new URL(url)
      if (!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port) return
      const canonical = `https://${parsed.hostname}${decodeURIComponent(parsed.pathname)}`
      return db.prepare('SELECT * FROM image_retention_assets WHERE url=?').get(canonical) as RetainedImage | undefined
    } catch { return }
  }
  function assertAvailable(urls: string[]) {
    for (const url of urls) {
      const state = asset(url)?.status
      if (state === 'deleted') throw new ImageExpiredError()
      if (state === 'deleting') throw Object.assign(new Error('图片清理处理中，请稍后重试或重新上传'), { status: 409 })
    }
  }
  function remember(url: string, options: { storedAt?: number; size?: number; historical?: boolean; permanent?: boolean; pending?: boolean } = {}) {
    const key = identify(url)
    if (!key) return
    const existing = find.get(key.id) as RetainedImage | undefined
    // Tombstones are durable: inventory/reimport must never resurrect a URL.
    if (existing && existing.status !== 'active') { assertAvailable([url]); return }
    const storedAt = options.storedAt ?? now()
    const expiry = Math.max(storedAt, options.historical ? now() : 0) + IMAGE_RETENTION_MS
    db.prepare(`INSERT INTO image_retention_assets
      (id,url,storage_mode,bucket,endpoint,object_key,scope,stored_at,expires_at,size_bytes,permanent,upload_pending)
      VALUES (@id,@url,@storage_mode,@bucket,@endpoint,@object_key,@scope,@storedAt,@expiry,@size,@permanent,@pending)
      ON CONFLICT(id) DO UPDATE SET permanent=MAX(permanent,excluded.permanent),
        size_bytes=MAX(size_bytes,excluded.size_bytes),
        expires_at=CASE WHEN excluded.stored_at > stored_at THEN MAX(expires_at,excluded.stored_at+@duration) ELSE expires_at END,
        stored_at=MAX(stored_at,excluded.stored_at)`)
      .run({ ...key, storedAt, expiry, size: Number.isFinite(options.size) ? Math.max(0,options.size!) : 0, pending: Number(options.pending || false), permanent: Number(options.permanent || key.scope === 'templates'), duration: IMAGE_RETENTION_MS })
  }
  function confirmUpload(url: string) {
    assertAvailable([url])
    const key = identify(url)
    if (key) db.prepare('UPDATE image_retention_assets SET upload_pending=0,stored_at=?,expires_at=MAX(expires_at,?) WHERE id=? AND upload_pending=1').run(now(),now()+IMAGE_RETENTION_MS,key.id)
  }
  function makePermanent(url: string) {
    const old = asset(url)
    remember(url, { storedAt: old?.stored_at ?? now(), permanent: true })
  }
  function touch(urls: string[]) {
    assertAvailable(urls)
    for (const url of new Set(urls)) {
      if (!asset(url)) remember(url)
      const key = asset(url) ?? identify(url)
      if (key) db.prepare(`UPDATE image_retention_assets SET last_used_at=?, expires_at=MAX(expires_at,?) WHERE id=? AND status='active'`).run(now(), now() + IMAGE_RETENTION_MS, key.id)
    }
  }
  const tableExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
  function protection() {
    const protectedIds = new Set<string>(), permanent = new Set<string>()
    const sources: Array<[string, string?]> = [
      ['template_images'], ['buyer_show_materials', "status != 'deleted'"], ['canvas_projects'], ['canvas_assets'],
      ['design_projects'], ['design_messages'], ['system_config'], ['works'], ['prompt_cards'], ['prompt_cases'],
      ['sg_themes'], ['sg_personas'], ['sg_suites'],
      ['generation_tasks', "status NOT IN ('completed','failed','cancelled','canceled')"],
    ]
    for (const [table, where] of sources) {
      if (!tableExists.get(table)) continue
      const columns = (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string; type: string }>)
        .filter(c => /TEXT|CHAR|JSON/i.test(c.type) && (table !== 'generation_tasks' || ['input_image_urls','supplementary_images','result_image_urls'].includes(c.name)))
      if (!columns.length) continue
      const sql = `SELECT ${columns.map(c => `"${c.name}"`).join(',')} FROM "${table}"${where ? ` WHERE ${where}` : ''}`
      for (const row of db.prepare(sql).iterate() as Iterable<Record<string, unknown>>) {
        for (const [column, value] of Object.entries(row)) {
          if (['workflow_data','canvas_data','attachments','actions'].includes(column) && typeof value === 'string' && value.trim()) {
            try { JSON.parse(value) } catch { throw new Error(`引用数据格式异常：${table}.${column}，跳过本轮清理`) }
          }
        }
        for (const url of imageUrls(row, opts.config())) {
          const key = identify(url)
          if (key) { protectedIds.add(key.id); if (table === 'template_images') permanent.add(key.id) }
        }
      }
    }
    // Once a URL has been a template it stays permanent, even after hard removal.
    for (const row of db.prepare('SELECT id FROM image_retention_assets WHERE permanent=1').iterate() as Iterable<{ id: string }>) protectedIds.add(row.id)
    return { protectedIds, permanent }
  }
  function decorateTask<T extends Record<string, any>>(row: T): T {
    const result: Record<string, any> = { ...row, cleanup_pending_count: 0 }
    for (const [field, count] of [['result_image_urls','expired_result_count'], ['input_image_urls','expired_input_count']] as const) {
      const urls = Array.isArray(row[field]) ? row[field] : []
      result[count] = urls.filter((url: string) => asset(url)?.status === 'deleted').length
      result.cleanup_pending_count += urls.filter((url: string) => asset(url)?.status === 'deleting').length
      result[field] = urls.filter((url: string) => !asset(url) || asset(url)?.status === 'active')
    }
    if (Array.isArray(row.supplementaryImages)) {
      result.supplementaryImages = row.supplementaryImages.filter((image: { url: string }) => {
        const state = asset(image.url)?.status
        if (!state || state === 'active') return true
        if (state === 'deleted') result.expired_input_count++
        else result.cleanup_pending_count++
        return false
      })
    }
    return result as T
  }
  function preview(limit = 100) {
    const { protectedIds } = protection()
    const due = (db.prepare(`SELECT * FROM image_retention_assets WHERE status IN ('active','deleting') AND permanent=0 AND scope IN ('inputs','results') AND expires_at<=? ORDER BY expires_at,id`).all(now()) as RetainedImage[])
      .filter(row => isManagedGenerationKey(row.object_key) && !protectedIds.has(row.id) && (row.storage_mode === 'direct' || (row.bucket === opts.config().oss.bucket && row.endpoint === opts.config().oss.endpoint)))
    return { count: due.length, bytes: due.reduce((n, row) => n + row.size_bytes, 0), objects: due.slice(0, limit) }
  }
  async function run() {
    if (running) return { skipped: 'already_running' }
    running = true
    const started = now()
    const runId = Number(db.prepare('INSERT INTO image_retention_runs(started_at) VALUES (?)').run(started).lastInsertRowid)
    const summary = { inventoried: 0, deleted: 0, bytes: 0, protected: 0, failed: 0, busy: false, error: '' }
    try {
      let pending: InventoryImage[] = []
      const ingest = db.transaction((entries: InventoryImage[]) => {
        for (const entry of entries) {
          const key = identify(entry.url)
          if (!key || !isManagedGenerationKey(key.object_key)) continue
          const known = asset(entry.url)
          if (known && known.status !== 'active') continue
          remember(entry.url, { storedAt: entry.storedAt, size: entry.size, historical: true })
          summary.inventoried++
        }
      })
      for await (const entry of io.inventory()) {
        pending.push(entry)
        if (pending.length >= 100) {
          ingest(pending); pending = []
          await new Promise<void>(resolve => setImmediate(resolve))
        }
      }
      if (pending.length) ingest(pending)
      const initialProtection = protection()
      db.transaction(() => { for (const id of initialProtection.permanent) db.prepare('UPDATE image_retention_assets SET permanent=1 WHERE id=? AND permanent=0').run(id) })()
      let processed = 0
      // Snapshot only IDs, then re-read every asset and live references under the gate.
      const due = db.prepare(`SELECT id FROM image_retention_assets WHERE status IN ('active','deleting') AND permanent=0 AND scope IN ('inputs','results') AND expires_at<=? ORDER BY expires_at,id`).all(now()) as Array<{ id: string }>
      for (let i = 0; i < due.length && processed < IMAGE_RETENTION_BATCH; i += 8) {
        const release = gate.tryCleanup()
        if (!release) { summary.busy = true; break }
        try {
          const { protectedIds, permanent } = protection()
          db.transaction(() => { for (const id of permanent) db.prepare('UPDATE image_retention_assets SET permanent=1 WHERE id=? AND permanent=0').run(id) })()
          const eligible: RetainedImage[] = []
          for (const { id } of due.slice(i, i + 8)) {
            const row = find.get(id) as RetainedImage
            if (!isManagedGenerationKey(row.object_key)) continue
            if (row.storage_mode === 'oss' && (row.bucket !== opts.config().oss.bucket || row.endpoint !== opts.config().oss.endpoint)) continue
            if (row.permanent || protectedIds.has(id)) { summary.protected++; continue }
            if (!['active','deleting'].includes(row.status) || row.expires_at > now() || !['inputs','results'].includes(row.scope) || row.object_key.startsWith('templates/')) continue
            if (processed + eligible.length < IMAGE_RETENTION_BATCH) eligible.push(row)
          }
          await Promise.all(eligible.map(async row => {
            processed++
            db.prepare("UPDATE image_retention_assets SET status='deleting' WHERE id=?").run(row.id)
            try {
              const bytes = await io.remove(row)
              db.prepare(`UPDATE image_retention_assets SET status='deleted',deleted_at=?,last_error='',delete_attempts=delete_attempts+1 WHERE id=?`).run(now(), row.id)
              summary.deleted++; summary.bytes += bytes
            } catch (error) {
              // Keep the durable claim: an uncertain DELETE must not allow old URLs to be reused. Retry next hour, including after a restart.
              const message = error instanceof Error ? error.message : 'delete failed'
              db.prepare('UPDATE image_retention_assets SET last_error=?,delete_attempts=delete_attempts+1 WHERE id=?').run(message.slice(0, 300), row.id)
              summary.failed++
            }
          }))
        } finally { release() }
        await new Promise<void>(resolve => setImmediate(resolve))
      }
    } catch (error) {
      summary.error = error instanceof Error ? error.message : 'retention scan failed'
    } finally {
      db.prepare('UPDATE image_retention_runs SET finished_at=?,summary=? WHERE id=?').run(now(), JSON.stringify(summary), runId)
      db.prepare('DELETE FROM image_retention_runs WHERE id NOT IN (SELECT id FROM image_retention_runs ORDER BY id DESC LIMIT 50)').run()
      running = false
    }
    return summary
  }
  function status() {
    return { days: 15, intervalHours: 1, batchLimit: IMAGE_RETENTION_BATCH, running,
      assets: db.prepare('SELECT status,permanent,COUNT(*) AS count,SUM(size_bytes) AS bytes FROM image_retention_assets GROUP BY status,permanent').all(),
      recentRuns: db.prepare('SELECT * FROM image_retention_runs ORDER BY id DESC LIMIT 10').all() }
  }
  return { remember, confirmUpload, makePermanent, touch, assertAvailable, asset, identify, protection, decorateTask, preview, run, status, gate }
}
export type ImageRetention = ReturnType<typeof createImageRetention>
