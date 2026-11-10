import { toolboxRouter, adminToolboxRouter } from './routes/toolbox.js'
import express from 'express'
import cors from 'cors'
import path from 'path'
import { fileURLToPath } from 'url'
import { imageReferenceMiddleware, startImageRetentionScheduler } from './utils/imageRetentionRuntime.js'
import { adminImageRetentionRouter } from './routes/admin/imageRetention.js'
import { config } from './config.js'
import { seed } from './db/seed.js'
import { authRouter } from './routes/auth.js'
import { meRouter } from './routes/me.js'
import { tasksRouter } from './routes/tasks.js'
import { templatesRouter } from './routes/templates.js'
import { ossRouter } from './routes/oss.js'
import { UPLOADS_ROOT, THUMBNAILS_ROOT } from './utils/storage.js'
import { createThumbnailRouter } from './utils/thumbnails.js'
import { promptsRouter } from './routes/prompts.js'
import { adminUsersRouter } from './routes/admin/users.js'
import { adminTasksRouter } from './routes/admin/tasks.js'
import { adminActivityRouter } from './routes/admin/activity.js'
import { adminTemplatesRouter } from './routes/admin/templates.js'
import { adminStatsRouter } from './routes/admin/stats.js'
import { featurePromptsRouter, adminFeaturePromptsRouter } from './routes/featurePrompts.js'
import { proxyRouter } from './routes/proxy.js'
import { toapisProxyRouter } from './routes/toapis-proxy.js'
import { pointsRouter } from './routes/points.js'
import { canvasRouter } from './routes/canvas.js'
import { canvasAiRouter } from './routes/canvas-ai.js'
import { designRouter } from './routes/design.js'
import { designAgentRouter } from './routes/design-agent.js'
import { designOpsRouter } from './routes/design-ops.js'
import { adminPhotographyRouter } from './routes/admin/photography.js'
import { photographyRouter } from './routes/photography.js'
import { buyerShowRouter, adminBuyerShowRouter } from './routes/buyerShow.js'
import { buyerShowBatchRouter } from './routes/buyerShowBatch.js'
import { adminAiConfigRouter } from './routes/admin/aiConfig.js'
import { generationsRouter, startClientDirectOrphanSweep, startUserRelaySweep, sweepOrphanTasks, waitForSyncTasks } from './routes/generations.js'
import { videosRouter, startVideoSweep } from './routes/videos.js'
import { modelsRouter } from './routes/models.js'
import { myChannelsRouter } from './routes/myChannels.js'
import { diagnostics } from './utils/diagnostics.js'
import { createDatabaseProbe } from './utils/databaseProbe.js'

const app = express()

const databaseProbe = diagnostics.enabled ? createDatabaseProbe(config.dbPath) : undefined
diagnostics.start()
app.use(diagnostics.middleware())
app.get('/api/internal/monitor/health', diagnostics.health(() => {}))
app.get('/api/internal/monitor/database', diagnostics.health(() => databaseProbe?.check()))

app.use(cors())

app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ limit: '50mb', extended: true }))

// 用户帮助文档静态服务（开发链路：Vite proxy /docs → 此处）
// 生产环境由 Nginx location /docs/ 直接服务，此挂载不可达，仅作兜底；
// 只暴露 docs/help/，docs/ 下其余目录为内部文档
const __dirname = path.dirname(fileURLToPath(import.meta.url))
app.use('/docs', express.static(path.resolve(__dirname, '../../docs/help')))

// 直接传模式的本地图片服务（server/data/uploads/）：UUID 文件名可长缓存；
// 与 OSS 公共读对等，不做鉴权（express.static 自带路径穿越防护）
app.use('/api', imageReferenceMiddleware)
app.use('/api/thumbnails', createThumbnailRouter(UPLOADS_ROOT, THUMBNAILS_ROOT))
app.use('/api/files', express.static(UPLOADS_ROOT, { maxAge: '365d', immutable: true }))

// 动态业务响应不共享缓存；上方不可变图片服务成功时已结束响应。
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

// Initialize database
seed()

// ai-provider：启动清扫（异步渠道凭渠道任务号恢复轮询；同步在途/中断任务标失败退款）
sweepOrphanTasks()
const stopClientDirectOrphanSweep = startClientDirectOrphanSweep()
const stopUserRelaySweep = startUserRelaySweep()
const stopVideoSweep = startVideoSweep()

// Routes
app.use('/api/auth', authRouter)
app.use('/api/me', meRouter)
app.use('/api/oss', ossRouter)
app.use('/api/templates', templatesRouter)
app.use('/api/tasks', tasksRouter)
app.use('/api/generations', generationsRouter)
app.use('/api/videos', videosRouter)
app.use('/api/models', modelsRouter)
app.use('/api/my/channels', myChannelsRouter)
app.use('/api/prompts', promptsRouter)
app.use('/api/admin/image-retention', adminImageRetentionRouter)
app.use('/api/admin/users', adminUsersRouter)
app.use('/api/admin/tasks', adminTasksRouter)
app.use('/api/admin/activity', adminActivityRouter)
app.use('/api/admin/templates', adminTemplatesRouter)
app.use('/api/admin/stats', adminStatsRouter)
app.use('/api/toolbox', toolboxRouter)
app.use('/api/admin/toolbox', adminToolboxRouter)
app.use('/api/feature-prompts', featurePromptsRouter)
app.use('/api/admin/feature-prompts', adminFeaturePromptsRouter)
app.use('/api/proxy', proxyRouter)
app.use('/api/toapis', toapisProxyRouter)
app.use('/api/points', pointsRouter)
app.use('/api/canvas', canvasRouter)
app.use('/api/canvas-ai', canvasAiRouter)
app.use('/api/design/agent', designAgentRouter)
app.use('/api/design/ops', designOpsRouter)
app.use('/api/design', designRouter)
app.use('/api/photography', photographyRouter)
app.use('/api/admin/photography', adminPhotographyRouter)
app.use('/api/buyer-show', buyerShowRouter)
app.use('/api/admin/buyer-show', adminBuyerShowRouter)
app.use('/api/buyer-show-batch', buyerShowBatchRouter)
app.use('/api/admin/ai-config', adminAiConfigRouter)

const stopImageRetention = startImageRetentionScheduler()
const server = app.listen(config.port, () => {
  console.log(`[Server] momoAigc server running on http://localhost:${config.port}`)
})

// 优雅停机：等待同步渠道在途任务落库（最多 10s）
function shutdown() {
  console.log('[Server] Shutting down…')
  stopClientDirectOrphanSweep()
  stopUserRelaySweep()
  stopVideoSweep()
  Promise.all([stopImageRetention(), waitForSyncTasks()]).finally(() => server.close(() => {
    void Promise.all([diagnostics.stop(), databaseProbe?.stop()]).finally(() => process.exit(0))
  }))
  // 兜底：15s 后强制退出
  setTimeout(() => process.exit(0), 15_000).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
