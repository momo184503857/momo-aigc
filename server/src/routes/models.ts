import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { attachUserChannelRoutes, buildImageModels, buildPointsImageModels } from '../utils/imageCatalog.js'

/** 用户目录：billing=points 返回网页积分售价；默认保留 Windows 的 ToAPIs 价格和直连路由，均不含 Key。 */
export const modelsRouter = Router()
modelsRouter.use(authMiddleware)

function buildTextGroups() {
  const rows = db.prepare(`
    SELECT m.id, m.model_id, m.display_name, m.logical_model_id, m.supports_vision,
           p.id AS provider_id, p.name AS provider_name, p.display_name AS provider_display_name, p.adapter
    FROM ai_models m JOIN api_providers p ON p.id = m.provider_id
    WHERE p.status = 'active' AND m.status = 'active' AND m.supports_chat = 1
      AND (m.logical_model_id IS NULL OR EXISTS (
        SELECT 1 FROM ai_logical_models l WHERE l.id = m.logical_model_id AND l.deleted_at IS NULL
      ))
    ORDER BY p.id ASC, m.id ASC
  `).all() as any[]
  const groups = new Map<number, any>()
  for (const row of rows) {
    let group = groups.get(row.provider_id)
    if (!group) {
      group = { providerId: row.provider_id, providerName: row.provider_display_name || row.provider_name, adapter: row.adapter, models: [] }
      groups.set(row.provider_id, group)
    }
    const logical = row.logical_model_id
      ? db.prepare(`SELECT code, name FROM ai_logical_models WHERE id = ?`).get(row.logical_model_id) as any
      : null
    group.models.push({
      id: row.id,
      modelId: row.model_id,
      displayName: row.display_name || logical?.name || row.model_id,
      logicalCode: logical?.code ?? null,
      capabilities: null,
      pricing: null,
      supportsVision: !!row.supports_vision,
      kind: 'text',
    })
  }
  return [...groups.values()]
}

modelsRouter.get('/catalog', (req: AuthRequest, res) => {
  const kind = req.query.kind === 'text' ? 'text' : 'image'
  const userId = req.user!.userId
  res.set('Cache-Control', 'private, no-store')
  res.json({
    success: true,
    data: kind === 'image'
      ? { models: req.query.billing === 'points' ? buildPointsImageModels(userId) : attachUserChannelRoutes(buildImageModels(userId), userId) }
      : { platform: buildTextGroups() },
  })
})
