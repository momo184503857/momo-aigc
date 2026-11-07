import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { withPointsArchive } from '../utils/pointsArchive.js'

export const pointsRouter = Router()

// User: get own balance
pointsRouter.get('/me', authMiddleware, (req: AuthRequest, res) => {
  const user = db.prepare('SELECT id, points FROM users WHERE id = ?').get(req.user!.userId) as any
  if (!user) {
    res.status(404).json({ success: false, error: '用户不存在' })
    return
  }

  const stats = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN reason = 'generation' AND amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS total_spent,
      COALESCE(SUM(CASE WHEN reason = 'admin_recharge' THEN amount ELSE 0 END), 0) AS total_recharged
    FROM points_transactions WHERE user_id = ?
  `).get(req.user!.userId) as any
  // 净消耗：generation_tasks.points_cost（失败退款已清零），与每日趋势同口径
  const consumed = db.prepare(
    `SELECT COALESCE(SUM(points_cost), 0) AS total_consumed FROM generation_tasks WHERE user_id = ?`
  ).get(req.user!.userId) as any

  res.json(withPointsArchive({
    success: true,
    data: {
      balance: user.points,
      total_spent: stats.total_spent,
      total_recharged: stats.total_recharged,
      total_consumed: consumed.total_consumed,
    },
  }))
})

// User: get own transaction history
pointsRouter.get('/me/transactions', authMiddleware, (req: AuthRequest, res) => {
  const page = parseInt(req.query.page as string) || 1
  const pageSize = parseInt(req.query.pageSize as string) || 20

  const countRow = db.prepare(
    'SELECT COUNT(*) as total FROM points_transactions WHERE user_id = ?'
  ).get(req.user!.userId) as any

  const rows = db.prepare(`
    SELECT *
    FROM points_transactions
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).all(req.user!.userId, pageSize, (page - 1) * pageSize)

  res.json(withPointsArchive({
    success: true,
    data: {
      records: rows,
      total: countRow.total,
      page,
      pageSize,
    },
  }))
})
