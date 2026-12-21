import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { requireVideoPermission } from '../middleware/generationAccess.js'
import { resolveKeyPlain } from '../utils/crypto.js'
import { yuanFromCredits } from '../db/channelPrices.js'
import { roundCredits } from '../utils/credits.js'
import { isLocalFileUrl, isStoredUrl, importVideoFromUrl, readLocalImage } from '../utils/storage.js'
import { getAdapter } from '../providers/index.js'
import type { ProviderRuntimeConfig } from '../providers/types.js'
import {
  buildHappyWanBody, buildToapisVideoRequest, composePrompt, isHappyWanModel, MAGI_MODEL, mediaCaps, referenceLimits,
  SEEDANCE_25_MODEL, validateReferences,
  type PromptPart, type VideoAdapterFamily, type VideoGenRequest, type VideoReference, type VideoTaskView,
} from '../providers/videoProtocol.js'

export const videosRouter = Router()
videosRouter.use(authMiddleware, requireVideoPermission)

interface VideoCaps {
  resolutions?: string[]
  aspectRatios?: string[]
  durationMin?: number
  durationMax?: number
  smartDuration?: boolean
  audio?: boolean
  maxPromptChars?: number
  promptExpansionModes?: string[]
  promptExpansionDefault?: string
}

function readCaps(raw: string | null): VideoCaps {
  try { return JSON.parse(raw || '{}') } catch { return {} }
}

function taskNo(): string {
  const bj = new Date(Date.now() + 8 * 3600 * 1000)
  const p2 = (n: number) => String(n).padStart(2, '0')
  const stamp = `${bj.getUTCFullYear()}${p2(bj.getUTCMonth() + 1)}${p2(bj.getUTCDate())}${p2(bj.getUTCHours())}${p2(bj.getUTCMinutes())}${p2(bj.getUTCSeconds())}`
  return `vid-${stamp}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`
}

function missingKeyMessage(adapter: string): string {
  if (adapter === 'bailian_video') return '未配置百炼 API Key。请在模型配置的百炼渠道里填写'
  if (adapter === 'kling_video') return '未配置可灵 API Key。请在模型配置的可灵渠道里填写'
  if (adapter === 'seedance_video') return '未配置 Seedance API Key。请在模型配置的 Seedance 渠道里填写'
  if (adapter === 'minimax_image' || adapter === 'minimax_video') return '未配置 MiniMax API Key。请在模型配置的 MiniMax 渠道里填写'
  if (adapter === 'toapis') return '未配置 ToAPIs API Key。请在模型配置的 ToAPIs 渠道里填写'
  return '未配置 API Key。请在模型配置的对应渠道里填写'
}

function videoFamily(adapter: string | undefined, code: string): VideoAdapterFamily {
  if (code === MAGI_MODEL) return 'magi'
  if (code === SEEDANCE_25_MODEL) return 'seedance25'
  if (isHappyWanModel(code)) return 'happywan'
  if (adapter === 'minimax_image' || adapter === 'minimax_video' || code.startsWith('minimax-')) return 'minimax'
  if (adapter === 'seedance_video' || code.startsWith('seedance')) return 'seedance'
  if (adapter === 'kling_video' || code.startsWith('kling-')) return 'kling'
  if (adapter === 'bailian_video') return 'wan'
  return 'wan'
}

function videoAdapterCode(adapter: string): string {
  return adapter === 'minimax_image' ? 'minimax_video' : adapter
}

function loadKey(providerId: number, keyId?: number): { keyId: number; plain: string } | null {
  const row = (keyId === undefined
    ? db.prepare(`SELECT * FROM api_provider_keys WHERE provider_id = ? AND status = 'active' ORDER BY priority ASC, id ASC LIMIT 1`).get(providerId)
    : db.prepare(`SELECT * FROM api_provider_keys WHERE provider_id = ? AND id = ?`).get(providerId, keyId)
  ) as { id: number; encrypted_key: string; key_iv: string; key_tag: string } | undefined
  if (!row) return null
  try {
    const plain = resolveKeyPlain(row).trim()
    return plain ? { keyId: row.id, plain } : null
  } catch {
    return null
  }
}

