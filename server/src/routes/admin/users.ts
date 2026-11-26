import { Router } from 'express'
import { db } from '../../db/index.js'
import { authMiddleware, AuthRequest } from '../../middleware/auth.js'
import { adminMiddleware } from '../../middleware/admin.js'
import { roundCredits, isCreditAmount } from '../../utils/credits.js'
import { pointsMaintenance } from '../../utils/pointsMaintenance.js'
import { hashPassword } from '../../utils/password.js'
import { generationFlags } from '../../db/generationPermissions.js'
export const adminUsersRouter = Router()

function parseFlag(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (value === 0 || value === 1) return value === 1
  return null
}

adminUsersRouter.use(authMiddleware, adminMiddleware)

// List users: search / status filter / sort / pagination
adminUsersRouter.get('/', (req: AuthRequest, res) => {
  const { search, status, sort, order } = req.query
  const page = Math.max(1, parseInt(String(req.query.page)) || 1)
  const pageSize = Math.min(1000, Math.max(1, parseInt(String(req.query.pageSize)) || 20))

  const conditions: string[] = []
  const params: unknown[] = []

  if (search) {
    conditions.push(`(u.username LIKE ? OR u.email LIKE ? OR u.nickname LIKE ? OR u.admin_note LIKE ?)`)
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`)
  }

  if (status) {
    conditions.push(`u.status = ?`)
    params.push(status)
  }

  const where = conditions.length > 0 ? ' WHERE ' + conditions.join(' AND ') : ''

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM users u${where}`).get(...params) as any
  ).c

  const listSql = `
    SELECT u.*,
      (SELECT COUNT(*) FROM generation_tasks WHERE user_id = u.id) AS submitted_count,
      (SELECT COUNT(*) FROM generation_tasks WHERE user_id = u.id AND status = 'completed') AS completed_count,
      (SELECT COUNT(*) FROM generation_tasks WHERE user_id = u.id AND status = 'failed') AS failed_count,
      (SELECT MAX(created_at) FROM generation_tasks WHERE user_id = u.id) AS last_submitted_at,
      COALESCE((SELECT SUM(amount) FROM points_transactions WHERE user_id = u.id AND reason = 'generation' AND amount < 0), 0) AS total_spent,
      COALESCE((SELECT SUM(amount) FROM points_transactions WHERE user_id = u.id AND reason = 'admin_recharge'), 0) AS total_recharged
    FROM users u${where}
  `

  // 排序：白名单校验，防止 SQL 注入
  const SORTABLE = new Set(['points', 'total_spent', 'total_recharged', 'last_login_at', 'last_active_at'])
  const sortField = typeof sort === 'string' && SORTABLE.has(sort) ? sort : null
  const sortOrder = order === 'asc' ? 'ASC' : 'DESC'
  const orderBy = sortField
    ? ` ORDER BY ${sortField} ${sortOrder}`
    : ' ORDER BY u.created_at DESC'

  const users = (db
    .prepare(listSql + orderBy + ' LIMIT ? OFFSET ?')
    .all(...params, pageSize, (page - 1) * pageSize) as any[])
    .map((row) => ({ ...row, ...generationFlags(row) }))

  res.json({ success: true, data: { list: users, total, page, pageSize } })
})

