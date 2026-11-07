import type Database from 'better-sqlite3'
export const POINTS_RESET_MARKER = 'points_restore_balance_reset_v1'
export function previewPointsReset(db: Database.Database) {
  const done = db.prepare('SELECT value FROM system_config WHERE key = ?').get(POINTS_RESET_MARKER) as { value: string } | undefined
  const rows = db.prepare('SELECT id, points FROM users WHERE points <> 0 ORDER BY id').all() as Array<{ id: number; points: number }>
  const active = db.prepare("SELECT COUNT(*) AS n FROM generation_tasks WHERE status NOT IN ('completed', 'failed')").get() as { n: number }
  return { alreadyApplied: done?.value === 'done', affectedUsers: rows.length,
    totalBalance: Math.round(rows.reduce((n, u) => n + u.points, 0) * 100) / 100, activeTasks: active.n }
}
/** 只能由独立运维脚本调用，绝不挂进启动迁移。 */
export function applyPointsReset(db: Database.Database) {
  return db.transaction(() => {
    const preview = previewPointsReset(db)
    if (preview.alreadyApplied) return { ...preview, changed: 0 }
    const flag = db.prepare("SELECT value FROM system_config WHERE key = 'points_billing_maintenance'").get() as { value: string } | undefined
    if (flag?.value !== '1') throw new Error('请先暂停生图提交和积分调账：points_billing_maintenance=1')
    if (preview.activeTasks !== 0) throw new Error(`还有 ${preview.activeTasks} 个未结束任务，拒绝清零`)
    const users = db.prepare('SELECT id, points FROM users WHERE points <> 0').all() as Array<{ id: number; points: number }>
    const log = db.prepare(`INSERT INTO points_transactions (user_id, amount, balance_after, reason, reference_type, note)
      VALUES (?, ?, 0, 'balance_reset', 'points_migration', '恢复平台积分制：历史余额清零，1 积分＝1 元')`)
    for (const user of users) {
      log.run(user.id, -user.points)
      db.prepare('UPDATE users SET points = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(user.id)
    }
    db.prepare('INSERT INTO system_config (key, value) VALUES (?, ?)').run(POINTS_RESET_MARKER, 'done')
    return { ...preview, changed: users.length }
  })()
}