interface ChannelPick {
  modelId: number
  modelCode: string
  providerId: number
  providerCode: string
  providerName: string
  baseUrl: string
  adapter: string
  keyId: number | null
  apiKey: string
}

function listRoutes(logicalId: number): Array<Omit<ChannelPick, 'keyId' | 'apiKey'> & { key: ReturnType<typeof loadKey> }> {
  const rows = db.prepare(`
    SELECT m.id AS model_id, m.model_id AS model_code, p.id AS provider_id, p.code AS provider_code,
           p.name AS provider_name, p.base_url, p.adapter
    FROM ai_models m
    JOIN api_providers p ON p.id = m.provider_id
    WHERE m.logical_model_id = ? AND m.supports_video = 1 AND m.status = 'active' AND m.route_enabled = 1
      AND p.status = 'active'
    ORDER BY m.route_priority ASC, m.id ASC
  `).all(logicalId) as any[]
  return rows.map((row) => ({
    modelId: row.model_id,
    modelCode: row.model_code,
    providerId: row.provider_id,
    providerCode: row.provider_code,
    providerName: row.provider_name,
    baseUrl: row.base_url,
    adapter: row.adapter,
    key: loadKey(row.provider_id),
  }))
}

function creditsFor(providerId: number, logicalId: number, resolution: string): number | null {
  const row = db.prepare(`
    SELECT credits FROM channel_model_prices
    WHERE provider_id = ? AND logical_model_id = ? AND resolution = ?
  `).get(providerId, logicalId, resolution) as { credits: number | null } | undefined
  if (!row || row.credits === null || row.credits === undefined) return null
  const credits = Number(row.credits)
  return Number.isFinite(credits) ? credits : null
}

function serializeTask(row: any) {
  let media: unknown = []
  try { media = JSON.parse(row.input_media || '[]') } catch { media = [] }
  return {
    id: row.id,
    taskNo: row.task_no,
    logicalModelId: row.logical_model_id,
    model: row.model_code || row.provider_code,
    providerName: row.provider_name || '',
    mode: row.mode,
    prompt: row.prompt,
    resolution: row.resolution,
    ratio: row.ratio,
    duration: row.duration,
    audio: !!row.audio,
    promptExpansionMode: row.prompt_expansion_mode || '',
    inputMedia: media,
    resultUrl: row.result_url || '',
    status: row.status,
    progress: row.progress ?? 0,
    errorMessage: row.error_message || '',
    pointsCost: Number(row.points_cost) || 0,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  }
}

const taskSelect = `
  SELECT t.*, m.model_id AS model_code, p.name AS provider_name
  FROM video_tasks t
  LEFT JOIN ai_models m ON m.id = t.channel_model_id
  LEFT JOIN api_providers p ON p.id = t.channel_provider_id
`

