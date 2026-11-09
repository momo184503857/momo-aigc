import type Database from 'better-sqlite3'
import { db } from '../db/index.js'

export const USER_ACTIVITY_INTERVAL_MS = 5 * 60 * 1000
const MAX_CACHED_USERS = 10_000

export function initUserActivitySchema(database: Database.Database): void {
  const columns = database.prepare('PRAGMA table_info(users)').all() as { name: string }[]
  if (!columns.some(column => column.name === 'last_active_at')) {
    database.exec('ALTER TABLE users ADD COLUMN last_active_at TIMESTAMP NULL')
  }
}

function timestamp(value: string | null): number {
  if (!value) return NaN
  const normalized = value.replace(' ', 'T')
  return Date.parse(/Z$|[+-]\d{2}:\d{2}$/i.test(normalized) ? normalized : normalized + 'Z')
}

/** 进程内节流避免重复查库，条件 UPDATE 防止跨进程或重启后重复写入。 */
export function createUserActivityRecorder(database: Database.Database, now = Date.now) {
  const nextWriteAt = new Map<number, number>()
  // 启动时先加载路由再迁移数据库，因此延迟 prepare。
  let find: Database.Statement | undefined
  let update: Database.Statement | undefined
  function cache(userId: number, due: number) {
    nextWriteAt.delete(userId)
    if (nextWriteAt.size >= MAX_CACHED_USERS) nextWriteAt.delete(nextWriteAt.keys().next().value!)
    nextWriteAt.set(userId, due)
  }
  return (userId: number): void => {
    const current = now()
    if (current < (nextWriteAt.get(userId) ?? 0)) return
    try {
      find ??= database.prepare(`SELECT last_active_at FROM users WHERE id = ? AND status = 'active'`)
      const user = find.get(userId) as { last_active_at: string | null } | undefined
      if (!user) { nextWriteAt.delete(userId); return }
      const due = timestamp(user.last_active_at) + USER_ACTIVITY_INTERVAL_MS
      if (current < due) { cache(userId, due); return }

      update ??= database.prepare(`UPDATE users SET last_active_at = strftime('%Y-%m-%d %H:%M:%f', @at)
        WHERE id = @userId AND status = 'active'
          AND (last_active_at IS NULL OR julianday(last_active_at) <= julianday(@at, '-5 minutes'))`)
      const result = update.run({ userId, at: new Date(current).toISOString() })
      if (result.changes) cache(userId, current + USER_ACTIVITY_INTERVAL_MS)
      else {
        const latest = find.get(userId) as { last_active_at: string | null } | undefined
        if (latest?.last_active_at) cache(userId, timestamp(latest.last_active_at) + USER_ACTIVITY_INTERVAL_MS)
      }
    } catch {
      // 记录失败不影响登录或业务响应，短暂退避避免日志和数据库重试风暴。
      cache(userId, current + 30_000)
      console.warn('[user-activity] 活跃时间记录失败，将稍后重试')
    }
  }
}

export const recordUserActivity = createUserActivityRecorder(db)
