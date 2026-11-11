/**
 * 把已完成任务里仍指向第三方的结果图转存到本站存储。
 * 默认只打印任务号和张数，不打印地址、查询串或密钥。加 --apply 才下载并改库。
 *
 * 2026-11-11 神秘模型 3 的三条任务不必重新生成，修好后任务列表缩略图会用本站地址：
 *   npx tsx scripts/reimport-upstream-results.ts --apply \
 *     --task gen-20261111147577 \
 *     --task gen-20261111145608 \
 *     --task gen-20261111144249
 *
 * 不带 --task 时扫描全部已完成任务。先不加 --apply 看数量。
 * 数据库用 MOMO_DB_PATH 或 DB_PATH，默认 server/data/momo.db。
 * 存储模式、bucket 和转存 Worker 读当前 system_config，与线上生图转存同一条路径。
 */
import path from 'node:path'

const dbArg = process.argv.find((arg, index) => process.argv[index - 1] === '--db')
const dbPath = process.env.DB_PATH || dbArg
if (dbPath) process.env.MOMO_DB_PATH = path.resolve(dbPath)

const apply = process.argv.includes('--apply')
const taskNos = process.argv.flatMap((arg, index) => (
  process.argv[index - 1] === '--task' ? [arg] : []
))

function safeError(error: unknown): string {
  return String((error as { message?: unknown })?.message || error || '转存失败')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .slice(0, 300)
}

function parseUrls(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string')
  if (typeof value !== 'string' || !value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

const { config } = await import('../server/src/config.js')
const { db } = await import('../server/src/db/index.js')
const { importResultFromUrl, isSiteStorageUrl } = await import('../server/src/utils/storage.js')

const placeholders = taskNos.map(() => '?').join(', ')
const rows = db.prepare(`
  SELECT id, task_no, user_id, result_image_urls
  FROM generation_tasks
  WHERE status = 'completed'
    ${taskNos.length ? `AND task_no IN (${placeholders})` : ''}
`).all(...taskNos) as Array<{ id: number; task_no: string; user_id: number; result_image_urls: string | null }>

const pending = rows.flatMap((row) => {
  const urls = parseUrls(row.result_image_urls)
  const foreign = urls.filter((url) => url.trim() && !isSiteStorageUrl(url))
  return foreign.length ? [{ ...row, urls, foreign }] : []
})

console.log(`待转存任务 ${pending.length} 个，图片 ${pending.reduce((sum, row) => sum + row.foreign.length, 0)} 张${apply ? '' : '（试运行，加 --apply 执行）'}`)
for (const row of pending) console.log(`  ${row.task_no}  ${row.foreign.length} 张`)
if (taskNos.length) {
  const found = new Set(rows.map((row) => row.task_no))
  for (const taskNo of taskNos) {
    if (!found.has(taskNo)) console.log(`  ${taskNo}  没有找到已完成任务`)
  }
}
if (!apply || pending.length === 0) {
  db.close()
  process.exit(0)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupPath = `${config.dbPath}.bak-reimport-${stamp}`
db.prepare('VACUUM INTO ?').run(backupPath)
console.log(`库备份：${backupPath}`)

const update = db.prepare(`
  UPDATE generation_tasks
  SET result_image_urls = ?, error_message = '', updated_at = CURRENT_TIMESTAMP
  WHERE id = ? AND status = 'completed'
`)
let fixed = 0
let failed = 0
for (const row of pending) {
  try {
    const imported: string[] = []
    for (const url of row.foreign) {
      const stored = await importResultFromUrl({ userId: row.user_id, taskNo: row.task_no, sourceUrl: url })
      if (!isSiteStorageUrl(stored.url)) throw new Error('转存结果不是本站地址')
      imported.push(stored.url)
    }
    let cursor = 0
    const next = row.urls.map((url) => (isSiteStorageUrl(url) ? url : imported[cursor++]))
    const changed = update.run(JSON.stringify(next), row.id).changes
    if (changed !== 1) throw new Error('任务状态已变化，未写入')
    fixed += 1
    console.log(`  ${row.task_no}  已写入本站存储`)
  } catch (error) {
    failed += 1
    console.log(`  ${row.task_no}  转存失败（${safeError(error)}）`)
  }
}
console.log(`完成：成功 ${fixed} 个，失败 ${failed} 个。失败的任务仍保留原地址，可再跑一次。`)
db.close()
if (failed > 0) process.exit(1)