// Create user
adminUsersRouter.post('/', (req: AuthRequest, res) => {
  const { username, password } = req.body

  if (!username || !password) {
    res.status(400).json({ success: false, error: '请输入用户名和密码' })
    return
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
  if (existing) {
    res.status(409).json({ success: false, error: '用户名已存在' })
    return
  }

  let imageEnabled = true
  let videoEnabled = false
  if (req.body.image_enabled !== undefined) {
    const parsed = parseFlag(req.body.image_enabled)
    if (parsed === null) {
      res.status(400).json({ success: false, error: '图片权限值无效' })
      return
    }
    imageEnabled = parsed
  }
  if (req.body.video_enabled !== undefined) {
    const parsed = parseFlag(req.body.video_enabled)
    if (parsed === null) {
      res.status(400).json({ success: false, error: '视频权限值无效' })
      return
    }
    videoEnabled = parsed
  }

  const hash = hashPassword(password)
  const result = db.prepare(
    'INSERT INTO users (username, password_hash, role, image_enabled, video_enabled) VALUES (?, ?, ?, ?, ?)'
  ).run(username, hash, 'user', imageEnabled ? 1 : 0, videoEnabled ? 1 : 0)

  res.json({
    success: true,
    data: { id: result.lastInsertRowid, username, image_enabled: imageEnabled, video_enabled: videoEnabled, sunburst_enabled: false },
  })
})

// Edit user (status / role / admin note)
adminUsersRouter.put('/:id', (req: AuthRequest, res) => {
  const { status, role, note, image_enabled, video_enabled, sunburst_enabled } = req.body
  const userId = req.params.id

  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId) as any
  if (!user) {
    res.status(404).json({ success: false, error: '用户不存在' })
    return
  }

  const updates: string[] = []
  const params: unknown[] = []

  if (status !== undefined) {
    if (!['active', 'disabled'].includes(status)) {
      res.status(400).json({ success: false, error: '状态值无效' })
      return
    }
    updates.push('status = ?')
    params.push(status)
  }

  if (role !== undefined) {
    if (!['admin', 'user'].includes(role)) {
      res.status(400).json({ success: false, error: '角色值无效' })
      return
    }
    updates.push('role = ?')
    params.push(role)
  }

  if (image_enabled !== undefined) {
    const parsed = parseFlag(image_enabled)
    if (parsed === null) {
      res.status(400).json({ success: false, error: '图片权限值无效' })
      return
    }
    updates.push('image_enabled = ?')
    params.push(parsed ? 1 : 0)
  }

  if (video_enabled !== undefined) {
    const parsed = parseFlag(video_enabled)
    if (parsed === null) {
      res.status(400).json({ success: false, error: '视频权限值无效' })
      return
    }
    updates.push('video_enabled = ?')
    params.push(parsed ? 1 : 0)
  }

  if (sunburst_enabled !== undefined) {
    const parsed = parseFlag(sunburst_enabled)
    if (parsed === null) {
      res.status(400).json({ success: false, error: 'Sunburst 权限值无效' })
      return
    }
    updates.push('sunburst_enabled = ?')
    params.push(parsed ? 1 : 0)
  }

  if (note !== undefined) {
    if (typeof note !== 'string' || note.trim().length > 500) {
      res.status(400).json({ success: false, error: '备注最长 500 字' })
      return
    }
    const trimmed = note.trim()
    updates.push('admin_note = ?')
    params.push(trimmed === '' ? null : trimmed)
  }

  if (updates.length > 0) {
    updates.push('updated_at = CURRENT_TIMESTAMP')
    params.push(userId)
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params)
  }

  res.json({ success: true })
})

// 管理员人工充值和扣减，余额变更与流水原子提交。
adminUsersRouter.post('/:id/points', pointsMaintenance, (req: AuthRequest, res) => {
  const { amount, note = '' } = req.body || {}
  if (!isCreditAmount(amount) || amount === 0 || typeof note !== 'string' || note.length > 500) {
    res.status(400).json({ success: false, error: '请输入非零、最多两位小数的积分，备注不超过 500 字' }); return
  }
  try {
    const balance = db.transaction(() => {
      const user = db.prepare('SELECT points FROM users WHERE id = ?').get(req.params.id) as { points: number } | undefined
      if (!user) throw Object.assign(new Error('用户不存在'), { status: 404 })
      const next = roundCredits(Number(user.points) + amount)
      if (!isCreditAmount(next) || next < 0) throw Object.assign(new Error('扣减后余额不能为负数'), { status: 400 })
      db.prepare('UPDATE users SET points = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(next, req.params.id)
      db.prepare(`INSERT INTO points_transactions (user_id, amount, balance_after, reason, operator_id, note)
        VALUES (?, ?, ?, ?, ?, ?)`).run(req.params.id, amount, next, amount > 0 ? 'admin_recharge' : 'admin_deduct', req.user!.userId, note.trim())
      return next
    })()
    res.json({ success: true, data: { balance } })
  } catch (error: any) {
    if (!error.status) throw error
    res.status(error.status).json({ success: false, error: error.message })
  }
})

// Enable/disable user
adminUsersRouter.patch('/:id/status', (req: AuthRequest, res) => {
  const { status } = req.body
  if (!['active', 'disabled'].includes(status)) {
    res.status(400).json({ success: false, error: '状态值无效' })
    return
  }

  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id) as any
  if (!user) {
    res.status(404).json({ success: false, error: '用户不存在' })
    return
  }

  db.prepare(
    'UPDATE users SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(status, req.params.id)

  res.json({ success: true })
})
