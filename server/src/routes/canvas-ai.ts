import { resolveUpstreamInlineImages } from '../utils/upstreamImages.js'
import { userRateLimit } from '../middleware/userRateLimit.js'
import { getAdapter } from '../providers/index.js'
import { redactSecretText } from '../utils/generationCallMode.js'
import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { ProviderContextError, resolveProviderContext } from '../utils/channelModel.js'

/**
 * 画布文字 AI 节点代理。
 *
 * 服务器使用平台 Key 调用，支持文字与参考图；暂不扣积分。
 */

export const canvasAiRouter = Router()

canvasAiRouter.use(authMiddleware)

canvasAiRouter.post('/chat', userRateLimit('canvas-chat', 20), async (req: AuthRequest, res) => {
  const { channelModelId, model, messages } = req.body || {}
  const finalModel = channelModelId ? null : model
  if (!channelModelId && !finalModel) {
    res.status(400).json({ success: false, error: '缺少模型参数' })
    return
  }
  if (!Array.isArray(messages) || !messages.length || messages.some((m: any) => !m || typeof m.role !== 'string')) {
    res.status(400).json({ success: false, error: '缺少 messages' })
    return
  }

  const cm = channelModelId
    ? db.prepare(`
        SELECT m.id, m.model_id, p.id AS provider_id, p.adapter FROM ai_models m
        JOIN api_providers p ON p.id = m.provider_id
        WHERE m.id = ? AND m.supports_chat = 1 AND m.status = 'active' AND p.status = 'active'
      `).get(channelModelId)
    : db.prepare(`
        SELECT m.id, m.model_id, p.id AS provider_id, p.adapter FROM ai_models m
        JOIN api_providers p ON p.id = m.provider_id
        WHERE m.model_id = ? AND m.supports_chat = 1 AND m.status = 'active' AND p.status = 'active'
        ORDER BY m.id ASC LIMIT 1
      `).get(finalModel)
  if (!cm) {
    res.status(404).json({ success: false, error: '所选文字模型不可用（渠道/模型已停用或删除），请重新选择' })
    return
  }

  let secret = ''
  try {
    const row = cm as { model_id: string; provider_id: number; adapter: string }
    const ctx = resolveProviderContext(row.provider_id, 'chat')
    secret = ctx.config.apiKey
    const images = Array.isArray(req.body.images) ? req.body.images.slice(0, 8) : []
    const urls = Array.isArray(req.body.imageUrls) ? req.body.imageUrls.filter((u: unknown) => typeof u === 'string').slice(0, 8 - images.length) : []
    images.push(...await resolveUpstreamInlineImages(urls))
    const result = await getAdapter(row.adapter).chat({ model: row.model_id, images, messages,
      maxTokens: req.body.maxTokens ?? 2048, temperature: req.body.temperature }, ctx.config)
    res.json({ success: true, data: { text: result.text, usage: result.usage ?? null } })
  } catch (err: any) {
    if (err instanceof ProviderContextError) {
      res.status(err.status).json({ success: false, error: err.message })
      return
    }
    console.error('[canvas-ai] chat 代理异常:', redactSecretText(err?.message || String(err), secret))
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    const message = isTimeout
      ? '文字模型请求超时，可能该模型不可用或上游拥堵，请稍后重试或更换模型。'
      : redactSecretText(err instanceof Error ? err.message : '文字模型调用失败', secret)
    res.status(500).json({ success: false, error: message })
  }
})
