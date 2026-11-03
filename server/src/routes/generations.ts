import { imageRetention } from '../utils/imageRetentionRuntime.js'
import { imageReferenceGate } from '../utils/imageReferenceGate.js'
import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { getImageAdapter } from '../providers/index.js'
import { ProviderCallError } from '../providers/http.js'
import { diagnostics } from '../utils/diagnostics.js'
import type { ImageGenRequest, GeneratedImage } from '../providers/types.js'
import { saveImage, importResultFromUrl, isStoredUrl } from '../utils/storage.js'
import { findSecretField } from '../utils/noApiKey.js'
import { resolveClientChannel } from '../utils/clientChannel.js'
import { CLIENT_DIRECT_GENERATION_INSERT_SQL, SERVER_RELAY_GENERATION_INSERT_SQL, clientDirectGenerationInsertArgs, serverRelayGenerationInsertArgs } from '../utils/generationTaskInsert.js'
import { CALL_MODE_SERVER, MISSING_SERVER_KEY, providerIdFromKeyRef, readCallMode, redactSecretText, releaseIdleRelayKeys, resolveUserRelayContext, userHasRelayKey } from '../utils/generationCallMode.js'
import { bindClientDirectProviderTask, failStuckClientDirectTasks } from '../utils/clientDirectOrphan.js'
import { bjDateRangeClause } from '../utils/datetime.js'
import { roundCredits } from '../utils/credits.js'
import { userRateLimit } from '../middleware/userRateLimit.js'
import { parseTaskListRow, positiveInt, TASK_PAGE_MAX, taskListSelect, USER_TASK_PAGE_SIZE_MAX } from '../utils/taskList.js'
import { TaskSubmissionValidationError, validateReferenceImageUrls, validateSupplementaryImages } from '../utils/taskSubmission.js'
import {
  getChannelModelCapabilities,
  aspectRatiosAtResolution,
  resolveProviderContext,
  ProviderContextError,
  parseParams,
} from '../utils/channelModel.js'

/**
 * 生图编排层（ai-provider 重构核心）。
 *
 * POST /api/generations          校验 → 计价预扣 → 落库 → 派发（async 同步提交 / sync 后台执行）
 * GET  /api/generations/:id/status  单次查上游 + 落库 + 转存（importing 抢占式）
 * 中转任务另由 startUserRelaySweep 后台推进：页面隐藏或关掉后仍会落成，不依赖浏览器定时器。
 * POST /api/generations/:id/client-bind  把已知上游任务号写回卡住的浏览器直连任务
 * POST /api/generations/:id/reimport  已完成任务重跑转存
 * GET  /api/generations          任务列表（替代旧 /api/tasks，字段兼容 + taskNo/渠道信息）
 *
 * 业务主键 = 内部任务号 task_no（gen-YYYYMMDDHHRRRR，北京时间年月日时+4位随机数）；
 * provider_task_id = 渠道侧任务号（仅异步渠道如 toapis 有，随任务返回供展示/排查）。
 * 扣退事务口径与原 tasks.ts 一致（预扣 generation / 失败 refund / completed 不回退）。
 */

export const generationsRouter = Router()
generationsRouter.use(authMiddleware)

const TERMINAL = ['completed', 'failed']
const ACTIVE_PRE_IMPORT = ['submitted', 'queued', 'in_progress']

/** 每用户同步渠道在途任务上限（超限任务保持 submitted，由轮询端点补派发） */
const SYNC_PER_USER_LIMIT = 5

// ── 工具 ──

function parseTaskRow(row: any): any {
  if (!row) return row
  const parsed = { ...row }
  for (const key of ['template_image_ids', 'input_image_urls', 'result_image_urls', 'raw_error', 'supplementary_images', 'prompt_segments']) {
    if (typeof parsed[key] === 'string') {
      try { parsed[key] = JSON.parse(parsed[key]) } catch { /* keep as-is */ }
    }
  }
  if ('suite_id' in parsed) { parsed.suiteId = parsed.suite_id; delete parsed.suite_id }
  if ('point_index' in parsed) { parsed.pointIndex = parsed.point_index; delete parsed.point_index }
  if ('aspect_ratio' in parsed) { parsed.aspectRatio = parsed.aspect_ratio; delete parsed.aspect_ratio }
  if ('supplementary_images' in parsed) {
    parsed.supplementaryImages = parsed.supplementary_images
    delete parsed.supplementary_images
  }
  // 展示层仅暴露已持久化的 URL（OSS 公网地址或本站 /api/files/ 本地地址）；未转存的原始上游 URL 不外泄（S5：提示重新加载）
  if (Array.isArray(parsed.result_image_urls)) {
    parsed.result_image_urls = parsed.result_image_urls.filter(isStoredUrl)
  }
  return imageRetention().decorateTask(parsed)
}

function loadTask(id: number | string | string[]) {
  return db.prepare(`SELECT * FROM generation_tasks WHERE id = ?`).get(String(id)) as any
}

function loadChannelModel(channelModelId: number) {
  return db.prepare(`
    SELECT m.id, m.provider_id, m.model_id, m.display_name, m.logical_model_id, m.param_overrides,
           m.pricing, m.supports_vision, m.supports_image_gen, m.supports_chat, m.status AS model_status,
           p.id AS p_id, p.code AS p_code, p.name AS p_name, p.base_url AS p_base_url, p.adapter AS p_adapter,
           p.status AS p_status
    FROM ai_models m JOIN api_providers p ON p.id = m.provider_id
    WHERE m.id = ?
  `).get(channelModelId) as any
}

/**
 * 系统任务号：gen-YYYYMMDDHHRRRR（北京时间年月日时 + 4 位随机数，如 gen-20260823143847）。
 * 同小时随机空间仅 10000 个，task_no 上有唯一索引，生成前查重、撞号重试；
 * better-sqlite3 同步执行且插入在事务内，查重-写入不会被并发打断。
 */
function generateTaskNo(): string {
  const bj = new Date(Date.now() + 8 * 3600 * 1000)
  const p2 = (n: number) => String(n).padStart(2, '0')
  const stamp = `${bj.getUTCFullYear()}${p2(bj.getUTCMonth() + 1)}${p2(bj.getUTCDate())}${p2(bj.getUTCHours())}`
  const exists = db.prepare(`SELECT 1 FROM generation_tasks WHERE task_no = ?`)
  for (let i = 0; i < 100; i++) {
    const no = `gen-${stamp}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`
    if (!exists.get(no)) return no
  }
  // 理论极端兜底：同小时号段耗尽，追加时间戳尾数保证唯一
  return `gen-${stamp}${String(Date.now()).slice(-6)}`
}

// 异步任务兜底超时（分钟）：超过仍未终态 → 失败退款（正常 toapis 任务数分钟内完成）
const ASYNC_TASK_TIMEOUT_MIN = 30
// 上游 task_not_exist 宽限期（分钟）：刚提交的任务可能因上游写入延迟短暂查不到，宽限后判任务丢失
const TASK_NOT_EXIST_GRACE_MIN = 10

