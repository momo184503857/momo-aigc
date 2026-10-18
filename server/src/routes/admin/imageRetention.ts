import { Router } from 'express'
import { authMiddleware } from '../../middleware/auth.js'
import { adminMiddleware } from '../../middleware/admin.js'
import { imageRetention, imageRetentionSchedulerStatus } from '../../utils/imageRetentionRuntime.js'
export const adminImageRetentionRouter = Router()
adminImageRetentionRouter.use(authMiddleware, adminMiddleware)
adminImageRetentionRouter.get('/', (_req, res) => res.json({ success: true, data: { ...imageRetention().status(), scheduler: imageRetentionSchedulerStatus() } }))
adminImageRetentionRouter.get('/preview', (_req, res) => res.json({ success: true, data: imageRetention().preview() }))
