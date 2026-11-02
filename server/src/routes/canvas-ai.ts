import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { ProviderContextError, refusePlatformKey } from '../utils/channelModel.js'

/**
 * 画布文字 AI 节点代理。
 *
 * 平台不再读取库内 Key 代发。模型目录仍可校验，真正调用须由浏览器持用户自己的 Key 直连上游。
 */

export const canvasAiRouter = Router()

canvasAiRouter.use(authMiddleware)

canvasAiRouter.post('/chat', async (req: AuthRequest, res) => {
  const { channelModelId, model, messages } = req.body || {}
  const finalModel = channelModelId ? null : model
  if (!channelModelId && !finalModel) {
    res.status(400).json({ success: false, error: '缺少模型参数' })
    return
  }
  if (!messages) {
    res.status(400).json({ success: false, error: '缺少 messages' })
    return
  }

  const cm = channelModelId
    ? db.prepare(`
        SELECT m.id FROM ai_models m
        JOIN api_providers p ON p.id = m.provider_id
        WHERE m.id = ? AND m.supports_chat = 1 AND m.status = 'active' AND p.status = 'active'
      `).get(channelModelId)
    : db.prepare(`
        SELECT m.id FROM ai_models m
        JOIN api_providers p ON p.id = m.provider_id
        WHERE m.model_id = ? AND m.supports_chat = 1 AND m.status = 'active' AND p.status = 'active'
        ORDER BY m.id ASC LIMIT 1
      `).get(finalModel)
  if (!cm) {
    res.status(404).json({ success: false, error: '所选文字模型不可用（渠道/模型已停用或删除），请重新选择' })
    return
  }

  try {
    refusePlatformKey()
  } catch (err: any) {
    if (err instanceof ProviderContextError) {
      res.status(err.status).json({ success: false, error: err.message })
      return
    }
    console.error('[canvas-ai] chat 代理异常:', err)
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    const message = isTimeout
      ? '文字模型请求超时，可能该模型不可用或上游拥堵，请稍后重试或更换模型。'
      : err instanceof Error ? err.message : '文字模型调用失败'
    res.status(500).json({ success: false, error: message })
  }
})