/** 失败退款：非终态 → failed 且已扣费则全额退款（completed 不回退，防套退） */
function failTaskAndRefund(taskId: number | string, errorCode: string, errorMessage: string): void {
  const task = loadTask(taskId)
  if (!task || TERMINAL.includes(task.status)) return
  const refund = Number(task.points_cost) || 0

  const tx = db.transaction(() => {
    if (refund > 0) {
      const user = db.prepare(`SELECT points FROM users WHERE id = ?`).get(task.user_id) as any
      if (user) {
        const newBalance = roundCredits(Number(user.points) + refund)
        db.prepare(`UPDATE users SET points = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(newBalance, task.user_id)
        db.prepare(`
          INSERT INTO points_transactions (user_id, amount, balance_after, reason, reference_type, reference_id, note, created_at)
          VALUES (?, ?, ?, 'refund', 'generation_task', ?, '失败自动退款', CURRENT_TIMESTAMP)
        `).run(task.user_id, refund, newBalance, task.id)
        db.prepare(`
          UPDATE generation_tasks SET status = 'failed', error_code = ?, error_message = ?,
            points_cost = 0, points_balance_after = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(errorCode, errorMessage, newBalance, task.id)
        return
      }
    }
    db.prepare(`
      UPDATE generation_tasks SET status = 'failed', error_code = ?, error_message = ?,
        points_cost = 0, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(errorCode, errorMessage, task.id)
  })
  tx()
  if (task.user_relay) releaseIdleRelayKeys(task.user_id)
  console.log(`[generations] 任务 ${task.task_no || task.id} 失败${refund > 0 ? `，退款 ${refund} 积分` : ''}：${errorMessage}`)
}

// ── 转存（服务端统一执行，D12；direct=落本机磁盘，oss=经 Worker，见 utils/storage.ts）──

async function importImages(
  task: any,
  images: GeneratedImage[],
): Promise<{ imported: string[]; rawUrls: string[] }> {
  return imageReferenceGate.reference(async () => {
  const imported: string[] = []
  const rawUrls: string[] = []
  for (const img of images) {
    if (img.url) {
      rawUrls.push(img.url)
      if (isStoredUrl(img.url)) {
        // 上游直接给了已持久化地址（如渠道回环配置）——直接可用
        imageRetention().assertAvailable([img.url])
        imageRetention().touch([img.url])
        imported.push(img.url)
        continue
      }
      try {
        const res = await diagnostics.operation('result_import', { taskNo: task.task_no, providerId: task.channel_provider_id },
          () => importResultFromUrl({ userId: task.user_id, taskNo: task.task_no, sourceUrl: img.url! }))
        imported.push(res.url)
      } catch (e: any) {
        console.warn(`[generations] 转存失败（任务 ${task.task_no}）：${img.url} → ${e.message}`)
      }
    } else if (img.base64) {
      try {
        const buffer = Buffer.from(img.base64, 'base64')
        const stored = await diagnostics.operation('result_import', { taskNo: task.task_no, providerId: task.channel_provider_id }, () => saveImage({
          scope: 'results',
          userId: task.user_id,
          buffer,
          mimeType: img.mimeType || 'image/png',
        }))
        imported.push(stored.url)
      } catch (e: any) {
        console.warn(`[generations] base64 结果保存失败（任务 ${task.task_no}）：${e.message}`)
      }
    }
  }
  return { imported, rawUrls }
  })
}

/** 转存结果落库：全部失败仍 completed（S5），保留原始 URL 供 reimport 重试 */
function commitImportResult(task: any, imported: string[], rawUrls: string[]): void {
  const now = new Date().toISOString()
  if (imported.length > 0) {
    db.prepare(`
      UPDATE generation_tasks SET status = 'completed', progress = 100,
        result_image_urls = ?, error_message = '', error_code = NULL,
        completed_at = COALESCE(completed_at, ?), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(imported), now, task.id)
  } else {
    db.prepare(`
      UPDATE generation_tasks SET status = 'completed', progress = 100,
        result_image_urls = ?, error_message = '结果转存失败，请点击重新加载',
        completed_at = COALESCE(completed_at, ?), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(rawUrls), now, task.id)
  }
  if (task.user_relay) releaseIdleRelayKeys(task.user_id)
}

// ── 自动路由执行 ──

const routeInFlight = new Map<number, Promise<void>>()
const routeUserActive = new Map<number, number>()

function routeSlotsAvailable(userId: number): boolean {
  return (routeUserActive.get(userId) ?? 0) < SYNC_PER_USER_LIMIT
}

function loadLogicalModel(id: number) {
  return db.prepare(`SELECT * FROM ai_logical_models WHERE id = ?`).get(id) as any
}

/** 候选渠道严格按管理员维护的 route_priority 排序；可选成本仅用于尝试记录。 */
function eligibleChannelModels(task: any): any[] {
  const attemptedProviders = new Set((db.prepare(`SELECT provider_id FROM generation_route_attempts WHERE task_id = ?`).all(task.id) as any[]).map((r) => r.provider_id))
  const rows = db.prepare(`
    SELECT m.id, m.provider_id, m.model_id, m.display_name, m.logical_model_id, m.param_overrides,
           m.route_priority, m.route_enabled, m.cost_pricing, m.supports_image_gen, m.status AS model_status,
           p.id AS p_id, p.code AS p_code, p.name AS p_name, p.base_url AS p_base_url,
           p.adapter AS p_adapter, p.status AS p_status
    FROM ai_models m JOIN api_providers p ON p.id = m.provider_id
    WHERE m.logical_model_id = ? AND m.supports_image_gen = 1
      AND m.route_enabled = 1
      AND m.status = 'active' AND p.status = 'active'
      AND EXISTS (SELECT 1 FROM api_provider_keys k WHERE k.provider_id = p.id AND k.status = 'active')
  `).all(task.logical_model_id) as any[]
  return rows.filter((cm) => {
    if (attemptedProviders.has(cm.p_id)) return false
    const costs = parseParams(cm.cost_pricing) as Record<string, number> | null
    const cost = costs?.[task.resolution]
    if (cost !== undefined && (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0)) return false
    const caps = getChannelModelCapabilities(cm)
    if (!caps?.resolutions.includes(task.resolution)) return false
    const ratios = aspectRatiosAtResolution(caps, task.resolution)
    if (ratios.length > 0 && !ratios.includes(task.aspect_ratio)) return false
    if (parseJsonArray(task.input_image_urls).length > (caps.maxReferenceImages ?? 14)) return false
    if (String(task.prompt || '').length > (caps.maxPromptChars ?? 32000)) return false
    cm.route_cost = cost ?? null
    return true
  }).sort((a, b) => a.route_priority - b.route_priority || a.id - b.id)
    .filter((cm, index, all) => all.findIndex((candidate) => candidate.p_id === cm.p_id) === index)
}

function startRouteAttempt(taskId: number, cm: any, keyId: number | null): number {
  const next = db.prepare(`SELECT COALESCE(MAX(attempt_no), 0) + 1 AS n FROM generation_route_attempts WHERE task_id = ?`).get(taskId) as any
  const result = db.prepare(`
    INSERT INTO generation_route_attempts
      (task_id, attempt_no, channel_model_id, provider_id, provider_key_id, cost_price, status)
    VALUES (?, ?, ?, ?, ?, ?, 'started')
  `).run(taskId, next.n, cm.id, cm.p_id, keyId, cm.route_cost)
  return Number(result.lastInsertRowid)
}

function finishRouteAttempt(id: number, status: 'succeeded' | 'failed', errorCode?: string, errorMessage?: string): void {
  const safeMessage = errorMessage
    ? String(errorMessage).replace(/Bearer\s+[^\s,;]+/gi, 'Bearer ***').replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-***').slice(0, 2000)
    : null
  db.prepare(`
    UPDATE generation_route_attempts
    SET status = ?, error_code = ?, error_message = ?, finished_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(status, errorCode ?? null, safeMessage, id)
}

function clearCurrentRoute(taskId: number): void {
  db.prepare(`
    UPDATE generation_tasks SET status = 'submitted', progress = 0,
      provider_task_id = NULL, provider_key_id = NULL, provider_code = NULL,
      channel_model_id = NULL, channel_provider_id = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(taskId)
}

function failCurrentRouteAndContinue(task: any, errorCode: string, errorMessage: string): void {
  if (task.user_relay) {
    const attempt = db.prepare(`
      SELECT id FROM generation_route_attempts
      WHERE task_id = ? AND status = 'started'
      ORDER BY attempt_no DESC LIMIT 1
    `).get(task.id) as { id: number } | undefined
    if (attempt) finishRouteAttempt(attempt.id, 'failed', errorCode, errorMessage)
    failTaskAndRefund(task.id, errorCode, errorMessage)
    return
  }
  const attempt = db.prepare(`
    SELECT id FROM generation_route_attempts
    WHERE task_id = ? AND channel_model_id = ? AND status = 'started'
    ORDER BY attempt_no DESC LIMIT 1
  `).get(task.id, task.channel_model_id) as { id: number } | undefined
  const cleared = db.prepare(`
    UPDATE generation_tasks SET status = 'submitted', progress = 0,
      provider_task_id = NULL, provider_key_id = NULL, provider_code = NULL,
      channel_model_id = NULL, channel_provider_id = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND channel_model_id = ? AND provider_task_id IS ?
  `).run(task.id, task.channel_model_id, task.provider_task_id ?? null)
  if (cleared.changes === 0) return
  if (attempt) finishRouteAttempt(attempt.id, 'failed', errorCode, errorMessage)
  dispatchRoutedTask(task.id, task.user_id)
}

async function runUserRelayTask(initial: any): Promise<void> {
  const task = loadTask(initial.id)
  if (!task || task.client_direct || !task.user_relay || TERMINAL.includes(task.status) || task.provider_task_id) return
  const cm = task.channel_model_id ? loadChannelModel(task.channel_model_id) : null
  if (!cm || cm.p_adapter !== 'toapis' || cm.p_status !== 'active' || cm.model_status !== 'active') {
    failTaskAndRefund(task.id, 'ROUTES_EXHAUSTED', '没有可用的 ToAPIs 渠道')
    return
  }
  let attemptId: number | null = null
  let apiKey = ''
  try {
    const ctx = resolveUserRelayContext(task.user_id, cm.p_id)
    apiKey = ctx.config.apiKey
    attemptId = startRouteAttempt(task.id, cm, null)
    db.prepare(`
      UPDATE generation_tasks SET status = 'in_progress', provider_code = ?,
        channel_model_id = ?, channel_provider_id = ?, provider_key_id = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(cm.p_code, cm.id, cm.p_id, task.id)
    const adapter = getImageAdapter(cm.p_adapter)
    const result = await diagnostics.operation('submit', { taskNo: task.task_no, providerId: cm.p_id },
      () => adapter.submitImageTask(buildImageGenRequest(task, cm), ctx.config))
    if (!result.providerTaskId) throw new Error('异步渠道未返回任务号')
    db.prepare(`UPDATE generation_tasks SET status = 'submitted', provider_task_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(result.providerTaskId, task.id)
  } catch (error: any) {
    const message = redactSecretText(error?.message || String(error), apiKey)
    if (attemptId === null && cm) {
      try { attemptId = startRouteAttempt(task.id, cm, null) } catch { /* 失败记录写不进去时仍结束任务 */ }
    }
    if (attemptId !== null) finishRouteAttempt(attemptId, 'failed', error instanceof ProviderContextError ? 'KEY_UNAVAILABLE' : 'UPSTREAM_ERROR', message)
    failTaskAndRefund(task.id, error instanceof ProviderContextError ? 'KEY_UNAVAILABLE' : 'UPSTREAM_ERROR', message)
  }
}

function taskProviderContext(task: any, providerId: number) {
  if (task.user_relay) return resolveUserRelayContext(task.user_id, providerId)
  return resolveProviderContext(providerId, 'image', { preferKeyId: task.provider_key_id })
}

async function runRoutedTask(taskId: number): Promise<void> {
  let task = loadTask(taskId)
  if (!task || task.client_direct || TERMINAL.includes(task.status) || !task.logical_model_id || task.provider_task_id) return
  if (task.user_relay) {
    await runUserRelayTask(task)
    return
  }
  let lastError = '没有可用渠道'

  while (true) {
    task = loadTask(taskId)
    if (!task || TERMINAL.includes(task.status) || task.provider_task_id) return
    const cm = eligibleChannelModels(task)[0]
    if (!cm) {
      failTaskAndRefund(task.id, 'ROUTES_EXHAUSTED', `所有可用渠道均执行失败：${lastError}`)
      return
    }

    let attemptId: number | null = null
    try {
      // 同一渠道只使用优先级最高的启用 Key；失败后直接跨渠道，不调用 withKeyFailover。
      const ctx = resolveProviderContext(cm.p_id, 'image')
      attemptId = startRouteAttempt(task.id, cm, ctx.config.keyId ?? null)
      db.prepare(`
        UPDATE generation_tasks SET status = 'in_progress', provider_code = ?,
          channel_model_id = ?, channel_provider_id = ?, provider_key_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(cm.p_code, cm.id, cm.p_id, ctx.config.keyId ?? null, task.id)

      const adapter = getImageAdapter(cm.p_adapter)
      const result = await diagnostics.operation('submit', { taskNo: task.task_no, providerId: cm.p_id },
        () => adapter.submitImageTask(buildImageGenRequest(task, cm), ctx.config))
      if (cm.p_adapter === 'toapis') {
        if (!result.providerTaskId) throw new Error('异步渠道未返回任务号')
        db.prepare(`UPDATE generation_tasks SET status = 'submitted', provider_task_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .run(result.providerTaskId, task.id)
        return
      }
      if (!result.images?.length) throw new Error('上游未返回任何图片')
      db.prepare(`UPDATE generation_tasks SET status = 'importing', progress = 100, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(task.id)
      const fresh = loadTask(task.id)
      const { imported, rawUrls } = await importImages(fresh, result.images)
      commitImportResult(fresh, imported, rawUrls)
      finishRouteAttempt(attemptId, 'succeeded')
      return
    } catch (e: any) {
      lastError = e?.message || String(e)
      if (attemptId === null) attemptId = startRouteAttempt(task.id, cm, null)
      finishRouteAttempt(attemptId, 'failed', e instanceof ProviderContextError ? 'KEY_UNAVAILABLE' : 'UPSTREAM_ERROR', lastError)
      clearCurrentRoute(task.id)
      console.warn(`[generations] 渠道 ${cm.p_name} 执行失败，切换下一渠道（任务 ${task.task_no}）：${lastError}`)
    }
  }
}

function dispatchRoutedTask(taskId: number, userId: number): void {
  const existing = loadTask(taskId)
  if (existing?.client_direct) return
  if (routeInFlight.has(taskId)) return
  if (!routeSlotsAvailable(userId)) return
  routeUserActive.set(userId, (routeUserActive.get(userId) ?? 0) + 1)
  const promise = runRoutedTask(taskId)
    .catch((e) => {
      console.error(`[generations] routed task ${taskId} crashed:`, e)
      failTaskAndRefund(taskId, 'ROUTER_ERROR', e?.message || String(e))
    })
    .finally(() => {
      routeInFlight.delete(taskId)
      routeUserActive.set(userId, Math.max(0, (routeUserActive.get(userId) ?? 1) - 1))
    })
  routeInFlight.set(taskId, promise)
}

function buildImageGenRequest(task: any, cm: any): ImageGenRequest {
  return {
    model: cm.model_id,
    logicalCode: logicalCodeOf(cm),
    prompt: task.prompt || '',
    negativePrompt: task.negative_prompt || undefined,
    aspectRatio: task.aspect_ratio || '1:1',
    resolution: task.resolution || '1K',
    n: 1,
    imageUrls: parseJsonArray(task.input_image_urls),
    sizeClamp: parseParams(cm.param_overrides)?.sizeClamp,
  }
}

function parseJsonArray(v: any): string[] {
  if (Array.isArray(v)) return v
  if (typeof v === 'string') { try { const a = JSON.parse(v); return Array.isArray(a) ? a : [] } catch { return [] } }
  return []
}

// ── POST /api/generations（提交）──

generationsRouter.post('/', (req: AuthRequest, res) => {
  const userId = req.user!.userId
  const {
    logicalModelId, channelModelId, prompt, userPrompt, systemPrompt,
    aspectRatio, resolution, n, refImageUrls, templateImageIds,
    featureId, supplementaryImages, promptSegments, negativePrompt,
    suiteId, pointIndex, clientBusinessId,
  } = req.body || {}

  let resolvedLogicalId = Number(logicalModelId) || 0
  if (!resolvedLogicalId && channelModelId) resolvedLogicalId = Number(loadChannelModel(Number(channelModelId))?.logical_model_id) || 0
  if (!resolvedLogicalId || typeof prompt !== 'string') {
    res.status(400).json({ success: false, error: '缺少必要参数：logicalModelId, prompt' })
    return
  }
  const logical = loadLogicalModel(resolvedLogicalId)
  if (!logical || logical.kind !== 'image' || logical.status !== 'active') {
    res.status(404).json({ success: false, error: '逻辑模型不存在或已停用' }); return
  }
  const caps = parseParams(logical.default_params)
  if (!caps?.resolutions?.length) {
    res.status(400).json({ success: false, error: '该模型未配置有效能力，请联系管理员' }); return
  }
  const effResolution = resolution || caps.resolutions[0]
  if (!caps.resolutions.includes(effResolution)) {
    res.status(400).json({ success: false, error: `该模型不支持分辨率 ${effResolution}` }); return
  }
  const allowedRatios = aspectRatiosAtResolution(caps, effResolution)
  const effRatio = aspectRatio || allowedRatios[0] || '1:1'
  if (allowedRatios.length > 0 && !allowedRatios.includes(effRatio)) {
    res.status(400).json({ success: false, error: `分辨率 ${effResolution} 下不支持宽高比 ${effRatio}` }); return
  }
  let refUrls: string[]
  let safeSupplementaryImages: Array<{ name: string; url: string }>
  try {
    refUrls = validateReferenceImageUrls(refImageUrls, caps.maxReferenceImages ?? 14)
    safeSupplementaryImages = validateSupplementaryImages(supplementaryImages)
  } catch (error) {
    if (error instanceof TaskSubmissionValidationError) {
      res.status(400).json({ success: false, error: error.message }); return
    }
    throw error
  }
  const finalPrompt = prompt.trim()
  if (finalPrompt.length > (caps.maxPromptChars ?? 32000)) {
    res.status(400).json({ success: false, error: `提示词最长 ${caps.maxPromptChars ?? 32000} 字` }); return
  }
  if (!finalPrompt && refUrls.length === 0 && !(systemPrompt && String(systemPrompt).trim())) {
    res.status(400).json({ success: false, error: '请输入提示词，描述你想要生成的效果' }); return
  }
  if (findSecretField(req.body)) {
    res.status(400).json({ success: false, error: 'API Key 不能提交到服务器' }); return
  }
  if (readCallMode(userId) === CALL_MODE_SERVER) {
    createServerRelayTasks(req, res, {
      userId, resolvedLogicalId, logical, finalPrompt, effRatio, effResolution,
      templateImageIds, refUrls, featureId, userPrompt, safeSupplementaryImages,
      promptSegments, negativePrompt, suiteId, pointIndex, clientBusinessId,
    })
    return
  }
  const channelRef = String(req.body?.channelRef || '').trim()
  if (!channelRef) {
    res.status(400).json({ success: false, error: '请先在个人设置填写本地 API Key，并选择可直连的渠道' }); return
  }
  let clientChannel
  try {
    clientChannel = resolveClientChannel(userId, channelRef, resolvedLogicalId)
  } catch (error: any) {
    res.status(error?.status || 400).json({ success: false, error: error?.message || '渠道不可用' }); return
  }
  const count = Math.max(1, Math.min(5, Number(n) || 1))

  let created: Array<{ id: number; taskNo: string }>
  try {
    const tx = db.transaction(() => {
      imageRetention().assertAvailable([...refUrls, ...safeSupplementaryImages.map(image => image.url)])
      const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(userId) as any
      if (!user) throw { status: 404, error: '用户不存在' }
      const insert = db.prepare(CLIENT_DIRECT_GENERATION_INSERT_SQL)
      const rows: Array<{ id: number; taskNo: string }> = []
      for (let i = 0; i < count; i++) {
        const no = generateTaskNo()
        const result = insert.run(...clientDirectGenerationInsertArgs({
          taskNo: no,
          userId,
          clientBusinessId: clientBusinessId || null,
          model: clientChannel.logicalCode || logical.code,
          prompt: finalPrompt,
          size: effRatio,
          resolution: effResolution,
          aspectRatio: effRatio,
          templateImageIdsJson: templateImageIds ? JSON.stringify(templateImageIds) : null,
          inputImageUrlsJson: JSON.stringify(refUrls),
          featureId: featureId || null,
          userPrompt: userPrompt ?? ((!featureId || featureId === 'free-gen') ? finalPrompt : ''),
          supplementaryImagesJson: JSON.stringify(safeSupplementaryImages),
          promptSegmentsJson: JSON.stringify(promptSegments || {}),
          negativePrompt: negativePrompt || '',
          suiteId: suiteId ? Number(suiteId) : null,
          pointIndex: pointIndex !== undefined && pointIndex !== null ? Number(pointIndex) : null,
          logicalModelId: resolvedLogicalId,
          channelRef: clientChannel.channelRef,
          keyRef: clientChannel.keyRef,
          baseUrl: clientChannel.baseUrl,
          adapter: clientChannel.adapter,
          upstreamModel: clientChannel.upstreamModel,
          logicalCode: clientChannel.logicalCode,
          channelModelId: clientChannel.channelModelId,
        }))
        rows.push({ id: Number(result.lastInsertRowid), taskNo: no })
      }
      imageRetention().touch([...refUrls, ...safeSupplementaryImages.map(image => image.url)])
      return rows
    })
    created = tx() as Array<{ id: number; taskNo: string }>
  } catch (e: any) {
    if (e?.status && e?.message) { res.status(e.status).json({ success: false, error: e.message }); return }
    if (e?.status && e?.error) { res.status(e.status).json({ success: false, error: e.error, data: e.data }); return }
    throw e
  }

  res.json({ success: true, data: { tasks: created.map((t) => ({ ...t, status: 'submitted' })), inputImageUrls: refUrls, callMode: 'client_direct' } })
})

function createServerRelayTasks(req: AuthRequest, res: any, input: {
  userId: number
  resolvedLogicalId: number
  logical: any
  finalPrompt: string
  effRatio: string
  effResolution: string
  templateImageIds: unknown
  refUrls: string[]
  featureId: unknown
  userPrompt: unknown
  safeSupplementaryImages: Array<{ name: string; url: string }>
  promptSegments: unknown
  negativePrompt: unknown
  suiteId: unknown
  pointIndex: unknown
  clientBusinessId: unknown
}) {
  const channelRef = String(req.body?.channelRef || '').trim()
  if (!channelRef) {
    res.status(400).json({
      success: false,
      error: userHasRelayKey(input.userId) ? '请选择 ToAPIs 渠道' : MISSING_SERVER_KEY,
    })
    return
  }
  let clientChannel
  try {
    clientChannel = resolveClientChannel(input.userId, channelRef, input.resolvedLogicalId)
  } catch (error: any) {
    res.status(error?.status || 400).json({ success: false, error: error?.message || '渠道不可用' })
    return
  }
  const providerId = providerIdFromKeyRef(clientChannel.keyRef)
  const channelModelId = clientChannel.channelModelId
  if (!providerId || !channelModelId) {
    res.status(400).json({ success: false, error: '当前只开放平台 ToAPIs' })
    return
  }
  if (!userHasRelayKey(input.userId, providerId)) {
    res.status(400).json({ success: false, error: MISSING_SERVER_KEY })
    return
  }
  const count = Math.max(1, Math.min(5, Number(req.body?.n) || 1))
  let created: Array<{ id: number; taskNo: string }>
  try {
    const tx = db.transaction(() => {
      imageRetention().assertAvailable([...input.refUrls, ...input.safeSupplementaryImages.map(image => image.url)])
      const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(input.userId) as any
      if (!user) throw { status: 404, error: '用户不存在' }
      const insert = db.prepare(SERVER_RELAY_GENERATION_INSERT_SQL)
      const rows: Array<{ id: number; taskNo: string }> = []
      for (let i = 0; i < count; i++) {
        const no = generateTaskNo()
        const result = insert.run(...serverRelayGenerationInsertArgs({
          taskNo: no,
          userId: input.userId,
          clientBusinessId: input.clientBusinessId ? String(input.clientBusinessId) : null,
          model: clientChannel.logicalCode || input.logical.code,
          prompt: input.finalPrompt,
          size: input.effRatio,
          resolution: input.effResolution,
          aspectRatio: input.effRatio,
          templateImageIdsJson: input.templateImageIds ? JSON.stringify(input.templateImageIds) : null,
          inputImageUrlsJson: JSON.stringify(input.refUrls),
          featureId: input.featureId ? String(input.featureId) : null,
          userPrompt: String(input.userPrompt ?? ((!input.featureId || input.featureId === 'free-gen') ? input.finalPrompt : '')),
          supplementaryImagesJson: JSON.stringify(input.safeSupplementaryImages),
          promptSegmentsJson: JSON.stringify(input.promptSegments || {}),
          negativePrompt: String(input.negativePrompt || ''),
          suiteId: input.suiteId ? Number(input.suiteId) : null,
          pointIndex: input.pointIndex !== undefined && input.pointIndex !== null ? Number(input.pointIndex) : null,
          logicalModelId: input.resolvedLogicalId,
          channelModelId,
          channelProviderId: providerId,
        }))
        rows.push({ id: Number(result.lastInsertRowid), taskNo: no })
      }
      imageRetention().touch([...input.refUrls, ...input.safeSupplementaryImages.map(image => image.url)])
      return rows
    })
    created = tx() as Array<{ id: number; taskNo: string }>
  } catch (error: any) {
    if (error?.status && error?.message) { res.status(error.status).json({ success: false, error: error.message }); return }
    if (error?.status && error?.error) { res.status(error.status).json({ success: false, error: error.error, data: error.data }); return }
    throw error
  }
  for (const task of created) dispatchRoutedTask(task.id, input.userId)
  res.json({
    success: true,
    data: {
      tasks: created.map((task) => ({ ...task, status: 'submitted' })),
      inputImageUrls: input.refUrls,
      callMode: 'server_relay',
    },
  })
}

function logicalCodeOf(cm: any): string | undefined {
  if (!cm.logical_model_id) return undefined
  return (db.prepare(`SELECT code FROM ai_logical_models WHERE id = ?`).get(cm.logical_model_id) as any)?.code
}

function clientStatusData(row: any) {
  return {
    status: row.status,
    progress: row.progress ?? 0,
    resultUrls: row.result_image_urls ?? [],
    expiredResultCount: row.expired_result_count,
    expiredInputCount: row.expired_input_count,
    errorMessage: row.error_message || undefined,
    errorCode: row.error_code || undefined,
    expiresAt: row.expires_at || undefined,
    taskNo: row.task_no,
    completedAt: row.completed_at || undefined,
    providerTaskId: row.provider_task_id || null,
    clientDirect: !!row.client_direct,
    taskId: row.id,
    channelRef: row.client_channel_ref || null,
    keyRef: row.client_key_ref || null,
    baseUrl: row.client_base_url || null,
    adapter: row.client_adapter || null,
    upstreamModel: row.client_upstream_model || null,
    logicalCode: row.client_logical_code || null,
    aspectRatio: row.aspectRatio || row.aspect_ratio || null,
    resolution: row.resolution || null,
  }
}

function loadOwnedClientTask(req: AuthRequest, res: any) {
  if (findSecretField(req.body)) {
    res.status(400).json({ success: false, error: 'API Key 不能提交到服务器' })
    return null
  }
  const task = loadTask(req.params.id)
  if (!task || task.user_id !== req.user!.userId) {
    res.status(404).json({ success: false, error: '任务不存在' })
    return null
  }
  if (!task.client_direct) {
    res.status(409).json({ success: false, error: '该任务不是浏览器直连任务' })
    return null
  }
  return task
}

generationsRouter.post('/:id/client-progress', (req: AuthRequest, res) => {
  const task = loadOwnedClientTask(req, res)
  if (!task) return
  const progress = Math.max(0, Math.min(99, Number(req.body?.progress) || 0))
  const rawProviderTaskId = req.body?.providerTaskId ? String(req.body.providerTaskId).trim().slice(0, 255) : ''
  const providerTaskId = rawProviderTaskId || null
  // 已完成，或已经失败且带不上新的上游任务号：保持终态。
  // 失败且还没有 provider_task_id 时允许用本次请求把任务号补上，便于 502 之后恢复转存。
  if (task.status === 'completed' || (TERMINAL.includes(task.status) && (!providerTaskId || task.provider_task_id))) {
    res.json({ success: true, data: clientStatusData(parseTaskRow(task)) })
    return
  }
  db.prepare(`
    UPDATE generation_tasks
    SET status = 'in_progress', progress = ?,
        provider_task_id = COALESCE(?, provider_task_id),
        error_code = CASE WHEN ? IS NOT NULL THEN NULL ELSE error_code END,
        error_message = CASE WHEN ? IS NOT NULL THEN NULL ELSE error_message END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status != 'completed'
  `).run(progress, providerTaskId, providerTaskId, providerTaskId, task.id)
  res.json({ success: true, data: clientStatusData(parseTaskRow(loadTask(task.id))) })
})

generationsRouter.post('/:id/client-fail', (req: AuthRequest, res) => {
  const task = loadOwnedClientTask(req, res)
  if (!task) return
  if (task.status !== 'completed') {
    const message = String(req.body?.errorMessage || '生成失败').slice(0, 500)
    const code = String(req.body?.errorCode || 'UPSTREAM_ERROR').slice(0, 64)
    db.prepare(`
      UPDATE generation_tasks
      SET status = 'failed', error_code = ?, error_message = ?, points_cost = 0, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status != 'completed'
    `).run(code, message, task.id)
  }
  res.json({ success: true, data: clientStatusData(parseTaskRow(loadTask(task.id))) })
})

generationsRouter.post('/:id/client-bind', (req: AuthRequest, res) => {
  const task = loadOwnedClientTask(req, res)
  if (!task) return
  const result = bindClientDirectProviderTask(db, task.id, req.user!.userId, req.body?.providerTaskId)
  if (!result.ok) {
    res.status(result.status).json({ success: false, error: result.error })
    return
  }
  res.json({ success: true, data: clientStatusData(parseTaskRow(loadTask(task.id))) })
})

generationsRouter.post('/:id/client-complete', (req: AuthRequest, res) => {
  const task = loadOwnedClientTask(req, res)
  if (!task) return
  const urls = Array.isArray(req.body?.resultUrls) ? req.body.resultUrls.map((url: unknown) => String(url)) : []
  if (urls.length === 0 || urls.some((url: string) => !isStoredUrl(url))) {
    res.status(400).json({ success: false, error: '请先把结果图上传到本站后再存档' })
    return
  }
  for (const url of urls) {
    const asset = imageRetention().asset(url)
    if (!asset || asset.object_key.split('/')[1] !== String(req.user!.userId)) {
      res.status(400).json({ success: false, error: '结果图不属于当前账号' })
      return
    }
  }
  db.prepare(`
    UPDATE generation_tasks
    SET status = 'completed', progress = 100, result_image_urls = ?, error_code = NULL, error_message = NULL,
        points_cost = 0, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(JSON.stringify(urls), task.id)
  imageRetention().touch(urls)
  res.json({ success: true, data: clientStatusData(parseTaskRow(loadTask(task.id))) })
})

const serverAdvanceInFlight = new Map<number, Promise<void>>()

/**
 * 把一条非直连任务向前推进一轮：补派发、查上游、转存、落终态。
 * 浏览器 status 与后台清扫共用。同一任务的在途推进会合并，避免叠打上游。
 */
async function advanceServerGenerationTaskOnce(taskId: number): Promise<void> {
  const task = loadTask(taskId)
  if (!task || task.client_direct) return
  if (TERMINAL.includes(task.status) || task.status === 'importing') return

  // 尚未绑定渠道，或服务器中转已写好渠道但提交没发出去：补派发。
  // 中转任务落库就带 channel_model_id。每人同时只跑 SYNC_PER_USER_LIMIT 个提交，
  // 超出的任务以前直接丢掉，之后每次推进看到「有渠道、没上游任务号」也不再派发，
  // 界面会一直停在生产中。正在提交的任务已在 routeInFlight 里，这里不会重复打上游。
  if (!task.channel_model_id || (task.user_relay && !task.provider_task_id)) {
    dispatchRoutedTask(task.id, task.user_id)
    return
  }
  const cm = loadChannelModel(task.channel_model_id)
  if (!cm) {
    failCurrentRouteAndContinue(task, 'CHANNEL_GONE', '当前渠道模型已被删除')
    return
  }

  const isAsync = cm.p_adapter === 'toapis'

  if (isAsync) {
    if (!task.provider_task_id) {
      // 提交仍在进行（POST 内同步派发）或上次提交中断：短暂窗口直接返回；
      // 崩溃残留由启动清扫处理（§4.5）
      return
    }

    // 异步任务整体超时兜底：创建超过 30 分钟仍未终态 → 失败退款。
    // 覆盖上游集群故障丢任务（轮询永远 task_not_exist）、上游进度停滞等一切卡死场景，
    // 不设兜底时任务会永久挂在 submitted/in_progress 且积分不退。
    const taskAgeMin = (Date.now() - new Date(String(task.created_at).replace(' ', 'T') + 'Z').getTime()) / 60_000
    if (taskAgeMin > ASYNC_TASK_TIMEOUT_MIN) {
      const attempt = db.prepare(`SELECT id FROM generation_route_attempts WHERE task_id = ? AND status = 'started' ORDER BY attempt_no DESC LIMIT 1`).get(task.id) as any
      if (attempt) finishRouteAttempt(attempt.id, 'failed', 'TASK_TIMEOUT', '任务超时，无法确认上游最终状态')
      failTaskAndRefund(task.id, 'TASK_TIMEOUT', '任务超时未返回结果，已自动退款')
      return
    }
    let relayKey = ''
    try {
      // 轮询路径不接入 Key 切换（S3）：任务已在上游，换 Key 无济于事；异常记警告、下轮重试。
      // 但必须用任务提交时的 Key 查询：toapis 任务按 Key 隔离，用错 Key 会得到 task_not_exist。
      // 服务器中转用该用户保存在服务器上的 Key，不读平台 Key 池。
      const ctx = taskProviderContext(task, cm.p_id)
      relayKey = task.user_relay ? ctx.config.apiKey : ''
      const adapter = getImageAdapter(cm.p_adapter)
      const result = await diagnostics.operation('poll', { taskNo: task.task_no, providerId: task.channel_provider_id },
        () => adapter.queryImageTask(task.provider_task_id, ctx.config))

      if (result.status === 'completed') {
        // 抢占转存权
        const claimed = db.prepare(`
          UPDATE generation_tasks SET status = 'importing', progress = 100, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status IN ('submitted','queued','in_progress')
        `).run(task.id)
        if (claimed.changes === 0) return
        const fresh = loadTask(task.id)
        const { imported, rawUrls } = await importImages(fresh, result.resultUrls.map((url: string) => ({ url })))
        if (result.expiresAt) {
          db.prepare(`UPDATE generation_tasks SET expires_at = ? WHERE id = ?`).run(result.expiresAt, task.id)
        }
        commitImportResult(fresh, imported, rawUrls)
        const attempt = db.prepare(`SELECT id FROM generation_route_attempts WHERE task_id = ? AND channel_model_id = ? AND status = 'started' ORDER BY attempt_no DESC LIMIT 1`).get(task.id, task.channel_model_id) as any
        if (attempt) finishRouteAttempt(attempt.id, 'succeeded')
        return
      }

      if (result.status === 'failed') {
        failCurrentRouteAndContinue(task, result.errorCode || 'UPSTREAM_FAILED', redactSecretText(result.errorMessage || '生成失败', relayKey))
        return
      }

      // 进行中：同步上游状态/进度
      db.prepare(`UPDATE generation_tasks SET status = ?, progress = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(result.status, result.progress ?? 0, task.id)
      return
    } catch (e: any) {
      const safe = redactSecretText(e?.message || String(e), relayKey)
      if (e instanceof ProviderContextError) {
        failCurrentRouteAndContinue(task, 'CHANNEL_UNAVAILABLE', safe)
        return
      }
      // 上游明确表示任务不存在：多为上游集群故障把任务弄丢（三入口均查不到），
      // 重试永远无果。留 10 分钟宽限（防上游写入延迟误杀）后判终态失败退款。
      const notExist =
        (e instanceof ProviderCallError && (e.raw as any)?.code === 'task_not_exist') ||
        /task_not_exist/i.test(String(e?.message ?? ''))
      if (notExist && taskAgeMin > TASK_NOT_EXIST_GRACE_MIN) {
        failCurrentRouteAndContinue(task, 'UPSTREAM_TASK_LOST', '上游任务丢失（task_not_exist）')
        return
      }
      // 上游查询异常（网络抖动等）：不动任务状态，留给下一次推进重试
      console.warn(`[generations] 轮询上游失败（${task.task_no}）：${safe}`)
      return
    }
  }

  // 同步渠道：submitted 且未完成 → 补派发（如重启后/并发超限）
  if (task.status === 'submitted') {
    dispatchRoutedTask(task.id, task.user_id)
  }
}

export function advanceServerGenerationTask(taskId: number): Promise<void> {
  const existing = serverAdvanceInFlight.get(taskId)
  if (existing) return existing
  const job = advanceServerGenerationTaskOnce(taskId).finally(() => {
    if (serverAdvanceInFlight.get(taskId) === job) serverAdvanceInFlight.delete(taskId)
  })
  serverAdvanceInFlight.set(taskId, job)
  return job
}

// ── GET /api/generations/:id/status（轮询）──

generationsRouter.get('/:id/status', async (req: AuthRequest, res) => {
  const task = loadTask(req.params.id)
  if (!task || task.user_id !== req.user!.userId) {
    res.status(404).json({ success: false, error: '任务不存在' })
    return
  }

  if (task.client_direct) {
    sweepClientDirectOrphans()
    const fresh = loadTask(task.id) || task
    res.json({ success: true, data: clientStatusData(parseTaskRow(fresh)) })
    return
  }

  const snapshot = () => {
    const row = parseTaskRow(loadTask(task.id))
    res.json({
      success: true,
      data: {
        status: row.status,
        progress: row.progress ?? 0,
        resultUrls: row.result_image_urls ?? [],
        expiredResultCount: row.expired_result_count,
        expiredInputCount: row.expired_input_count,
        errorMessage: row.error_message || undefined,
        errorCode: row.error_code || undefined,
        expiresAt: row.expires_at || undefined,
        taskNo: row.task_no,
        completedAt: row.completed_at || undefined,
      },
    })
  }

  // 终态 / 转存中：直接返回快照。本地直连下，中转任务到终态后可以丢掉不再使用的 Key。
  if (TERMINAL.includes(task.status) || task.status === 'importing') {
    if (TERMINAL.includes(task.status) && task.user_relay) releaseIdleRelayKeys(task.user_id)
    if (task.status === 'importing') {
      // 他端正在转存：返回进行中快照（前端下次轮询会拿到终态）
      res.json({
        success: true,
        data: { status: 'in_progress', progress: Math.max(task.progress ?? 90, 90), resultUrls: [], taskNo: task.task_no },
      })
      return
    }
    snapshot()
    return
  }

  await advanceServerGenerationTask(task.id)
  const fresh = loadTask(task.id)
  if (fresh?.status === 'importing') {
    res.json({
      success: true,
      data: { status: 'in_progress', progress: Math.max(fresh.progress ?? 90, 90), resultUrls: [], taskNo: fresh.task_no },
    })
    return
  }
  snapshot()
})

// ── POST /api/generations/:id/reimport（转存重试）──

generationsRouter.post('/:id/reimport', async (req: AuthRequest, res) => {
  const task = loadTask(req.params.id)
  if (!task || task.user_id !== req.user!.userId) {
    res.status(404).json({ success: false, error: '任务不存在' })
    return
  }
  if (task.status !== 'completed') {
    res.status(400).json({ success: false, error: '任务尚未完成' })
    return
  }
  const existing: string[] = parseJsonArray(task.result_image_urls)
  try { imageRetention().assertAvailable(existing) } catch (error) {
    res.status((error as { status: number }).status).json({ success: false, error: (error as Error).message }); return
  }
  if (existing.filter(isStoredUrl).length > 0) {
    res.json({ success: true, data: { resultUrls: existing.filter(isStoredUrl) } })
    return
  }

  // 优先用库里的原始 URL 重试；没有则查上游（异步渠道）
  const rawUrls = existing.filter((u) => !isStoredUrl(u))
  let images: GeneratedImage[] = rawUrls.map((url) => ({ url }))

  if (images.length === 0 && task.provider_task_id && task.channel_model_id) {
    let relayKey = ''
    try {
      const cm = loadChannelModel(task.channel_model_id)
      const ctx = taskProviderContext(task, cm.p_id)
      relayKey = task.user_relay ? ctx.config.apiKey : ''
      const adapter = getImageAdapter(cm.p_adapter)
      const result = await diagnostics.operation('poll', { taskNo: task.task_no, providerId: task.channel_provider_id },
        () => adapter.queryImageTask(task.provider_task_id, ctx.config))
      if (result.status === 'completed') images = result.resultUrls.map((url) => ({ url }))
    } catch (e: any) {
      res.status(502).json({ success: false, error: `重新转存失败：${redactSecretText(e?.message || '上游查询失败', relayKey)}` })
      return
    }
  }

  if (images.length === 0) {
    res.status(400).json({ success: false, error: '暂无可转存的结果图' })
    return
  }

  const { imported } = await importImages(task, images)
  if (imported.length === 0) {
    res.status(502).json({ success: false, error: '转存失败，请稍后重试' })
    return
  }
  db.prepare(`UPDATE generation_tasks SET result_image_urls = ?, error_message = '', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .run(JSON.stringify(imported), task.id)
  res.json({ success: true, data: { resultUrls: imported } })
})

// ── GET /api/generations/summary（全量待完成任务数，不受列表分页或筛选影响）──

generationsRouter.get('/summary', userRateLimit('generations-summary', 120), (req: AuthRequest, res) => {
  const counts = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status IN ('submitted', 'queued') THEN 1 ELSE 0 END), 0) AS queued,
      COALESCE(SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END), 0) AS generating,
      COALESCE(SUM(CASE WHEN status = 'importing' THEN 1 ELSE 0 END), 0) AS importing
    FROM generation_tasks WHERE user_id = ?
  `).get(req.user!.userId) as { queued: number; generating: number; importing: number }
  res.json({ success: true, data: { ...counts, active: counts.queued + counts.generating + counts.importing } })
})

// ── GET /api/generations（列表，兼容旧 /api/tasks 过滤参数）──

generationsRouter.get('/', userRateLimit('generations-list', 30), (req: AuthRequest, res) => {
  const page = positiveInt(req.query.page, 1, TASK_PAGE_MAX)
  const pageSize = positiveInt(req.query.pageSize, 20, USER_TASK_PAGE_SIZE_MAX)
  const status = req.query.status as string | undefined
  const model = req.query.model as string | undefined
  const featureId = req.query.feature_id as string | undefined
  const suiteId = req.query.suiteId as string | undefined
  const startDate = req.query.start_date as string | undefined
  const endDate = req.query.end_date as string | undefined
  const remarkKw = (req.query.remark as string | undefined)?.trim()

  let where = 'WHERE t.user_id = ?'
  const params: any[] = [req.user!.userId]

  if (status) { where += ' AND t.status = ?'; params.push(status) }
  if (model) { where += ' AND t.model = ?'; params.push(model) }
  if (featureId) { where += ' AND t.feature_id = ?'; params.push(featureId) }
  if (suiteId) { where += ' AND t.suite_id = ?'; params.push(Number(suiteId)) }
  if (remarkKw) {
    // LIKE 通配符转义，用户输入按字面匹配
    const kw = remarkKw.replace(/[\\%_]/g, (c) => '\\' + c)
    where += " AND t.remark LIKE '%' || ? || '%' ESCAPE '\\'"
    params.push(kw)
  }
  const range = bjDateRangeClause('t.created_at', startDate, endDate)
  if (range.clause) { where += range.clause; params.push(...range.params) }

  const countRow = db.prepare(`SELECT COUNT(*) as total FROM generation_tasks t ${where}`).get(...params) as any
  const rows = db.prepare(`
    SELECT ${taskListSelect('t')}, lm.code AS logical_code
    FROM generation_tasks t
    LEFT JOIN ai_logical_models lm ON lm.id = t.logical_model_id
    ${where} ORDER BY t.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, pageSize, (page - 1) * pageSize) as any[]

  res.json({
    success: true,
    data: {
      records: rows.map((r) => {
        const parsed = imageRetention().decorateTask(parseTaskListRow(r))
        parsed.taskNo = r.task_no
        parsed.logicalCode = r.logical_code
        delete parsed.provider_task_id
        delete parsed.provider_key_id
        delete parsed.provider_code
        delete parsed.channel_model_id
        delete parsed.channel_provider_id
        return parsed
      }),
      total: countRow.total,
      page,
      pageSize,
    },
  })
})

// ── 启动清扫（§4.5）：服务重启不丢任务 ──

/** 直连任务 submitted 且没有上游任务号超过短超时 → 失败，避免一直「生产中」。 */
export function sweepClientDirectOrphans(): number {
  const failed = failStuckClientDirectTasks(db)
  if (failed > 0) console.log(`[generations] 直连任务缺少上游任务号，已自动结束 ${failed} 条`)
  return failed
}

const CLIENT_DIRECT_ORPHAN_SWEEP_MS = 60_000

/**
 * 可见页大约每 4s 查一次上游。超过这个时间没人查过，才由后台接手，
 * 避免和还开着的页叠打。接手之后按 USER_RELAY_SWEEP_MS 继续，直到前台又开始查。
 */
export const USER_RELAY_SWEEP_STALE_SEC = 8
export const USER_RELAY_SWEEP_MS = 4_000
export const USER_RELAY_SWEEP_BATCH = 8
const USER_RELAY_SWEEP_CONCURRENCY = 3

/** 后台已经接手的任务。updatedAt 是我们上次写下的值；前台再查会改掉它，下一轮就把任务交回去。 */
const relaySweepOwned = new Map<number, { updatedAt: string; polledAt: number }>()

/**
 * 推进已经没有页面在查的服务器中转任务。
 * 不碰 client_direct：直连的上游查询和转存仍由浏览器自己做。
 * now 仅用于测试快进接手后的轮询间隔。
 */
export async function sweepUserRelayTasks(now = Date.now()): Promise<{ checked: number; completed: number; failed: number }> {
  const picked = new Map<number, { id: number; status: string }>()

  for (const [id, owned] of relaySweepOwned) {
    const row = db.prepare(`
      SELECT id, status, updated_at FROM generation_tasks
      WHERE id = ?
        AND COALESCE(user_relay, 0) = 1
        AND COALESCE(client_direct, 0) = 0
    `).get(id) as { id: number; status: string; updated_at: string } | undefined
    if (!row || !ACTIVE_PRE_IMPORT.includes(row.status) || String(row.updated_at) !== owned.updatedAt) {
      relaySweepOwned.delete(id)
      continue
    }
    if (now - owned.polledAt < USER_RELAY_SWEEP_MS) continue
    picked.set(id, { id: row.id, status: row.status })
  }

  const stale = db.prepare(`
    SELECT id, status FROM generation_tasks
    WHERE COALESCE(user_relay, 0) = 1
      AND COALESCE(client_direct, 0) = 0
      AND status IN ('submitted', 'queued', 'in_progress')
      AND datetime(updated_at) <= datetime('now', ?)
    ORDER BY updated_at ASC
    LIMIT ?
  `).all(`-${USER_RELAY_SWEEP_STALE_SEC} seconds`, USER_RELAY_SWEEP_BATCH) as Array<{ id: number; status: string }>
  for (const row of stale) {
    const owned = relaySweepOwned.get(row.id)
    if (owned && now - owned.polledAt < USER_RELAY_SWEEP_MS) continue
    picked.set(row.id, row)
  }

  const rows = [...picked.values()].slice(0, USER_RELAY_SWEEP_BATCH)
  let completed = 0
  let failed = 0
  let cursor = 0
  const workerCount = Math.min(USER_RELAY_SWEEP_CONCURRENCY, rows.length)
  async function worker() {
    while (cursor < rows.length) {
      const row = rows[cursor++]
      await advanceServerGenerationTask(row.id)
      const after = db.prepare(`SELECT status, updated_at FROM generation_tasks WHERE id = ?`).get(row.id) as { status: string; updated_at: string } | undefined
      if (!after || !ACTIVE_PRE_IMPORT.includes(after.status)) {
        relaySweepOwned.delete(row.id)
      } else {
        relaySweepOwned.set(row.id, { updatedAt: String(after.updated_at), polledAt: now })
      }
      if (after?.status === 'completed' && row.status !== 'completed') completed += 1
      if (after?.status === 'failed' && row.status !== 'failed') failed += 1
    }
  }
  if (workerCount > 0) await Promise.all(Array.from({ length: workerCount }, () => worker()))
  if (completed > 0 || failed > 0) {
    console.log(`[generations] 中转后台轮询：完成 ${completed}，失败 ${failed}`)
  }
  return { checked: rows.length, completed, failed }
}

let userRelaySweepRunning = false

/** 进程内定时推进中转任务。多进程时只在 0 号进程跑，避免同一任务被重复打到上游。 */
export function startUserRelaySweep(): () => void {
  const enabled = process.env.exec_mode !== 'cluster_mode'
    && (!process.env.NODE_APP_INSTANCE || process.env.NODE_APP_INSTANCE === '0')
  if (!enabled) {
    console.log('[generations] 中转后台轮询未启动：多进程只在 0 号进程查上游，避免重复计费')
    return () => {}
  }

  const run = () => {
    if (userRelaySweepRunning) return
    userRelaySweepRunning = true
    sweepUserRelayTasks()
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[generations] 中转后台轮询失败：${message}`)
      })
      .finally(() => { userRelaySweepRunning = false })
  }

  const timer = setInterval(run, USER_RELAY_SWEEP_MS)
  const kick = setTimeout(run, 1_000)
  timer.unref()
  kick.unref()
  console.log(`[generations] 中转后台轮询已启动：每 ${USER_RELAY_SWEEP_MS / 1000}s 推进超过 ${USER_RELAY_SWEEP_STALE_SEC}s 无人查询的任务`)
  return () => {
    clearInterval(timer)
    clearTimeout(kick)
  }
}

/** 页面关掉后也要清掉卡住的直连任务，不依赖下一次进程重启。 */
export function startClientDirectOrphanSweep(): () => void {
  const timer = setInterval(() => {
    try { sweepClientDirectOrphans() } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[generations] 直连孤儿清理失败：${message}`)
    }
  }, CLIENT_DIRECT_ORPHAN_SWEEP_MS)
  timer.unref()
  return () => clearInterval(timer)
}

export function sweepOrphanTasks(): void {
  const stuckDirect = sweepClientDirectOrphans()
  // 1. importing 复位：async 凭 provider_task_id 走轮询重入（重复转存仅浪费存储，objectKey uuid 防脏数据）
  const importing = db.prepare(`
    SELECT t.id, t.provider_task_id, t.channel_model_id FROM generation_tasks t
    WHERE t.status = 'importing' AND COALESCE(t.client_direct, 0) = 0
  `).all() as any[]
  for (const t of importing) {
    if (t.provider_task_id) {
      db.prepare(`UPDATE generation_tasks SET status = 'in_progress', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(t.id)
    } else {
      const task = loadTask(t.id)
      if (task?.logical_model_id) failCurrentRouteAndContinue(task, 'RESTART_LOST', '服务重启导致当前渠道结果丢失')
      else failTaskAndRefund(t.id, 'RESTART_LOST', '服务重启导致结果丢失，已自动退款')
    }
  }

  // 2. async 进行中且有 provider_task_id → 后台轮询会继续查上游（不依赖页面），
  //    但超龄（>ASYNC_TASK_TIMEOUT_MIN）仍无终态 → 失败退款：
  //    覆盖上游集群故障丢任务等卡死兜底，与轮询路径同口径
  const staleAsync = db.prepare(`
    SELECT t.id FROM generation_tasks t
    WHERE t.status IN ('submitted','queued','in_progress')
      AND COALESCE(t.client_direct, 0) = 0
      AND t.provider_task_id IS NOT NULL AND t.provider_task_id != ''
      AND t.created_at <= datetime('now', '-${ASYNC_TASK_TIMEOUT_MIN} minutes')
  `).all() as any[]
  for (const t of staleAsync) {
    const attempt = db.prepare(`SELECT id FROM generation_route_attempts WHERE task_id = ? AND status = 'started' ORDER BY attempt_no DESC LIMIT 1`).get(t.id) as any
    if (attempt) finishRouteAttempt(attempt.id, 'failed', 'TASK_TIMEOUT', '任务超时，无法确认上游最终状态')
    failTaskAndRefund(t.id, 'TASK_TIMEOUT', '任务超时未返回结果，已自动退款')
  }

  // 3. 无上游任务号的服务端任务：调用已经开始的维持失败，避免重启后重复扣上游；
  //    服务器中转若还没有 started 尝试，说明只是槽满没发出去，重启后补派发。
  const orphans = db.prepare(`
    SELECT t.id, t.channel_model_id FROM generation_tasks t
    WHERE t.status IN ('submitted','queued','in_progress')
      AND COALESCE(t.client_direct, 0) = 0
      AND (t.provider_task_id IS NULL OR t.provider_task_id = '')
  `).all() as any[]
  let orphanFailed = 0
  let orphanResumed = 0
  for (const t of orphans) {
    const task = loadTask(t.id)
    if (task?.logical_model_id) {
      const started = db.prepare(`
        SELECT id FROM generation_route_attempts
        WHERE task_id = ? AND status = 'started' LIMIT 1
      `).get(task.id)
      if (task.user_relay && !started) {
        dispatchRoutedTask(task.id, task.user_id)
        orphanResumed++
      } else if (task.channel_model_id) {
        failCurrentRouteAndContinue(task, 'RESTART_LOST', '服务重启导致当前渠道调用中断')
        orphanFailed++
      } else {
        dispatchRoutedTask(task.id, task.user_id)
        orphanResumed++
      }
    } else {
      failTaskAndRefund(t.id, 'RESTART_LOST', '服务重启导致任务中断，已自动退款')
      orphanFailed++
    }
  }

  if (importing.length > 0 || orphanFailed > 0 || orphanResumed > 0 || staleAsync.length > 0 || stuckDirect > 0) {
    console.log(`[generations] 启动清扫：importing 复位 ${importing.length} 条，中断任务标失败 ${orphanFailed} 条，未发出的任务补派发 ${orphanResumed} 条，超时任务标失败 ${staleAsync.length} 条，直连任务号丢失 ${stuckDirect} 条`)
  }
}

/** 优雅停机：等待在途同步任务落库（最多 10s） */
export async function waitForSyncTasks(): Promise<void> {
  const tasks = [...routeInFlight.values()]
  if (tasks.length === 0) return
  console.log(`[generations] 等待 ${tasks.length} 个同步渠道在途任务完成…`)
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ])
}
