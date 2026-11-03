import { Router } from 'express'
import { PHOTOGRAPHY_ELEMENTS } from '../configs/generationPrompts.js'

export const photographyRouter = Router()

// GET /api/photography/elements
// 兼容旧客户端：返回代码内固定的生产元素与每模型提示词。
photographyRouter.get('/elements', (_req, res) => {
  res.json({ success: true, data: PHOTOGRAPHY_ELEMENTS })
})