function refund(taskId: number, message: string): void {
  const task = db.prepare(`SELECT * FROM video_tasks WHERE id = ?`).get(taskId) as any
  if (!task || task.status === 'completed' || task.status === 'failed') return
  const cost = Number(task.points_cost) || 0
  db.transaction(() => {
    let balance: number | null = null
    if (cost > 0) {
      const user = db.prepare(`SELECT points FROM users WHERE id = ?`).get(task.user_id) as { points: number } | undefined
      balance = roundCredits((Number(user?.points) || 0) + cost)
      db.prepare(`UPDATE users SET points = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(balance, task.user_id)
      db.prepare(`
        INSERT INTO points_transactions (user_id, amount, balance_after, reason, reference_type, reference_id, note, created_at)
        VALUES (?, ?, ?, 'refund', 'video_task', ?, '视频生成失败退款', CURRENT_TIMESTAMP)
      `).run(task.user_id, cost, balance, taskId)
    }
    db.prepare(`
      UPDATE video_tasks
      SET status = 'failed', progress = 0, points_cost = 0, error_message = ?, updated_at = CURRENT_TIMESTAMP, completed_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status NOT IN ('completed', 'failed')
    `).run(message.slice(0, 500), taskId)
  })()
}

async function upstreamMedia(url: string, kind: 'image' | 'video' | 'audio'): Promise<string> {
  const missing = kind === 'video' ? '请先上传参考视频' : kind === 'audio' ? '请先上传参考音频' : '请先上传参考图'
  if (!isStoredUrl(url)) throw new Error(missing)
  if (!isLocalFileUrl(url)) return url
  if (kind === 'video') throw new Error('参考视频需要公网地址，请在存储里改用 OSS')
  const file = await readLocalImage(url)
  if (!file) throw new Error(kind === 'audio' ? '参考音频不存在或已删除' : '参考图不存在或已删除')
  return `data:${file.mimeType};base64,${file.buffer.toString('base64')}`
}

function parseMode(value: unknown): 'text' | 'reference' | null {
  if (value === 'text' || value === 'reference') return value
  return null
}

function parseParts(value: unknown): PromptPart[] {
  if (!Array.isArray(value)) return []
  const parts: PromptPart[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const type = (item as { type?: string }).type
    if (type === 'text') parts.push({ type: 'text', text: String((item as { text?: string }).text || '') })
    else if (type === 'image' || type === 'video' || type === 'audio') parts.push({ type, index: Number((item as { index?: number }).index) })
  }
  return parts
}

function parseReferences(value: unknown): VideoReference[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const kind = (item as { kind?: string }).kind
    const url = String((item as { url?: string }).url || '')
    if ((kind !== 'image' && kind !== 'video' && kind !== 'audio') || !url) return []
    const duration = Number((item as { duration?: number }).duration)
    return [{ kind, url, duration: Number.isFinite(duration) ? duration : undefined }]
  })
}

function runtimeOf(channel: ChannelPick): ProviderRuntimeConfig {
  return {
    providerId: channel.providerId,
    code: channel.providerCode,
    name: channel.providerName,
    baseUrl: channel.baseUrl,
    apiKey: channel.apiKey,
    keyId: channel.keyId ?? undefined,
  }
}

function videoAdapter(code: string) {
  const adapter = getAdapter(code) as any
  if (typeof adapter.submitVideo !== 'function' || typeof adapter.queryVideo !== 'function') {
    throw new Error(`渠道协议「${code}」不支持视频`)
  }
  return adapter as {
    submitVideo(req: VideoGenRequest, ctx: ProviderRuntimeConfig): Promise<{ providerTaskId: string }>
    queryVideo(id: string, ctx: ProviderRuntimeConfig): Promise<VideoTaskView>
  }
}

const polling = new Set<number>()

export async function advanceVideoTask(taskId: number): Promise<void> {
  if (polling.has(taskId)) return
  const task = db.prepare(`SELECT * FROM video_tasks WHERE id = ?`).get(taskId) as any
  if (!task || task.status === 'completed' || task.status === 'failed') return
  if (!task.provider_task_id) {
    const age = Date.now() - Date.parse(String(task.created_at).replace(' ', 'T') + 'Z')
    if (Number.isFinite(age) && age > 2 * 60 * 1000) refund(taskId, '提交中断，未拿到上游任务号')
    return
  }
  polling.add(taskId)
  try {
    const provider = db.prepare(`SELECT * FROM api_providers WHERE id = ?`).get(task.channel_provider_id) as any
    const model = db.prepare(`SELECT model_id FROM ai_models WHERE id = ?`).get(task.channel_model_id) as { model_id: string } | undefined
    if (!provider || !model) {
      refund(taskId, '渠道已删除')
      return
    }
    const toapis = provider.adapter === 'toapis'
    if (toapis && Date.now() - Date.parse(`${task.updated_at.replace(' ', 'T')}Z`) < 5000) return
    const key = loadKey(provider.id, toapis ? task.provider_key_id ?? undefined : undefined)
    if (!key) return
    const channel: ChannelPick = {
      modelId: task.channel_model_id,
      modelCode: model.model_id,
      providerId: provider.id,
      providerCode: provider.code,
      providerName: provider.name,
      baseUrl: provider.base_url,
      adapter: provider.adapter,
      keyId: key.keyId,
      apiKey: key.plain,
    }
    if (toapis) db.prepare(`UPDATE video_tasks SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(taskId)
    const view = await videoAdapter(videoAdapterCode(provider.adapter)).queryVideo(task.provider_task_id, runtimeOf(channel))
    if (view.status === 'failed') {
      refund(taskId, view.errorMessage || '生成失败')
      return
    }
    if (view.status === 'completed') {
      const sourceUrl = view.videoUrl || view.fallbackVideoUrl
      if (!sourceUrl) {
        refund(taskId, '上游未返回视频地址')
        return
      }
      try {
        const input = { userId: task.user_id, taskNo: task.task_no, sourceUrl }
        const stored = await importVideoFromUrl(input).catch((error: unknown) => {
          if (!view.fallbackVideoUrl || view.fallbackVideoUrl === sourceUrl) throw error
          return importVideoFromUrl({ ...input, sourceUrl: view.fallbackVideoUrl })
        })
        db.prepare(`
          UPDATE video_tasks
          SET status = 'completed', progress = 100, result_url = ?, error_message = '', updated_at = CURRENT_TIMESTAMP, completed_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status NOT IN ('completed', 'failed')
        `).run(stored.url, taskId)
      } catch (error: any) {
        db.prepare(`
          UPDATE video_tasks SET status = 'in_progress', progress = 90, error_message = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status NOT IN ('completed', 'failed')
        `).run(String(error?.message || '视频转存失败，将重试').slice(0, 500), taskId)
      }
      return
    }
    db.prepare(`
      UPDATE video_tasks SET status = ?, progress = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status NOT IN ('completed', 'failed')
    `).run(view.status, view.progress, taskId)
  } catch (error: any) {
    console.error(`[video] poll ${taskId} failed:`, error?.message || error)
  } finally {
    polling.delete(taskId)
  }
}

export async function sweepVideoTasks(): Promise<void> {
  const rows = db.prepare(`
    SELECT id FROM video_tasks
    WHERE status IN ('submitted', 'queued', 'in_progress')
    ORDER BY id ASC LIMIT 20
  `).all() as Array<{ id: number }>
  for (const row of rows) await advanceVideoTask(row.id)
}

export function startVideoSweep(): () => void {
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    sweepVideoTasks().catch((error) => {
      console.error('[video] sweep failed:', error?.message || error)
    }).finally(() => { running = false })
  }, 15_000)
  timer.unref?.()
  return () => clearInterval(timer)
}

videosRouter.get('/models', (_req, res) => {
  try {
  const rows = db.prepare(`
    SELECT id, code, name, default_params
    FROM ai_logical_models
    WHERE kind = 'video' AND status = 'active' AND deleted_at IS NULL
    ORDER BY id ASC
  `).all() as any[]
  const models = rows.map((row) => {
    const caps = readCaps(row.default_params)
    const routes = listRoutes(row.id)
    const priced = routes.find((route) => route.key) || routes[0]
    const resolutions = caps.resolutions ?? []
    const credits: Record<string, number> = {}
    if (priced) {
      for (const resolution of resolutions) {
        const value = creditsFor(priced.providerId, row.id, resolution)
        if (value !== null) credits[resolution] = value
      }
    }
    const family = videoFamily(priced?.adapter, String(row.code))
    const ready = routes.some((route) => route.key)
    if ((family === 'seedance' || family === 'minimax') && !ready) return null
    const limits = referenceLimits(family, row.code)
    const media = mediaCaps(family)
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      resolutions,
      aspectRatios: caps.aspectRatios ?? [],
      durationMin: caps.durationMin ?? 2,
      durationMax: caps.durationMax ?? 30,
      smartDuration: !!caps.smartDuration,
      audio: !!caps.audio,
      maxPromptChars: caps.maxPromptChars ?? 20000,
      lastFrame: false,
      referenceAudio: false,
      refImageMax: media.refImageMax,
      refVideoCountMax: media.refVideoCountMax,
      refAudioCountMax: media.refAudioCountMax,
      refCombinedMax: media.refCombinedMax,
      refVideoMin: limits.refVideoMin,
      refVideoMax: limits.refVideoMax,
      refVideoTotalMax: limits.refVideoTotalMax,
      refAudioMin: media.refAudioMin,
      refAudioMax: media.refAudioMax,
      refAudioTotalMax: media.refAudioTotalMax,
      imageMaxMb: media.imageMaxMb,
      videoMaxMb: media.videoMaxMb,
      audioMaxMb: media.audioMaxMb,
      imageMinPx: media.imageMinPx,
      imageMaxPx: media.imageMaxPx,
      aspectMin: media.aspectMin,
      aspectMax: media.aspectMax,
      promptExpansionModes: caps.promptExpansionModes ?? [],
      promptExpansionDefault: caps.promptExpansionDefault || 'balanced',
      credits,
      ready,
      family,
    }
  }).filter((item) => item)
  res.json({ success: true, data: models })
  } catch (error: any) {
    console.error('[video] models failed:', error?.message || error)
    res.status(500).json({ success: false, error: '加载视频模型失败' })
  }
})

