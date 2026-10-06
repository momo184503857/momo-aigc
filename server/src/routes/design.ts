import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { getStorageConfig } from '../utils/storageConfig.js'
import { diagnosticFetch as fetch } from '../utils/diagnostics.js'

/**
 * AI 设计画布（Lovart 式自由画布）项目与对话持久化。
 *
 * GET    /api/design/projects                 列表
 * POST   /api/design/projects                 新建
 * GET    /api/design/projects/:id             详情（含 canvas_data）
 * PUT    /api/design/projects/:id             局部更新（名称/画布/设置/封面）
 * DELETE /api/design/projects/:id             删除（连同对话）
 * POST   /api/design/projects/:id/duplicate   复制（不含对话）
 * GET    /api/design/projects/:id/messages    对话历史
 * GET    /api/design/image?url=               同源图片代理（仅本站 OSS bucket，供画布导出不被跨域污染）
 *
 * canvas_data 由前端整体序列化，服务端只做归属校验与透传；与节点式 canvas_projects 完全独立。
 */

export const designRouter = Router()

const MAX_CANVAS_BYTES = 8 * 1024 * 1024

// 图片代理放在鉴权之前：<img> 无法携带 Authorization 头。仅放行当前 bucket（本就公网可读），不构成开放代理。
designRouter.get('/image', async (req, res) => {
  const url = String(req.query.url || '')
  const cfg = getStorageConfig()
  const ossHost = cfg.oss.bucket && cfg.oss.endpoint ? `${cfg.oss.bucket}.${cfg.oss.endpoint}` : ''
  let parsed: URL
  try { parsed = new URL(url) } catch {
    res.status(400).json({ success: false, error: '无效的图片 URL' }); return
  }
  if (!ossHost || parsed.protocol !== 'https:' || parsed.hostname !== ossHost) {
    res.status(400).json({ success: false, error: '仅允许代理本站 OSS 图片' }); return
  }
  try {
    const resp = await fetch(parsed.toString(), { signal: AbortSignal.timeout(30000) })
    if (!resp.ok) { res.status(502).json({ success: false, error: `HTTP ${resp.status}` }); return }
    const buffer = Buffer.from(await resp.arrayBuffer())
    res.set('Content-Type', resp.headers.get('content-type') || 'image/png')
    // OSS 对象不可变（uuid 命名），可长缓存
    res.set('Cache-Control', 'public, max-age=31536000, immutable')
    res.send(buffer)
  } catch (err: any) {
    if (!res.headersSent) res.status(502).json({ success: false, error: '图片获取失败: ' + err.message })
  }
})

designRouter.use(authMiddleware)

const LIST_COLUMNS = 'id, name, thumbnail, element_count, created_at, updated_at'

function loadOwned(id: unknown, userId: number) {
  return db.prepare(`SELECT * FROM design_projects WHERE id = ? AND user_id = ?`).get(String(id), userId) as any
}

function parseProject(row: any) {
  if (!row) return row
  let settings: unknown = {}
  try { settings = JSON.parse(row.settings || '{}') } catch { /* keep default */ }
  return { ...row, settings }
}

designRouter.get('/projects', (req: AuthRequest, res) => {
  const rows = db.prepare(
    `SELECT ${LIST_COLUMNS} FROM design_projects WHERE user_id = ? ORDER BY updated_at DESC`
  ).all(req.user!.userId)
  res.json({ success: true, data: rows })
})

designRouter.post('/projects', (req: AuthRequest, res) => {
  const userId = req.user!.userId
  const name = String(req.body?.name || '').trim().slice(0, 100) || '未命名设计'
  const now = new Date().toISOString()
  const result = db.prepare(
    `INSERT INTO design_projects (user_id, name, canvas_data, settings, created_at, updated_at) VALUES (?, ?, '', '{}', ?, ?)`
  ).run(userId, name, now, now)
  res.json({ success: true, data: parseProject(loadOwned(result.lastInsertRowid, userId)) })
})

designRouter.get('/projects/:id', (req: AuthRequest, res) => {
  const row = loadOwned(req.params.id, req.user!.userId)
  if (!row) { res.status(404).json({ success: false, error: '项目不存在' }); return }
  res.json({ success: true, data: parseProject(row) })
})

