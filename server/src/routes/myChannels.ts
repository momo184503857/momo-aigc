import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { findSecretField } from '../utils/noApiKey.js'
import { validateProviderBaseUrl } from '../utils/ssrf.js'

/**
 * 用户自建渠道配置壳。只存 name / base_url / adapter / 模型别名。
 * 请求体里出现 Key 字段直接拒绝，不写日志、不入库。
 */
export const myChannelsRouter = Router()
myChannelsRouter.use(authMiddleware)
myChannelsRouter.use((_req, res) => {
  res.status(403).json({ success: false, error: '自建渠道暂未开放，请在个人设置使用平台 ToAPIs。' })
})

const ADAPTERS = new Set(['toapis', 'openai_image'])

function rejectSecrets(body: unknown, res: { status: (n: number) => { json: (v: unknown) => void } }): boolean {
  const field = findSecretField(body)
  if (!field) return false
  res.status(400).json({ success: false, error: 'API Key 只能保存在浏览器本地，不能提交到服务器' })
  return true
}

function listForUser(userId: number) {
  const channels = db.prepare(`
    SELECT id, name, base_url, adapter, status, created_at, updated_at
    FROM user_channels WHERE user_id = ? ORDER BY id ASC
  `).all(userId) as any[]
  const models = db.prepare(`
    SELECT id, channel_id, model_id, display_name, logical_model_id
    FROM user_channel_models WHERE channel_id = ? ORDER BY id ASC
  `)
  return channels.map((channel) => ({
    id: channel.id,
    name: channel.name,
    baseUrl: channel.base_url,
    adapter: channel.adapter,
    status: channel.status,
    keyRef: `mine:${channel.id}`,
    models: (models.all(channel.id) as any[]).map((model) => ({
      id: model.id,
      channelRef: `mine-model:${model.id}`,
      upstreamModelId: model.model_id,
      displayName: model.display_name,
      logicalModelId: model.logical_model_id,
    })),
  }))
}

function parseModels(raw: unknown): Array<{ modelId: string; displayName: string; logicalModelId: number }> {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('请至少添加一个上游模型')
  if (raw.length > 20) throw new Error('单个渠道最多 20 个模型')
  return raw.map((item) => {
    const modelId = String(item?.upstreamModelId || item?.modelId || '').trim()
    const logicalModelId = Number(item?.logicalModelId)
    if (!modelId) throw new Error('请填写上游模型名')
    if (!Number.isInteger(logicalModelId) || logicalModelId <= 0) throw new Error('请选择要对应的站内模型')
    const logical = db.prepare(`SELECT id FROM ai_logical_models WHERE id = ? AND kind = 'image' AND status = 'active' AND deleted_at IS NULL`).get(logicalModelId)
    if (!logical) throw new Error('站内模型不存在或已停用')
    return {
      modelId,
      displayName: String(item?.displayName || '').trim(),
      logicalModelId,
    }
  })
}

myChannelsRouter.get('/', (req: AuthRequest, res) => {
  res.json({ success: true, data: listForUser(req.user!.userId) })
})

myChannelsRouter.post('/', async (req: AuthRequest, res) => {
  if (rejectSecrets(req.body, res)) return
  try {
    const name = String(req.body?.name || '').trim()
    const adapter = String(req.body?.adapter || '').trim()
    if (!name) { res.status(400).json({ success: false, error: '请填写渠道名称' }); return }
    if (!ADAPTERS.has(adapter)) { res.status(400).json({ success: false, error: '协议只支持 ToAPIs 或 OpenAI 兼容生图' }); return }
    const url = await validateProviderBaseUrl(String(req.body?.baseUrl || req.body?.base_url || ''))
    if (!url.ok) { res.status(400).json({ success: false, error: url.error }); return }
    const models = parseModels(req.body?.models)
    const id = db.transaction(() => {
      const created = db.prepare(`
        INSERT INTO user_channels (user_id, name, base_url, adapter, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `).run(req.user!.userId, name, url.normalized, adapter)
      const insertModel = db.prepare(`
        INSERT INTO user_channel_models (channel_id, model_id, display_name, logical_model_id, created_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      `)
      for (const model of models) insertModel.run(created.lastInsertRowid, model.modelId, model.displayName, model.logicalModelId)
      return Number(created.lastInsertRowid)
    })()
    const row = listForUser(req.user!.userId).find((item) => item.id === id)
    res.json({ success: true, data: row })
  } catch (error: any) {
    res.status(400).json({ success: false, error: error?.message || '保存失败' })
  }
})

myChannelsRouter.patch('/:id', async (req: AuthRequest, res) => {
  if (rejectSecrets(req.body, res)) return
  const id = Number(req.params.id)
  const existing = db.prepare(`SELECT * FROM user_channels WHERE id = ? AND user_id = ?`).get(id, req.user!.userId) as any
  if (!existing) { res.status(404).json({ success: false, error: '渠道不存在' }); return }
  try {
    const name = req.body?.name != null ? String(req.body.name).trim() : existing.name
    const adapter = req.body?.adapter != null ? String(req.body.adapter).trim() : existing.adapter
    if (!name) { res.status(400).json({ success: false, error: '请填写渠道名称' }); return }
    if (!ADAPTERS.has(adapter)) { res.status(400).json({ success: false, error: '协议只支持 ToAPIs 或 OpenAI 兼容生图' }); return }
    let baseUrl = existing.base_url
    if (req.body?.baseUrl != null || req.body?.base_url != null) {
      const url = await validateProviderBaseUrl(String(req.body.baseUrl || req.body.base_url))
      if (!url.ok) { res.status(400).json({ success: false, error: url.error }); return }
      baseUrl = url.normalized
    }
    const models = req.body?.models != null ? parseModels(req.body.models) : null
    db.transaction(() => {
      db.prepare(`UPDATE user_channels SET name = ?, base_url = ?, adapter = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(name, baseUrl, adapter, id)
      if (models) {
        db.prepare(`DELETE FROM user_channel_models WHERE channel_id = ?`).run(id)
        const insertModel = db.prepare(`
          INSERT INTO user_channel_models (channel_id, model_id, display_name, logical_model_id, created_at)
          VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
        `)
        for (const model of models) insertModel.run(id, model.modelId, model.displayName, model.logicalModelId)
      }
    })()
    res.json({ success: true, data: listForUser(req.user!.userId).find((item) => item.id === id) })
  } catch (error: any) {
    res.status(400).json({ success: false, error: error?.message || '保存失败' })
  }
})

myChannelsRouter.delete('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare(`SELECT id FROM user_channels WHERE id = ? AND user_id = ?`).get(id, req.user!.userId)
  if (!existing) { res.status(404).json({ success: false, error: '渠道不存在' }); return }
  db.prepare(`DELETE FROM user_channels WHERE id = ?`).run(id)
  res.json({ success: true })
})
