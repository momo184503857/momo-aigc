import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { hashPassword, comparePassword } from '../utils/password.js'
import { sendCode, verifyCode, isEmail, type CodePurpose } from '../utils/email-code.js'
import { isThemeColor, normalizeThemeColor } from '../utils/appearance.js'
import {
  deleteRelayKey,
  normalizeCallMode,
  queryRelayBalance,
  readGenerationPrefs,
  saveRelayKey,
  setCallMode,
  testRelayKey,
} from '../utils/generationCallMode.js'

export const meRouter = Router()

meRouter.get('/', authMiddleware, (req: AuthRequest, res) => {
  const user = db.prepare('SELECT id, username, email, nickname, points, theme_color FROM users WHERE id = ?').get(req.user!.userId) as any
  res.json({
    success: true,
    data: {
      id: req.user!.userId,
      username: user?.username ?? req.user!.username,
      email: user?.email || '',
      nickname: user?.nickname || '',
      role: req.user!.role,
      points: user?.points ?? 0,
      theme_color: normalizeThemeColor(user?.theme_color),
      ...readGenerationPrefs(req.user!.userId),
    },
  })
})

meRouter.put('/generation-mode', authMiddleware, (req: AuthRequest, res) => {
  const mode = normalizeCallMode(req.body?.mode)
  if (!mode) {
    res.status(400).json({ success: false, error: '请选择本地直连或服务器中转' })
    return
  }
  res.json({ success: true, data: setCallMode(req.user!.userId, mode) })
})

function providerIdParam(raw: unknown): number | null {
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

function sendCallModeError(res: { status: (n: number) => { json: (v: unknown) => void } }, error: unknown) {
  const status = (error as { status?: number })?.status || 500
  const message = error instanceof Error ? error.message : '保存失败'
  res.status(status).json({ success: false, error: message })
}

meRouter.put('/relay-keys/:providerId', authMiddleware, (req: AuthRequest, res) => {
  const providerId = providerIdParam(req.params.providerId)
  if (!providerId) { res.status(400).json({ success: false, error: '渠道不存在' }); return }
  try {
    res.json({ success: true, data: saveRelayKey(req.user!.userId, providerId, String(req.body?.apiKey || '')) })
  } catch (error) {
    sendCallModeError(res, error)
  }
})

meRouter.delete('/relay-keys/:providerId', authMiddleware, (req: AuthRequest, res) => {
  const providerId = providerIdParam(req.params.providerId)
  if (!providerId) { res.status(400).json({ success: false, error: '渠道不存在' }); return }
  try {
    res.json({ success: true, data: deleteRelayKey(req.user!.userId, providerId) })
  } catch (error) {
    sendCallModeError(res, error)
  }
})

meRouter.post('/relay-keys/:providerId/test', authMiddleware, async (req: AuthRequest, res) => {
  const providerId = providerIdParam(req.params.providerId)
  if (!providerId) { res.status(400).json({ success: false, error: '渠道不存在' }); return }
  try {
    const draft = typeof req.body?.apiKey === 'string' ? req.body.apiKey : ''
    res.json({ success: true, data: await testRelayKey(req.user!.userId, providerId, draft) })
  } catch (error) {
    sendCallModeError(res, error)
  }
})

meRouter.get('/relay-keys/:providerId/balance', authMiddleware, async (req: AuthRequest, res) => {
  const providerId = providerIdParam(req.params.providerId)
  if (!providerId) { res.status(400).json({ success: false, error: '渠道不存在' }); return }
  try {
    res.json({ success: true, data: await queryRelayBalance(req.user!.userId, providerId) })
  } catch (error) {
    sendCallModeError(res, error)
  }
})

// 保存账号级外观偏好
meRouter.put('/appearance', authMiddleware, (req: AuthRequest, res) => {
  const { theme_color } = req.body
  if (!isThemeColor(theme_color)) {
    res.status(400).json({ success: false, error: '主题色不受支持' })
    return
  }
  db.prepare('UPDATE users SET theme_color = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(theme_color, req.user!.userId)
  res.json({ success: true, data: { theme_color } })
})

// 修改昵称
meRouter.put('/profile', authMiddleware, (req: AuthRequest, res) => {
  const { nickname } = req.body

  if (!nickname || typeof nickname !== 'string' || nickname.trim().length === 0) {
    res.status(400).json({ success: false, error: '请输入昵称' })
    return
  }
  if (nickname.length > 32) {
    res.status(400).json({ success: false, error: '昵称最多32个字符' })
    return
  }

  db.prepare('UPDATE users SET nickname = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(nickname.trim(), req.user!.userId)

  res.json({ success: true, data: { nickname: nickname.trim() } })
})

// 发送绑定邮箱验证码（已登录用户绑定/换绑邮箱）
meRouter.post('/send-bind-code', authMiddleware, async (req: AuthRequest, res) => {
  const { email } = req.body

  if (!email || !isEmail(email)) {
    res.status(400).json({ success: false, error: '邮箱格式不正确' })
    return
  }

  // 邮箱不能已被其他账号占用
  const owner = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined
  if (owner && owner.id !== req.user!.userId) {
    res.status(409).json({ success: false, error: '该邮箱已被其他账号绑定' })
    return
  }

  // 复用 sendCode 的防刷逻辑，purpose 用 register（语义=该邮箱可用）
  const result = await sendCode(email, 'register' as CodePurpose)
  if (!result.ok) {
    // register 语义下"邮箱已存在"已被上面拦截，这里主要是防刷 429
    res.status(result.status).json({ success: false, error: result.error })
    return
  }

  res.json({ success: true })
})

// 绑定/换绑邮箱
meRouter.put('/bind-email', authMiddleware, (req: AuthRequest, res) => {
  const { email, code } = req.body

  if (!email || !code) {
    res.status(400).json({ success: false, error: '请填写邮箱和验证码' })
    return
  }
  if (!isEmail(email)) {
    res.status(400).json({ success: false, error: '邮箱格式不正确' })
    return
  }

  // 校验验证码
  if (!verifyCode(email, code, 'register')) {
    res.status(400).json({ success: false, error: '验证码错误或已过期' })
    return
  }

  // 事务内原子操作：查重 + 更新，避免竞态导致重复绑定
  try {
    const ok = db.transaction(() => {
      const owner = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined
      if (owner && owner.id !== req.user!.userId) return false
      db.prepare('UPDATE users SET email = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(email, req.user!.userId)
      return true
    })()

    if (!ok) {
      res.status(409).json({ success: false, error: '该邮箱已被其他账号绑定' })
      return
    }
  } catch (err: any) {
    // 兜底：唯一索引冲突（极小竞态窗口）
    if (String(err?.message || '').includes('UNIQUE')) {
      res.status(409).json({ success: false, error: '该邮箱已被其他账号绑定' })
      return
    }
    throw err
  }

  res.json({ success: true, data: { email } })
})

// Change own password
meRouter.put('/password', authMiddleware, (req: AuthRequest, res) => {
  const { old_password, new_password } = req.body

  if (!old_password || !new_password) {
    res.status(400).json({ success: false, error: '请输入旧密码和新密码' })
    return
  }

  if (new_password.length < 6) {
    res.status(400).json({ success: false, error: '新密码至少6位' })
    return
  }

  const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user!.userId) as any
  if (!user) {
    res.status(404).json({ success: false, error: '用户不存在' })
    return
  }

  if (!comparePassword(old_password, user.password_hash)) {
    res.status(400).json({ success: false, error: '旧密码不正确' })
    return
  }

  const hash = hashPassword(new_password)
  db.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(hash, req.user!.userId)

  res.json({ success: true })
})