designRouter.put('/projects/:id', (req: AuthRequest, res) => {
  const userId = req.user!.userId
  if (!loadOwned(req.params.id, userId)) { res.status(404).json({ success: false, error: '项目不存在' }); return }
  const { name, thumbnail, canvasData, settings, elementCount } = req.body || {}
  const sets: string[] = ['updated_at = ?']
  const values: unknown[] = [new Date().toISOString()]
  if (typeof name === 'string') {
    const trimmed = name.trim().slice(0, 100)
    if (!trimmed) { res.status(400).json({ success: false, error: '项目名称不能为空' }); return }
    sets.push('name = ?'); values.push(trimmed)
  }
  if (thumbnail === null || typeof thumbnail === 'string') { sets.push('thumbnail = ?'); values.push(thumbnail) }
  if (typeof canvasData === 'string') {
    if (Buffer.byteLength(canvasData) > MAX_CANVAS_BYTES) {
      res.status(413).json({ success: false, error: '画布数据过大，请删除部分元素后重试' }); return
    }
    sets.push('canvas_data = ?'); values.push(canvasData)
  }
  if (settings && typeof settings === 'object') { sets.push('settings = ?'); values.push(JSON.stringify(settings)) }
  if (Number.isFinite(Number(elementCount))) { sets.push('element_count = ?'); values.push(Math.max(0, Number(elementCount))) }
  values.push(req.params.id, userId)
  db.prepare(`UPDATE design_projects SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).run(...values)
  const updated = db.prepare(`SELECT ${LIST_COLUMNS} FROM design_projects WHERE id = ?`).get(req.params.id)
  res.json({ success: true, data: updated })
})

designRouter.delete('/projects/:id', (req: AuthRequest, res) => {
  const userId = req.user!.userId
  db.transaction(() => {
    db.prepare(`DELETE FROM design_messages WHERE project_id = ? AND user_id = ?`).run(req.params.id, userId)
    db.prepare(`DELETE FROM design_projects WHERE id = ? AND user_id = ?`).run(req.params.id, userId)
  })()
  res.json({ success: true })
})

designRouter.post('/projects/:id/duplicate', (req: AuthRequest, res) => {
  const userId = req.user!.userId
  const original = loadOwned(req.params.id, userId)
  if (!original) { res.status(404).json({ success: false, error: '项目不存在' }); return }
  const now = new Date().toISOString()
  const result = db.prepare(
    `INSERT INTO design_projects (user_id, name, thumbnail, canvas_data, settings, element_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(userId, `${original.name} (副本)`.slice(0, 100), original.thumbnail, original.canvas_data, original.settings, original.element_count, now, now)
  res.json({ success: true, data: db.prepare(`SELECT ${LIST_COLUMNS} FROM design_projects WHERE id = ?`).get(result.lastInsertRowid) })
})

designRouter.get('/projects/:id/messages', (req: AuthRequest, res) => {
  const userId = req.user!.userId
  if (!loadOwned(req.params.id, userId)) { res.status(404).json({ success: false, error: '项目不存在' }); return }
  const rows = db.prepare(
    `SELECT id, role, content, attachments, actions, created_at FROM design_messages
     WHERE project_id = ? AND user_id = ? ORDER BY id ASC LIMIT 500`
  ).all(req.params.id, userId) as any[]
  res.json({
    success: true,
    data: rows.map((r) => ({
      ...r,
      attachments: safeJson(r.attachments, []),
      actions: safeJson(r.actions, {}),
    })),
  })
})

// 前端执行完 Agent 动作后回写结果（任务号、生成图），供刷新后还原对话里的任务卡
designRouter.patch('/projects/:id/messages/:messageId', (req: AuthRequest, res) => {
  const userId = req.user!.userId
  const { actions } = req.body || {}
  if (!actions || typeof actions !== 'object') { res.status(400).json({ success: false, error: '缺少 actions' }); return }
  const result = db.prepare(
    `UPDATE design_messages SET actions = ? WHERE id = ? AND project_id = ? AND user_id = ?`
  ).run(JSON.stringify(actions), req.params.messageId, req.params.id, userId)
  if (result.changes === 0) { res.status(404).json({ success: false, error: '消息不存在' }); return }
  res.json({ success: true })
})

export function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback
  try { return JSON.parse(raw) as T } catch { return fallback }
}