videosRouter.get('/', async (req: AuthRequest, res) => {
  const rows = db.prepare(`${taskSelect} WHERE t.user_id = ? ORDER BY t.id DESC LIMIT 40`).all(req.user!.userId) as any[]
  const pending = rows.filter((row) => ['submitted', 'queued', 'in_progress'].includes(row.status)).slice(0, 8)
  await Promise.all(pending.map((row) => advanceVideoTask(row.id)))
  const fresh = db.prepare(`${taskSelect} WHERE t.user_id = ? ORDER BY t.id DESC LIMIT 40`).all(req.user!.userId) as any[]
  res.json({ success: true, data: fresh.map(serializeTask) })
})

videosRouter.get('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const row = db.prepare(`${taskSelect} WHERE t.id = ? AND t.user_id = ?`).get(id, req.user!.userId) as any
  if (!row) { res.status(404).json({ success: false, error: '任务不存在' }); return }
  if (['submitted', 'queued', 'in_progress'].includes(row.status)) await advanceVideoTask(id)
  const fresh = db.prepare(`${taskSelect} WHERE t.id = ?`).get(id) as any
  res.json({ success: true, data: serializeTask(fresh) })
})

videosRouter.post('/', async (req: AuthRequest, res) => {
  try {
    const body = req.body || {}
    if (body.mode === 'image' || body.firstFrameUrl || body.lastFrameUrl) {
      res.status(400).json({ success: false, error: '首尾帧图生视频已下线，请改用参考生视频' })
      return
    }
    if (body.key || body.apiKey || body.api_key) {
      res.status(400).json({ success: false, error: 'API Key 不能由页面提交' })
      return
    }
    const logicalId = Number(body.logicalModelId)
    const logical = db.prepare(`
      SELECT * FROM ai_logical_models WHERE id = ? AND kind = 'video' AND status = 'active' AND deleted_at IS NULL
    `).get(logicalId) as any
    if (!logical) { res.status(404).json({ success: false, error: '视频模型不存在或已停用' }); return }
    const caps = readCaps(logical.default_params)
    const resolution = String(body.resolution || caps.resolutions?.[0] || '')
    if (!caps.resolutions?.includes(resolution)) {
      res.status(400).json({ success: false, error: `不支持分辨率 ${resolution}` })
      return
    }
    const supportsText = logical.code === MAGI_MODEL || logical.code === SEEDANCE_25_MODEL || isHappyWanModel(logical.code)
    const mode = parseMode(body.mode)
    if (!mode || (mode === 'text' && !supportsText)) {
      res.status(400).json({ success: false, error: supportsText ? '请选择文生视频或多模态参考生视频' : '该模型只支持参考生视频' })
      return
    }
    const ratio = String(body.ratio || caps.aspectRatios?.[0] || '')
    if (caps.aspectRatios?.length && !caps.aspectRatios.includes(ratio)) {
      res.status(400).json({ success: false, error: `不支持比例 ${ratio}` })
      return
    }
    const duration = Number(supportsText ? body.duration ?? 5 : body.duration)
    const smart = duration === -1
    if (smart && !caps.smartDuration) {
      res.status(400).json({ success: false, error: '该模型不支持智能时长' })
      return
    }
    if (!smart && (!Number.isInteger(duration) || duration < (caps.durationMin ?? 2) || duration > (caps.durationMax ?? 30))) {
      res.status(400).json({ success: false, error: `时长需在 ${caps.durationMin ?? 2}–${caps.durationMax ?? 30} 秒` })
      return
    }
    const prompt = String(body.prompt || '')
    const parts = parseParts(body.parts)
    const references = parseReferences(body.references)
    if (mode === 'text' && (references.length || parts.length)) {
      res.status(400).json({ success: false, error: '文生视频只接收文本提示词' })
      return
    }
    const expansion = typeof body.promptExpansionMode === 'string' ? body.promptExpansionMode : ''
    if (expansion && logical.code !== 'minimax-h3-max') {
      res.status(400).json({ success: false, error: '只有 MiniMax H3 Max 可以设置提示词扩写' })
      return
    }
    if (expansion && !['disabled', 'balanced', 'quality'].includes(expansion)) {
      res.status(400).json({ success: false, error: '提示词扩写仅支持关闭、均衡或质量优先' })
      return
    }
    const routes = listRoutes(logical.id)
    const channel = routes.find((route) => route.key)
    if (!channel || !channel.key) {
      const adapter = routes[0]?.adapter
      res.status(400).json({ success: false, error: routes.length ? missingKeyMessage(adapter) : '该模型没有可用渠道' })
      return
    }
    const family = videoFamily(channel.adapter, String(logical.code))
    const toapis = channel.adapter === 'toapis'
    let officialPrompt = prompt.trim()
    if (mode === 'reference') {
      const invalid = validateReferences(family, references, logical.code)
      if (invalid) { res.status(400).json({ success: false, error: invalid }); return }
      try {
        officialPrompt = composePrompt(family, parts.length ? parts : [{ type: 'text', text: prompt }])
      } catch (error: any) {
        res.status(400).json({ success: false, error: error?.message || '提示词引用无效' })
        return
      }
    }
    if (mode === 'text' && !officialPrompt) {
      res.status(400).json({ success: false, error: '请填写提示词' })
      return
    }
    if (mode === 'reference' && family !== 'seedance25' && family !== 'happywan' && !officialPrompt.trim()) {
      res.status(400).json({ success: false, error: '请填写提示词或用 @ 引用素材' })
      return
    }
    if (!toapis && Array.from(officialPrompt).length > (caps.maxPromptChars ?? 20000)) {
      res.status(400).json({ success: false, error: `提示词最长 ${caps.maxPromptChars ?? 20000} 字` })
      return
    }
    const credits = creditsFor(channel.providerId, logical.id, resolution)
    const pointsCost = credits === null ? 0 : roundCredits(yuanFromCredits(credits))
    const userId = req.user!.userId
    const request: VideoGenRequest = {
      model: channel.modelCode,
      prompt: officialPrompt,
      mode,
      resolution,
      ratio,
      duration,
      audio: caps.audio ? body.audio !== false : false,
      promptExpansionMode: expansion || undefined,
      parts: mode === 'reference' && parts.length ? parts : undefined,
      references: mode === 'reference' ? references : undefined,
    }
    if (toapis || family === 'happywan') {
      try {
        if (toapis) buildToapisVideoRequest(request)
        else buildHappyWanBody(request)
        for (const { url, kind } of references) {
          if (isLocalFileUrl(url) && !url.startsWith(`/api/files/inputs/${userId}/`)) throw new Error('请重新上传参考素材')
          if (!isStoredUrl(url)) throw new Error('请先上传参考素材')
          if (isLocalFileUrl(url) && /%|\\|\/\.\.?\//.test(url)) throw new Error('参考素材路径无效')
          if (!toapis && kind === 'video' && isLocalFileUrl(url)) throw new Error('参考视频需要公网地址，请在存储里改用 OSS')
        }
      } catch (error: any) {
        res.status(400).json({ success: false, error: error.message })
        return
      }
    }
    let taskId = 0
    try {
      const created = db.transaction(() => {
        const user = db.prepare(`SELECT points FROM users WHERE id = ?`).get(userId) as { points: number } | undefined
        if (!user) throw Object.assign(new Error('用户不存在'), { status: 404 })
        const balance = roundCredits(Number(user.points) || 0)
        if (pointsCost > 0 && balance < pointsCost) {
          throw Object.assign(new Error(`积分不足，需要 ${pointsCost}，当前 ${balance}`), { status: 402 })
        }
        const nextBalance = roundCredits(balance - pointsCost)
        const number = taskNo()
        const inserted = db.prepare(`
          INSERT INTO video_tasks (
            task_no, user_id, logical_model_id, channel_model_id, channel_provider_id, provider_code, provider_key_id,
            mode, prompt, resolution, ratio, duration, audio, prompt_expansion_mode, input_media, status, progress, points_cost
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', 0, ?)
        `).run(
          number, userId, logical.id, channel.modelId, channel.providerId, channel.providerCode, channel.key!.keyId,
          mode, officialPrompt, resolution, ratio, smart ? -1 : duration, body.audio === false ? 0 : 1,
          expansion || null, JSON.stringify(references), pointsCost,
        )
        const id = Number(inserted.lastInsertRowid)
        if (pointsCost > 0) {
          db.prepare(`UPDATE users SET points = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(nextBalance, userId)
          db.prepare(`
            INSERT INTO points_transactions (user_id, amount, balance_after, reason, reference_type, reference_id, note, created_at)
            VALUES (?, ?, ?, 'video_generation', 'video_task', ?, '', CURRENT_TIMESTAMP)
          `).run(userId, -pointsCost, nextBalance, id)
        }
        return { id, number }
      })()
      taskId = created.id
    } catch (error: any) {
      res.status(error.status || 500).json({ success: false, error: error.status ? error.message : '创建任务失败' })
      return
    }

    try {
      if (!toapis && request.references) {
        request.references = await Promise.all(request.references.map(async (item) => ({ ...item, url: await upstreamMedia(item.url, item.kind) })))
      }
      const submitted = await videoAdapter(videoAdapterCode(channel.adapter)).submitVideo(request, runtimeOf({
        modelId: channel.modelId,
        modelCode: channel.modelCode,
        providerId: channel.providerId,
        providerCode: channel.providerCode,
        providerName: channel.providerName,
        baseUrl: channel.baseUrl,
        adapter: channel.adapter,
        keyId: channel.key.keyId,
        apiKey: channel.key.plain,
      }))
      db.prepare(`
        UPDATE video_tasks SET provider_task_id = ?, status = 'queued', progress = 10, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(submitted.providerTaskId, taskId)
    } catch (error: any) {
      refund(taskId, error?.message || '提交失败')
      res.status(502).json({ success: false, error: error?.message || '提交失败' })
      return
    }
    const row = db.prepare(`${taskSelect} WHERE t.id = ?`).get(taskId)
    res.json({ success: true, data: serializeTask(row) })
  } catch (error: any) {
    console.error('[video] create failed:', error?.message || error)
    res.status(500).json({ success: false, error: '创建视频任务失败' })
  }
})
