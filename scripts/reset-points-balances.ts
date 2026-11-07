/** 默认只读预览；--apply 要求维护标记且自动创建完整 SQLite 备份。 */
import Database from 'better-sqlite3'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { previewPointsReset, applyPointsReset } from '../server/src/utils/pointsReset.js'
const args = process.argv.slice(2)
const dbFlag = args.indexOf('--db')
if (dbFlag < 0 || !args[dbFlag + 1]) throw new Error('用法：npm run points:reset -- --db /绝对路径/momo.db [--apply]')
const dbPath = path.resolve(args[dbFlag + 1]!)
if (!existsSync(dbPath)) throw new Error('数据库文件不存在')
const apply = args.includes('--apply')
const db = new Database(dbPath, { readonly: !apply, fileMustExist: true })
try {
  const preview = previewPointsReset(db)
  if (!apply || preview.alreadyApplied) console.log(JSON.stringify({ mode: 'preview', ...preview }, null, 2))
  else {
    const flag = db.prepare("SELECT value FROM system_config WHERE key = 'points_billing_maintenance'").get() as { value: string } | undefined
    if (flag?.value !== '1' || preview.activeTasks !== 0) throw new Error('必须先开启维护标记并等全部任务结束；未执行清零')
    const backup = `${dbPath}.before-points-reset-${new Date().toISOString().replace(/[:.]/g, '-')}.db`
    await db.backup(backup)
    console.log(JSON.stringify({ mode: 'apply', backup, ...applyPointsReset(db) }, null, 2))
  }
} finally { db.close() }
