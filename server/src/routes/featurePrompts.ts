import { Router } from 'express'
import { getFeaturePrompt } from '../configs/generationPrompts.js'

// 兼容旧网站与桌面端的只读接口；当前前端直接使用同一份代码配置。
export const featurePromptsRouter = Router()

// GET /api/feature-prompts/:featureId
featurePromptsRouter.get('/:featureId', (req, res) => {
  res.json({ success: true, data: getFeaturePrompt(req.params.featureId) })
})
