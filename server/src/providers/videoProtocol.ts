/**
 * 视频生成请求体与任务响应解析。
 * 不发网络请求，方便在没有 Key 时做单测。
 */

export type VideoMode = 'text' | 'image' | 'reference'
export type VideoAdapterFamily = 'wan' | 'happywan' | 'kling' | 'seedance' | 'minimax' | 'magi' | 'seedance25'

export interface VideoReference {
  kind: 'image' | 'video' | 'audio'
  url: string
  /** 秒。参考视频、参考音频必填，用来卡住时长上限。 */
  duration?: number
}

/** 提示词片段。图片/视频/音频的 index 是该类型里的序号（从 1 开始），对应上传顺序，不是内部素材 id。 */
export interface PromptPart {
  type: 'text' | 'image' | 'video' | 'audio'
  text?: string
  index?: number
}

export interface VideoGenRequest {
  model: string
  prompt: string
  mode: VideoMode
  resolution: string
  ratio?: string
  /** 秒；万相可传 -1 表示智能时长 */
  duration: number
  audio?: boolean
  firstFrameUrl?: string
  lastFrameUrl?: string
  references?: VideoReference[]
  parts?: PromptPart[]
  /** 仅 MiniMax H3 Max。disabled / balanced / quality。不传则不带 extra。 */
  promptExpansionMode?: string
}

export const WAN_REF_IMAGE_MAX = 10
export const WAN_REF_VIDEO_MAX = 5
export const KLING_REF_COMBINED_MAX = 15
export const KLING_FLASH_MODEL = 'kling-4.0-flash'

/** 第三方网关默认根地址。只保留 origin，不拼 /v1。 */
export const SEEDANCE_DEFAULT_BASE = 'https://tk.jlyy.wang'
export const SEEDANCE_TASKS_PATH = '/api/v3/contents/generations/tasks'
export const SEEDANCE_RESOLUTIONS = ['480p', '720p', '1080p', '4k'] as const
export const SEEDANCE_RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'] as const
/** 成片时长。网关只要求落在合法范围；与 Seedance 2.0 公开取值对齐为 4–15 秒，-1 为自动。 */
export const SEEDANCE_DURATION_MIN = 4
export const SEEDANCE_DURATION_MAX = 15
export const SEEDANCE_REF_IMAGE_MAX = 9
export const SEEDANCE_REF_VIDEO_MAX = 3
export const SEEDANCE_REF_AUDIO_MAX = 3
const SEEDANCE_REF_MIN_SECONDS = 2
const SEEDANCE_REF_MAX_SECONDS = 15

export const MAGI_MODEL = 'magi-2'
export const TOAPIS_VIDEO_TASKS_PATH = '/v1/videos/generations'
export const MAGI_VIDEO_PARAMS = {
  resolutions: ['1080p'],
  aspectRatios: ['16:9', '21:9', '4:3', '1:1', '3:4', '9:16'],
  durationMin: 4,
  durationMax: 30,
  smartDuration: false,
  audio: true,
  maxPromptChars: 8000,
}

export const SEEDANCE_25_MODEL = 'seedance-2-5'
export const SEEDANCE_25_VIDEO_PARAMS = {
  resolutions: ['720p', '480p', '1080p', '4k'],
  aspectRatios: [...SEEDANCE_RATIOS],
  durationMin: 4,
  durationMax: 30,
  smartDuration: true,
  audio: true,
  maxPromptChars: 20000,
}

export const HAPPYWAN_MODEL = 'happywan'
export const HAPPYWAN_MODELS = ['happywan', 'happywan-prime'] as const
export const HAPPYWAN_VIDEO_PARAMS = {
  resolutions: ['480P', '720P', '1080P'],
  aspectRatios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
  durationMin: 2,
  durationMax: 45,
  smartDuration: true,
  audio: true,
  maxPromptChars: 25000,
}

export function isHappyWanModel(model: string): boolean {
  return (HAPPYWAN_MODELS as readonly string[]).includes(model)
}

interface ReferenceLimits {
  lastFrame: boolean
  lastFrameError?: string
  refVideoMin: number
  refVideoMax: number
  refVideoTotalMax: number
  refEachError: string
  refTotalError: string
}

interface KlingProfile extends ReferenceLimits {
  resolutions: Array<'720p' | '1080p'>
  durationMin: number
  durationMax: number
  resolutionError: string
  durationError: string
  lastFrameError: string
}

const KLING_40: KlingProfile = {
  resolutions: ['720p', '1080p'],
  durationMin: 3,
  durationMax: 30,
  lastFrame: true,
  refVideoMin: 3,
  refVideoMax: 30,
  refVideoTotalMax: 30,
  resolutionError: '可灵 4.0 只支持 720P / 1080P',
  durationError: '可灵 4.0 时长需在 3–30 秒',
  lastFrameError: '',
  refEachError: '可灵参考视频每段需在 3–30 秒',
  refTotalError: '可灵参考视频总时长不超过 30 秒',
}

const KLING_FLASH: KlingProfile = {
  resolutions: ['720p'],
  durationMin: 3,
  durationMax: 20,
  lastFrame: false,
  refVideoMin: 3,
  refVideoMax: 20,
  refVideoTotalMax: 20,
  resolutionError: '可灵 4.0 Flash 只支持 720P',
  durationError: '可灵 4.0 Flash 时长需在 3–20 秒',
  lastFrameError: '可灵 4.0 Flash 只支持首帧',
  refEachError: '可灵 4.0 Flash 参考视频每段需在 3–20 秒',
  refTotalError: '可灵 4.0 Flash 参考视频总时长不超过 20 秒',
}

export function klingProfile(model: string): KlingProfile {
  return model === KLING_FLASH_MODEL ? KLING_FLASH : KLING_40
}

/** 参考视频时长与尾帧。可灵 4.0 与 Flash 分开，避免把 30 秒 / 1080P / 尾帧套到 Flash。 */
export function referenceLimits(adapter: VideoAdapterFamily, model?: string): ReferenceLimits {
  if (adapter === 'seedance25') {
    return { lastFrame: false, refVideoMin: 0, refVideoMax: 0, refVideoTotalMax: 0, refEachError: '', refTotalError: '' }
  }
  if (adapter === 'happywan') {
    return {
      lastFrame: false,
      refVideoMin: 2,
      refVideoMax: 45,
      refVideoTotalMax: 45,
      refEachError: 'HappyWan 参考视频每段需在 2–45 秒',
      refTotalError: 'HappyWan 参考视频总时长不超过 45 秒',
    }
  }
  if (adapter === 'kling') return klingProfile(model || 'kling-4.0')
  if (adapter === 'minimax') {
    return {
      lastFrame: true,
      refVideoMin: 2,
      refVideoMax: 15,
      refVideoTotalMax: 15,
      refEachError: '参考视频每段需在 2–15 秒',
      refTotalError: '参考视频总时长不超过 15 秒',
    }
  }
  if (adapter === 'magi') {
    return {
      lastFrame: true,
      refVideoMin: 2,
      refVideoMax: 30,
      refVideoTotalMax: 30,
      refEachError: '参考视频每段需在 2–30 秒',
      refTotalError: '参考视频总时长不超过 30 秒',
    }
  }
  if (adapter === 'seedance') {
    return {
      lastFrame: true,
      refVideoMin: SEEDANCE_REF_MIN_SECONDS,
      refVideoMax: SEEDANCE_REF_MAX_SECONDS,
      refVideoTotalMax: SEEDANCE_REF_MAX_SECONDS,
      refEachError: '参考视频每段需在 2–15 秒',
      refTotalError: '参考视频总时长不超过 15 秒',
    }
  }
  return {
    lastFrame: true,
    refVideoMin: 1,
    refVideoMax: 15,
    refVideoTotalMax: 15,
    refEachError: '万相参考视频每段需在 1–15 秒',
    refTotalError: '万相参考视频总时长不超过 15 秒',
  }
}

export interface VideoMediaCaps {
  referenceAudio: boolean
  refImageMax: number
  refVideoCountMax: number
  refAudioCountMax: number
  refCombinedMax: number
  refAudioMin: number
  refAudioMax: number
  refAudioTotalMax: number
  imageMaxMb: number
  videoMaxMb: number
  audioMaxMb: number
  /** 0 表示页面不校验像素。宽高都要落在这个闭区间。 */
  imageMinPx: number
  imageMaxPx: number
  /** 0 表示不校验。宽/高。 */
  aspectMin: number
  aspectMax: number
}

const SHARED_MEDIA_CAPS: VideoMediaCaps = {
  referenceAudio: false,
  refImageMax: WAN_REF_IMAGE_MAX,
  refVideoCountMax: WAN_REF_VIDEO_MAX,
  refAudioCountMax: 0,
  refCombinedMax: KLING_REF_COMBINED_MAX,
  refAudioMin: 0,
  refAudioMax: 0,
  refAudioTotalMax: 0,
  imageMaxMb: 0,
  videoMaxMb: 0,
  audioMaxMb: 0,
  imageMinPx: 0,
  imageMaxPx: 0,
  aspectMin: 0,
  aspectMax: 0,
}

const SEEDANCE_MEDIA_CAPS: VideoMediaCaps = {
  referenceAudio: true,
  refImageMax: SEEDANCE_REF_IMAGE_MAX,
  refVideoCountMax: SEEDANCE_REF_VIDEO_MAX,
  refAudioCountMax: SEEDANCE_REF_AUDIO_MAX,
  refCombinedMax: SEEDANCE_REF_IMAGE_MAX + SEEDANCE_REF_VIDEO_MAX + SEEDANCE_REF_AUDIO_MAX,
  refAudioMin: SEEDANCE_REF_MIN_SECONDS,
  refAudioMax: SEEDANCE_REF_MAX_SECONDS,
  refAudioTotalMax: SEEDANCE_REF_MAX_SECONDS,
  imageMaxMb: 30,
  videoMaxMb: 200,
  audioMaxMb: 15,
  imageMinPx: 0,
  imageMaxPx: 0,
  aspectMin: 0,
  aspectMax: 0,
}

const MINIMAX_MEDIA_CAPS: VideoMediaCaps = {
  referenceAudio: false,
  refImageMax: 9,
  refVideoCountMax: 3,
  refAudioCountMax: 3,
  refCombinedMax: 15,
  refAudioMin: 2,
  refAudioMax: 15,
  refAudioTotalMax: 15,
  imageMaxMb: 30,
  videoMaxMb: 50,
  audioMaxMb: 15,
  imageMinPx: 256,
  imageMaxPx: 5760,
  aspectMin: 0.4,
  aspectMax: 2.5,
}

const MAGI_MEDIA_CAPS: VideoMediaCaps = {
  ...SHARED_MEDIA_CAPS,
  refAudioCountMax: 5,
  refCombinedMax: 20,
  refAudioMin: 2,
  refAudioMax: 30,
  refAudioTotalMax: 30,
}

const SEEDANCE_25_MEDIA_CAPS: VideoMediaCaps = {
  ...SHARED_MEDIA_CAPS,
  refImageMax: 30,
  refVideoCountMax: 10,
  refAudioCountMax: 10,
  refCombinedMax: 50,
  imageMaxMb: 30,
  videoMaxMb: 100,
  audioMaxMb: 100,
}

const HAPPYWAN_MEDIA_CAPS: VideoMediaCaps = {
  referenceAudio: true,
  refImageMax: 50,
  refVideoCountMax: 10,
  refAudioCountMax: 10,
  refCombinedMax: 70,
  refAudioMin: 2,
  refAudioMax: 45,
  refAudioTotalMax: 45,
  imageMaxMb: 30,
  videoMaxMb: 200,
  audioMaxMb: 15,
  imageMinPx: 0,
  imageMaxPx: 0,
  aspectMin: 0,
  aspectMax: 0,
}

/** 上传数量和体积。万相、可灵沿用原来的 10 张图 / 5 段视频 / 共 15 个。 */
export function mediaCaps(adapter: VideoAdapterFamily): VideoMediaCaps {
  if (adapter === 'happywan') return HAPPYWAN_MEDIA_CAPS
  if (adapter === 'seedance') return SEEDANCE_MEDIA_CAPS
  if (adapter === 'minimax') return MINIMAX_MEDIA_CAPS
  if (adapter === 'magi') return MAGI_MEDIA_CAPS
  if (adapter === 'seedance25') return SEEDANCE_25_MEDIA_CAPS
  return SHARED_MEDIA_CAPS
}

export interface VideoTaskView {
  status: 'queued' | 'in_progress' | 'completed' | 'failed'
  progress: number
  videoUrl?: string
  fallbackVideoUrl?: string
  errorCode?: string
  errorMessage?: string
}

export function redactSecret(message: string, secret: string): string {
  if (!secret || !message) return message
  return message.split(secret).join('***')
}

export function bailianOrigin(base: string): string {
  return base
    .replace(/\/+$/, '')
    .replace(/\/api\/v1\/services\/aigc\/video-generation\/video-synthesis$/i, '')
    .replace(/\/api\/v1$/i, '')
}

/** 只用渠道里保存的 Base URL。视频 Key 与地址都在管理后台渠道配置，不读环境变量。 */
export function resolveBailianBase(stored: string): string {
  return bailianOrigin(stored || '') || 'https://dashscope.aliyuncs.com'
}

export function resolveKlingBase(stored: string): string {
  return (stored || '').replace(/\/+$/, '') || 'https://api-beijing.klingai.com'
}

/** 渠道里保存的根地址。去掉尾斜杠和误贴的 /v1、任务路径，避免拼出 /v1/api/v3。 */
export function resolveSeedanceBase(stored: string): string {
  const trimmed = (stored || '').trim().replace(/\/+$/, '')
  const origin = trimmed
    .replace(/\/api\/v3\/contents\/generations\/tasks$/i, '')
    .replace(/\/api\/v3$/i, '')
    .replace(/\/v1$/i, '')
  return origin || SEEDANCE_DEFAULT_BASE
}

export function composePrompt(adapter: VideoAdapterFamily, parts: PromptPart[]): string {
  return parts.map((part) => {
    if (part.type === 'text') return part.text || ''
    const index = part.index
    if (!index || !Number.isInteger(index) || index < 1) throw new Error('引用序号无效')
    if (adapter === 'seedance' || adapter === 'minimax' || adapter === 'magi' || adapter === 'seedance25') {
      if (part.type === 'image') return `图片${index}`
      if (part.type === 'video') return `视频${index}`
      return `音频${index}`
    }
    if (adapter === 'happywan') {
      if (part.type === 'image') return `图${index}`
      if (part.type === 'video') return `视频${index}`
      return `音频${index}`
    }
    if (part.type === 'audio') throw new Error('该模型不支持引用音频')
    if (adapter === 'kling') return part.type === 'image' ? `@image_${index}` : `@video_${index}`
    return part.type === 'image' ? `图${index}` : `视频${index}`
  }).join('')
}

function sumClipDurations(
  items: VideoReference[],
  label: string,
  min: number,
  max: number,
  totalMax: number,
  eachError: string,
  totalError: string,
): string | null {
  let total = 0
  for (const item of items) {
    const duration = Number(item.duration)
    if (!Number.isFinite(duration) || duration <= 0) return `无法确认${label}时长`
    if (duration < min || duration > max + 0.05) return eachError
    total += duration
  }
  if (items.length && total > totalMax + 0.05) return totalError
  return null
}

/** 图生视频附带的参考音频。空列表通过。 */
export function validateSeedanceAudios(audios: VideoReference[]): string | null {
  if (audios.some((item) => item.kind !== 'audio')) return '图生视频只能额外附带参考音频'
  if (audios.length > SEEDANCE_REF_AUDIO_MAX) return `参考音频最多 ${SEEDANCE_REF_AUDIO_MAX} 段`
  return sumClipDurations(
    audios,
    '参考音频',
    SEEDANCE_REF_MIN_SECONDS,
    SEEDANCE_REF_MAX_SECONDS,
    SEEDANCE_REF_MAX_SECONDS,
    '参考音频每段需在 2–15 秒',
    '参考音频总时长不超过 15 秒',
  )
}

function validateSeedanceReferences(refs: VideoReference[]): string | null {
  const images = refs.filter((item) => item.kind === 'image')
  const videos = refs.filter((item) => item.kind === 'video')
  const audios = refs.filter((item) => item.kind === 'audio')
  if (!images.length && !videos.length && !audios.length) return '请上传参考图、参考视频或参考音频'
  if (images.length > SEEDANCE_REF_IMAGE_MAX) return `参考图最多 ${SEEDANCE_REF_IMAGE_MAX} 张`
  if (videos.length > SEEDANCE_REF_VIDEO_MAX) return `参考视频最多 ${SEEDANCE_REF_VIDEO_MAX} 段`
  const videoError = sumClipDurations(
    videos,
    '参考视频',
    SEEDANCE_REF_MIN_SECONDS,
    SEEDANCE_REF_MAX_SECONDS,
    SEEDANCE_REF_MAX_SECONDS,
    '参考视频每段需在 2–15 秒',
    '参考视频总时长不超过 15 秒',
  )
  if (videoError) return videoError
  return validateSeedanceAudios(audios)
}

/** 官方数量和时长。返回错误文案，通过则返回 null。 */
export function validateReferences(adapter: VideoAdapterFamily, refs: VideoReference[], model?: string): string | null {
  if (adapter === 'happywan' || adapter === 'magi' || adapter === 'seedance25') {
    const caps = mediaCaps(adapter)
    const images = refs.filter((item) => item.kind === 'image')
    const videos = refs.filter((item) => item.kind === 'video')
    const audios = refs.filter((item) => item.kind === 'audio')
    if (!refs.length) return '请上传参考图、参考视频或参考音频'
    if (refs.length > caps.refCombinedMax) return `参考素材最多 ${caps.refCombinedMax} 个`
    if (images.length > caps.refImageMax) return `参考图最多 ${caps.refImageMax} 张`
    if (videos.length > caps.refVideoCountMax) return `参考视频最多 ${caps.refVideoCountMax} 段`
    if (audios.length > caps.refAudioCountMax) return `参考音频最多 ${caps.refAudioCountMax} 段`
    if (adapter === 'seedance25') return null
    const limits = referenceLimits(adapter)
    const audioEachError = adapter === 'happywan' ? 'HappyWan 参考音频每段需在 2–45 秒' : '参考音频每段需在 2–30 秒'
    const audioTotalError = adapter === 'happywan' ? 'HappyWan 参考音频总时长不超过 45 秒' : '参考音频总时长不超过 30 秒'
    return sumClipDurations(videos, '参考视频', limits.refVideoMin, limits.refVideoMax, limits.refVideoTotalMax, limits.refEachError, limits.refTotalError)
      || sumClipDurations(audios, '参考音频', caps.refAudioMin, caps.refAudioMax, caps.refAudioTotalMax, audioEachError, audioTotalError)
  }
  if (refs.some((item) => item.kind === 'audio') && adapter !== 'seedance' && adapter !== 'minimax') return '该模型不支持参考音频'
  if (adapter === 'seedance') return validateSeedanceReferences(refs)
  if (adapter === 'minimax') return validateMinimaxReferences(refs)
  const limits = referenceLimits(adapter, model)
  const images = refs.filter((item) => item.kind === 'image')
  const videos = refs.filter((item) => item.kind === 'video')
  if (!images.length && !videos.length) return '请上传参考图或参考视频'
  if (images.length > WAN_REF_IMAGE_MAX) return '参考图最多 10 张'
  if (videos.length > WAN_REF_VIDEO_MAX) return '参考视频最多 5 段'
  if (images.length + videos.length > KLING_REF_COMBINED_MAX) return '参考素材最多 15 个'
  let total = 0
  for (const video of videos) {
    const duration = Number(video.duration)
    if (!Number.isFinite(duration) || duration <= 0) return '无法确认参考视频时长'
    if (duration < limits.refVideoMin || duration > limits.refVideoMax) return limits.refEachError
    total += duration
  }
  if (videos.length && total > limits.refVideoTotalMax) return limits.refTotalError
  return null
}

function referencePrompt(adapter: VideoAdapterFamily, req: VideoGenRequest): string {
  const refs = req.references || []
  const counts = {
    image: refs.filter((item) => item.kind === 'image').length,
    video: refs.filter((item) => item.kind === 'video').length,
    audio: refs.filter((item) => item.kind === 'audio').length,
  }
  const parts = req.parts?.length ? req.parts : [{ type: 'text' as const, text: req.prompt }]
  for (const part of parts) {
    if (part.type === 'text') continue
    const max = counts[part.type]
    if (!part.index || part.index > max) throw new Error('引用超出已上传素材')
  }
  return composePrompt(adapter, parts)
}

export function buildWanBody(req: VideoGenRequest): Record<string, unknown> {
  if (req.mode === 'text') throw new Error('只支持图生视频或全模态参考生视频')
  const input: Record<string, unknown> = {}
  const media: Array<{ type: string; url: string }> = []
  if (req.mode === 'reference') {
    if (req.firstFrameUrl || req.lastFrameUrl) throw new Error('首尾帧不能和参考素材一起提交')
    const error = validateReferences('wan', req.references || [])
    if (error) throw new Error(error)
    input.prompt = referencePrompt('wan', req)
    for (const item of req.references || []) {
      media.push({ type: item.kind === 'image' ? 'reference_image' : 'reference_video', url: item.url })
    }
  } else {
    if ((req.references || []).length) throw new Error('图生视频不能附带参考素材')
    if (req.prompt) input.prompt = req.prompt
    if (req.firstFrameUrl) media.push({ type: 'first_frame', url: req.firstFrameUrl })
    if (req.lastFrameUrl) media.push({ type: 'last_frame', url: req.lastFrameUrl })
    if (!req.firstFrameUrl) throw new Error('请上传首帧')
  }
  if (media.length) input.media = media
  const parameters: Record<string, unknown> = {
    resolution: req.resolution,
    duration: req.duration,
    prompt_extend: true,
    watermark: false,
    audio: req.audio !== false,
  }
  if (req.ratio) parameters.ratio = req.ratio
  return { model: req.model, input, parameters }
}

/** 百炼 HappyWan 异步视频请求体。官方不支持 prompt_extend，不传该字段。 */
export function buildHappyWanBody(req: VideoGenRequest): Record<string, unknown> {
  if (!isHappyWanModel(req.model)) throw new Error('不支持的 HappyWan 模型')
  if (req.mode === 'image' || req.firstFrameUrl || req.lastFrameUrl) {
    throw new Error('首尾帧图生视频已下线，请改用参考生视频')
  }
  const params = HAPPYWAN_VIDEO_PARAMS
  if (!params.resolutions.includes(req.resolution)) {
    throw new Error('HappyWan 只支持 480P / 720P / 1080P')
  }
  if (req.duration !== -1 && (!Number.isInteger(req.duration) || req.duration < params.durationMin || req.duration > params.durationMax)) {
    throw new Error('HappyWan 时长需在 2–45 秒，或使用智能时长')
  }
  if (req.ratio && !params.aspectRatios.includes(req.ratio)) {
    throw new Error('HappyWan 不支持该比例')
  }
  const input: Record<string, unknown> = {}
  const refs = req.references || []
  if (req.mode === 'text') {
    if (refs.length) throw new Error('文生视频不能附带参考素材')
    const prompt = req.prompt.trim()
    if (!prompt) throw new Error('请填写提示词')
    if (Array.from(prompt).length > params.maxPromptChars) throw new Error(`提示词最长 ${params.maxPromptChars} 字`)
    input.prompt = prompt
  } else {
    const error = validateReferences('happywan', refs)
    if (error) throw new Error(error)
    const prompt = referencePrompt('happywan', req).trim()
    if (Array.from(prompt).length > params.maxPromptChars) throw new Error(`提示词最长 ${params.maxPromptChars} 字`)
    if (prompt) input.prompt = prompt
    input.media = refs.map((item) => ({
      type: item.kind === 'image' ? 'reference_image' : item.kind === 'video' ? 'reference_video' : 'reference_audio',
      url: item.url,
    }))
  }
  const parameters: Record<string, unknown> = {
    reference_task_type: req.mode === 'reference' ? 'reference' : 'auto',
    resolution: req.resolution,
    duration: req.duration,
    audio: req.audio !== false,
    watermark: false,
  }
  if (req.ratio) parameters.ratio = req.ratio
  return { model: req.model, input, parameters }
}

export function parseWanSubmit(json: any): string {
  const taskId = json?.output?.task_id
  if (!taskId) {
    const message = json?.message || json?.output?.message || '万相未返回任务号'
    const error = new Error(String(message))
    ;(error as Error & { code?: string }).code = json?.code || json?.output?.code
    throw error
  }
  return String(taskId)
}

export function parseWanQuery(json: any): VideoTaskView {
  const output = json?.output ?? {}
  const raw = String(output.task_status || '')
  if (raw === 'SUCCEEDED') {
    return { status: 'completed', progress: 100, videoUrl: output.video_url ? String(output.video_url) : undefined }
  }
  if (raw === 'FAILED' || raw === 'CANCELED' || raw === 'UNKNOWN') {
    return {
      status: 'failed',
      progress: 0,
      errorCode: output.code || json?.code,
      errorMessage: output.message || json?.message || (raw === 'UNKNOWN' ? '任务已过期或不存在' : '生成失败'),
    }
  }
  if (raw === 'RUNNING') return { status: 'in_progress', progress: 55 }
  return { status: 'queued', progress: 15 }
}

export function klingResolution(resolution: string, model = 'kling-4.0'): '720p' | '1080p' {
  const profile = klingProfile(model)
  const value = resolution.toLowerCase()
  if ((value === '720p' || value === '1080p') && profile.resolutions.includes(value)) return value
  throw new Error(profile.resolutionError)
}

export function buildKlingRequest(req: VideoGenRequest): { path: string; body: Record<string, unknown> } {
  if (req.mode !== 'image' && req.mode !== 'reference') {
    throw new Error('只支持图生视频或全能参考生视频')
  }
  const profile = klingProfile(req.model)
  const resolution = klingResolution(req.resolution, req.model)
  if (!Number.isInteger(req.duration) || req.duration < profile.durationMin || req.duration > profile.durationMax) {
    throw new Error(profile.durationError)
  }
  if (req.mode === 'reference') {
    if (req.firstFrameUrl || req.lastFrameUrl) throw new Error('首尾帧不能和参考素材一起提交')
    const error = validateReferences('kling', req.references || [], req.model)
    if (error) throw new Error(error)
    const contents: Array<Record<string, string>> = [{ type: 'prompt', text: referencePrompt('kling', req) }]
    let imageIndex = 0
    let videoIndex = 0
    for (const item of req.references || []) {
      if (item.kind === 'image') {
        imageIndex += 1
        contents.push({ type: 'refer_image', url: item.url, id: `image_${imageIndex}` })
      } else {
        videoIndex += 1
        contents.push({ type: 'feature_video', url: item.url, id: `video_${videoIndex}` })
      }
    }
    const settings: Record<string, unknown> = { resolution, duration: req.duration }
    if (req.ratio) settings.aspect_ratio = req.ratio
    // Flash 全能参考的官方默认是 native。4.0 页面没有对应开关，这里不另做控件，只显式带上默认值。
    if (req.model === KLING_FLASH_MODEL) settings.audio = 'native'
    return {
      path: `/omni-video/${req.model}`,
      body: { contents, settings, options: { watermark_info: { enabled: false } } },
    }
  }
  if ((req.references || []).length) throw new Error('图生视频不能附带参考素材')
  if (!req.firstFrameUrl) throw new Error('请上传首帧')
  if (req.lastFrameUrl && !profile.lastFrame) throw new Error(profile.lastFrameError)
  const contents: Array<Record<string, string>> = []
  if (req.prompt) contents.push({ type: 'prompt', text: req.prompt })
  const firstFrame: Record<string, string> = { type: 'first_frame', url: req.firstFrameUrl }
  if (profile.lastFrame) firstFrame.id = 'frame_1'
  contents.push(firstFrame)
  if (req.lastFrameUrl) contents.push({ type: 'last_frame', url: req.lastFrameUrl, id: 'frame_2' })
  return {
    path: `/image-to-video/${req.model}`,
    body: {
      contents,
      settings: { resolution, duration: req.duration },
      options: { watermark_info: { enabled: false } },
    },
  }
}

export function parseKlingSubmit(json: any): string {
  if (!json || json.code !== 0) throw new Error(json?.message || '可灵提交失败')
  const taskId = json.data?.id
  if (!taskId) throw new Error('可灵未返回任务号')
  return String(taskId)
}

export function parseKlingQuery(json: any, taskId: string): VideoTaskView {
  if (!json || json.code !== 0) {
    return { status: 'failed', progress: 0, errorMessage: json?.message || '查询失败' }
  }
  const rows = Array.isArray(json.data) ? json.data : []
  const row = rows.find((item: any) => String(item?.id) === taskId) || rows[0]
  if (!row) return { status: 'in_progress', progress: 20 }
  const raw = String(row.status || '')
  if (raw === 'succeeded') {
    const video = (Array.isArray(row.outputs) ? row.outputs : []).find((item: any) => item?.type === 'video' && item.url)
    return { status: 'completed', progress: 100, videoUrl: video?.url ? String(video.url) : undefined }
  }
  if (raw === 'failed') {
    return { status: 'failed', progress: 0, errorMessage: row.message || '生成失败' }
  }
  if (raw === 'processing') return { status: 'in_progress', progress: 55 }
  return { status: 'queued', progress: 15 }
}

export function seedanceResolution(resolution: string): typeof SEEDANCE_RESOLUTIONS[number] {
  const value = resolution.trim().toLowerCase()
  if ((SEEDANCE_RESOLUTIONS as readonly string[]).includes(value)) return value as typeof SEEDANCE_RESOLUTIONS[number]
  throw new Error('Seedance 2.0 只支持 480p / 720p / 1080p / 4k')
}

export function seedanceRatio(ratio: string): typeof SEEDANCE_RATIOS[number] {
  if ((SEEDANCE_RATIOS as readonly string[]).includes(ratio)) return ratio as typeof SEEDANCE_RATIOS[number]
  throw new Error('Seedance 2.0 不支持该比例')
}

function seedanceMedia(item: VideoReference): Record<string, unknown> {
  if (item.kind === 'image') return { type: 'image_url', image_url: { url: item.url }, role: 'reference_image' }
  if (item.kind === 'video') return { type: 'video_url', video_url: { url: item.url }, role: 'reference_video' }
  return { type: 'audio_url', audio_url: { url: item.url }, role: 'reference_audio' }
}

export function buildSeedanceRequest(req: VideoGenRequest): { path: string; body: Record<string, unknown> } {
  if (req.mode !== 'image' && req.mode !== 'reference') throw new Error('只支持图生视频或参考生视频')
  const resolution = seedanceResolution(req.resolution)
  if (req.duration !== -1 && (!Number.isInteger(req.duration) || req.duration < SEEDANCE_DURATION_MIN || req.duration > SEEDANCE_DURATION_MAX)) {
    throw new Error('Seedance 2.0 时长需在 4–15 秒，或使用智能时长')
  }
  const content: Array<Record<string, unknown>> = []
  if (req.mode === 'reference') {
    if (req.firstFrameUrl || req.lastFrameUrl) throw new Error('首尾帧不能和参考素材一起提交')
    const error = validateReferences('seedance', req.references || [])
    if (error) throw new Error(error)
    const text = referencePrompt('seedance', req).trim()
    if (text) content.push({ type: 'text', text })
    for (const item of req.references || []) content.push(seedanceMedia(item))
  } else {
    const refs = req.references || []
    const audios = refs.filter((item) => item.kind === 'audio')
    if (audios.length !== refs.length) throw new Error('图生视频不能附带参考图或参考视频')
    const audioError = validateSeedanceAudios(audios)
    if (audioError) throw new Error(audioError)
    if (!req.firstFrameUrl) throw new Error('请上传首帧')
    if (req.prompt.trim()) content.push({ type: 'text', text: req.prompt.trim() })
    content.push({ type: 'image_url', image_url: { url: req.firstFrameUrl }, role: 'first_frame' })
    if (req.lastFrameUrl) content.push({ type: 'image_url', image_url: { url: req.lastFrameUrl }, role: 'last_frame' })
    for (const item of audios) content.push(seedanceMedia(item))
  }
  if (!content.length) throw new Error('请填写提示词或上传素材')
  const body: Record<string, unknown> = {
    model: req.model,
    content,
    resolution,
    duration: req.duration,
    watermark: false,
    generate_audio: req.audio !== false,
  }
  if (req.ratio) body.ratio = seedanceRatio(req.ratio)
  return { path: SEEDANCE_TASKS_PATH, body }
}

export function parseSeedanceSubmit(json: any): string {
  if (json?.error) throw new Error(String(json.error.message || 'Seedance 提交失败'))
  const taskId = json?.id
  if (!taskId) throw new Error('Seedance 未返回任务号')
  return String(taskId)
}

export function parseSeedanceQuery(json: any): VideoTaskView {
  if (json?.code === 'task_not_exist' || json?.message === 'task_not_exist') {
    return { status: 'failed', progress: 0, errorCode: 'task_not_exist', errorMessage: '任务不存在或已过期' }
  }
  const raw = String(json?.status || '')
  if (raw === 'succeeded') {
    const videoUrl = json?.content?.video_url
    return { status: 'completed', progress: 100, videoUrl: videoUrl ? String(videoUrl) : undefined }
  }
  if (raw === 'failed' || raw === 'cancelled' || raw === 'expired') {
    const message = json?.error?.message
      || (raw === 'cancelled' ? '任务已取消' : raw === 'expired' ? '任务超时' : '生成失败')
    return {
      status: 'failed',
      progress: 0,
      errorCode: json?.error?.code ? String(json.error.code) : raw,
      errorMessage: String(message),
    }
  }
  if (raw === 'running') return { status: 'in_progress', progress: 55 }
  return { status: 'queued', progress: 15 }
}

/** 官方视频 V2 根地址。渠道里生图地址带 /v1，这里只留 origin，再拼 /v2。 */
export const MINIMAX_VIDEO_ORIGIN = 'https://api.minimax.cn'
export const MINIMAX_VIDEO_CREATE_PATH = '/v2/video_generation'
export const MINIMAX_VIDEO_QUERY_PATH = '/v2/query/video_generation'
export const MINIMAX_PROMPT_MAX = 7000
export const MINIMAX_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const
export const MINIMAX_PROMPT_EXPANSION = ['disabled', 'balanced', 'quality'] as const

const MINIMAX_UPSTREAM: Record<string, string> = {
  'minimax-h3-video': 'MiniMax-H3',
  'minimax-h3-highspeed': 'MiniMax-H3-Highspeed',
  'minimax-h3-lite': 'MiniMax-H3-Lite',
  'minimax-h3-max': 'MiniMax-H3-Max',
}

interface MinimaxProfile {
  name: string
  resolutions: readonly string[]
  durationMin: number
  durationMax: number
  adaptiveReference: boolean
  promptExpansion: boolean
}

const MINIMAX_PROFILES: Record<string, MinimaxProfile> = {
  'MiniMax-H3': {
    name: 'MiniMax H3',
    resolutions: ['768P', '2K'],
    durationMin: 4,
    durationMax: 15,
    adaptiveReference: true,
    promptExpansion: false,
  },
  'MiniMax-H3-Highspeed': {
    name: 'MiniMax H3 Highspeed',
    resolutions: ['480P', '768P'],
    durationMin: 4,
    durationMax: 15,
    adaptiveReference: true,
    promptExpansion: false,
  },
  'MiniMax-H3-Lite': {
    name: 'MiniMax H3 Lite',
    resolutions: ['480P', '768P'],
    durationMin: 4,
    durationMax: 15,
    adaptiveReference: false,
    promptExpansion: false,
  },
  'MiniMax-H3-Max': {
    name: 'MiniMax H3 Max',
    resolutions: ['480P', '768P'],
    durationMin: 5,
    durationMax: 15,
    adaptiveReference: true,
    promptExpansion: true,
  },
}

const MINIMAX_IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'])
const MINIMAX_VIDEO_EXT = new Set(['mp4', 'mov'])
const MINIMAX_AUDIO_EXT = new Set(['wav', 'mp3'])

export function resolveMinimaxVideoOrigin(stored: string): string {
  const trimmed = (stored || '').trim().replace(/\/+$/, '')
  const origin = trimmed
    .replace(/\/v2\/query\/video_generation\/[^/]+$/i, '')
    .replace(/\/v2\/video_generation$/i, '')
    .replace(/\/v2$/i, '')
    .replace(/\/v1$/i, '')
  return origin || MINIMAX_VIDEO_ORIGIN
}

export function minimaxUpstreamModel(model: string): string {
  return MINIMAX_UPSTREAM[model] || model
}

function minimaxProfile(model: string): MinimaxProfile {
  const upstream = minimaxUpstreamModel(model)
  const profile = MINIMAX_PROFILES[upstream]
  if (!profile) throw new Error('不支持的 MiniMax 视频模型')
  return profile
}

function mediaExtension(url: string): string {
  const clean = url.split('?')[0].split('#')[0]
  const match = /\.([a-z0-9]+)$/i.exec(clean)
  return match ? match[1].toLowerCase() : ''
}

function assertMediaExtension(url: string, allowed: Set<string>, message: string): string | null {
  if (url.startsWith('data:')) return null
  const ext = mediaExtension(url)
  if (ext && !allowed.has(ext)) return message
  return null
}

function validateMinimaxReferences(refs: VideoReference[]): string | null {
  const images = refs.filter((item) => item.kind === 'image')
  const videos = refs.filter((item) => item.kind === 'video')
  const audios = refs.filter((item) => item.kind === 'audio')
  if (!images.length && !videos.length && !audios.length) return '请上传参考图、参考视频或参考音频'
  if (images.length > MINIMAX_MEDIA_CAPS.refImageMax) return `参考图最多 ${MINIMAX_MEDIA_CAPS.refImageMax} 张`
  if (videos.length > MINIMAX_MEDIA_CAPS.refVideoCountMax) return `参考视频最多 ${MINIMAX_MEDIA_CAPS.refVideoCountMax} 段`
  if (audios.length > MINIMAX_MEDIA_CAPS.refAudioCountMax) return `参考音频最多 ${MINIMAX_MEDIA_CAPS.refAudioCountMax} 段`
  for (const image of images) {
    const error = assertMediaExtension(image.url, MINIMAX_IMAGE_EXT, '图片仅支持 JPG、JPEG、PNG、WEBP、HEIC、HEIF')
    if (error) return error
  }
  for (const video of videos) {
    const error = assertMediaExtension(video.url, MINIMAX_VIDEO_EXT, '参考视频仅支持 MP4、MOV')
    if (error) return error
  }
  for (const audio of audios) {
    const error = assertMediaExtension(audio.url, MINIMAX_AUDIO_EXT, '参考音频仅支持 WAV、MP3')
    if (error) return error
  }
  const clipMin = 2
  const clipMax = 15
  const videoError = sumClipDurations(
    videos,
    '参考视频',
    clipMin,
    clipMax,
    clipMax,
    '参考视频每段需在 2–15 秒',
    '参考视频总时长不超过 15 秒',
  )
  if (videoError) return videoError
  return sumClipDurations(
    audios,
    '参考音频',
    clipMin,
    clipMax,
    clipMax,
    '参考音频每段需在 2–15 秒',
    '参考音频总时长不超过 15 秒',
  )
}

function minimaxMedia(item: VideoReference): Record<string, unknown> {
  if (item.kind === 'image') return { type: 'image_url', image_url: { url: item.url }, role: 'reference_image' }
  if (item.kind === 'video') return { type: 'video_url', video_url: { url: item.url }, role: 'reference_video' }
  return { type: 'audio_url', audio_url: { url: item.url }, role: 'reference_audio' }
}

export function buildMinimaxRequest(req: VideoGenRequest): { path: string; body: Record<string, unknown> } {
  if (req.mode !== 'image' && req.mode !== 'reference') throw new Error('只支持图生视频或多模态参考生视频')
  const upstream = minimaxUpstreamModel(req.model)
  const profile = minimaxProfile(upstream)
  if (!profile.resolutions.includes(req.resolution)) {
    throw new Error(`${profile.name} 只支持 ${profile.resolutions.join(' / ')}`)
  }
  if (!Number.isInteger(req.duration) || req.duration < profile.durationMin || req.duration > profile.durationMax) {
    throw new Error(`${profile.name} 时长需在 ${profile.durationMin}–${profile.durationMax} 秒`)
  }
  const content: Array<Record<string, unknown>> = []
  let ratio = req.ratio || 'adaptive'
  if (req.mode === 'reference') {
    if (req.firstFrameUrl || req.lastFrameUrl) throw new Error('首尾帧不能和参考素材一起提交')
    const error = validateReferences('minimax', req.references || [])
    if (error) throw new Error(error)
    const text = referencePrompt('minimax', req).trim()
    if (!text) throw new Error('请填写提示词')
    if (text.length > MINIMAX_PROMPT_MAX) throw new Error(`提示词最长 ${MINIMAX_PROMPT_MAX} 字`)
    if (!profile.adaptiveReference && ratio === 'adaptive') throw new Error(`${profile.name} 的多模态参考生视频需要指定具体比例`)
    if (!(MINIMAX_RATIOS as readonly string[]).includes(ratio)) throw new Error('不支持该比例')
    content.push({ type: 'text', text })
    for (const item of req.references || []) content.push(minimaxMedia(item))
  } else {
    if ((req.references || []).length) throw new Error('图生视频不能附带参考素材')
    if (!req.firstFrameUrl) throw new Error('请上传首帧')
    const frameError = assertMediaExtension(req.firstFrameUrl, MINIMAX_IMAGE_EXT, '图片仅支持 JPG、JPEG、PNG、WEBP、HEIC、HEIF')
    if (frameError) throw new Error(frameError)
    if (req.lastFrameUrl) {
      const lastError = assertMediaExtension(req.lastFrameUrl, MINIMAX_IMAGE_EXT, '图片仅支持 JPG、JPEG、PNG、WEBP、HEIC、HEIF')
      if (lastError) throw new Error(lastError)
    }
    const text = req.prompt.trim()
    if (!text) throw new Error('请填写提示词')
    if (text.length > MINIMAX_PROMPT_MAX) throw new Error(`提示词最长 ${MINIMAX_PROMPT_MAX} 字`)
    ratio = 'adaptive'
    content.push({ type: 'text', text })
    content.push({ type: 'image_url', image_url: { url: req.firstFrameUrl }, role: 'first_frame' })
    if (req.lastFrameUrl) content.push({ type: 'image_url', image_url: { url: req.lastFrameUrl }, role: 'last_frame' })
  }
  const body: Record<string, unknown> = {
    model: upstream,
    content,
    resolution: req.resolution,
    duration: req.duration,
    ratio,
    aigc_watermark: false,
  }
  if (req.promptExpansionMode) {
    if (!profile.promptExpansion) throw new Error('只有 MiniMax H3 Max 可以设置提示词扩写')
    if (!(MINIMAX_PROMPT_EXPANSION as readonly string[]).includes(req.promptExpansionMode)) {
      throw new Error('提示词扩写仅支持关闭、均衡或质量优先')
    }
    body.extra = { prompt_expansion_mode: req.promptExpansionMode }
  }
  return { path: MINIMAX_VIDEO_CREATE_PATH, body }
}

export function parseMinimaxSubmit(json: any): string {
  if (json?.error && !json?.task_id && !json?.task && !json?.id) {
    throw new Error(String(json.error.message || 'MiniMax 视频提交失败'))
  }
  const taskId = json?.task_id || json?.task?.id || json?.id
  if (!taskId) throw new Error('MiniMax 未返回任务号')
  return String(taskId)
}

export function parseMinimaxQuery(json: any): VideoTaskView {
  if (json?.error && !json?.task && !json?.status && !json?.id) {
    return {
      status: 'failed',
      progress: 0,
      errorCode: json.error.code || json.error.type ? String(json.error.code || json.error.type) : undefined,
      errorMessage: String(json.error.message || '查询失败'),
    }
  }
  const task = json?.task && typeof json.task === 'object' ? json.task : json
  const raw = String(task?.status || '')
  if (raw === 'succeeded') {
    const videoUrl = task?.content?.url
    return { status: 'completed', progress: 100, videoUrl: videoUrl ? String(videoUrl) : undefined }
  }
  if (raw === 'failed' || raw === 'cancelled') {
    return {
      status: 'failed',
      progress: 0,
      errorCode: task?.error?.code ? String(task.error.code) : raw,
      errorMessage: String(task?.error?.message || (raw === 'cancelled' ? '任务已取消' : '生成失败')),
    }
  }
  if (raw === 'running') return { status: 'in_progress', progress: 55 }
  return { status: 'queued', progress: 15 }
}

const MAGI_MODES: Record<VideoMode, string> = {
  text: 'text_to_video',
  image: 'first_frame_image_to_video',
  reference: 'reference_to_video',
}

export function buildMagiRequest(req: VideoGenRequest): Record<string, unknown> {
  if (req.model !== MAGI_MODEL) throw new Error('ToAPIs 视频仅支持 MAGI-2')
  const params = MAGI_VIDEO_PARAMS
  if (!params.resolutions.includes(req.resolution)) throw new Error('MAGI-2 只支持 1080p')
  if (!Number.isInteger(req.duration) || req.duration < params.durationMin || req.duration > params.durationMax) {
    throw new Error('MAGI-2 时长需在 4–30 秒')
  }
  const prompt = (req.mode === 'reference' ? referencePrompt('magi', req) : req.prompt).trim()
  if (!prompt || Array.from(prompt).length > params.maxPromptChars) throw new Error('MAGI-2 提示词需在 1–8000 字')
  const body: Record<string, unknown> = {
    model: req.model,
    video_generation_mode: MAGI_MODES[req.mode],
    prompt,
    duration: req.duration,
    resolution: req.resolution,
    generate_audio: req.audio !== false,
  }
  const refs = req.references || []
  if (req.mode === 'image') {
    if (!req.firstFrameUrl) throw new Error('请上传首帧')
    if (refs.length) throw new Error('图生视频不能附带参考素材')
    body.image_urls = [req.firstFrameUrl]
    if (req.lastFrameUrl) body.last_frame_url = req.lastFrameUrl
    return body
  }
  if (req.firstFrameUrl || req.lastFrameUrl) throw new Error('只有图生视频可使用首尾帧')
  const ratio = req.ratio || params.aspectRatios[0]
  if (!params.aspectRatios.includes(ratio)) throw new Error('MAGI-2 不支持该比例')
  body.aspect_ratio = ratio
  if (req.mode === 'text') {
    if (refs.length) throw new Error('文生视频不能附带参考素材')
    return body
  }
  const error = validateReferences('magi', refs)
  if (error) throw new Error(error)
  for (const kind of ['image', 'video', 'audio'] as const) {
    const urls = refs.filter((item) => item.kind === kind).map((item) => item.url)
    if (urls.length) body[`${kind}_urls`] = urls
  }
  return body
}

export function buildToapisVideoRequest(req: VideoGenRequest): Record<string, unknown> {
  if (req.model === MAGI_MODEL) return buildMagiRequest(req)
  if (req.model !== SEEDANCE_25_MODEL) throw new Error('ToAPIs 视频模型不受支持')

  const params = SEEDANCE_25_VIDEO_PARAMS
  if (req.mode === 'image' || req.firstFrameUrl || req.lastFrameUrl) throw new Error('首尾帧图生视频已下线，请改用参考生视频')
  if (!params.resolutions.includes(req.resolution)) throw new Error('Seedance 2.5 不支持该分辨率')
  if (req.duration !== -1 && (!Number.isInteger(req.duration) || req.duration < params.durationMin || req.duration > params.durationMax)) {
    throw new Error('Seedance 2.5 时长需在 4–30 秒，或使用智能时长')
  }
  const ratio = req.ratio || params.aspectRatios[0]
  if (!params.aspectRatios.some((item) => item === ratio)) throw new Error('Seedance 2.5 不支持该比例')
  const prompt = (req.mode === 'reference' ? referencePrompt('seedance25', req) : req.prompt).trim()
  if (req.mode === 'text' && !prompt) throw new Error('请填写提示词')
  if (prompt.length > params.maxPromptChars) throw new Error(`提示词最长 ${params.maxPromptChars} 字`)

  const body: Record<string, unknown> = {
    model: req.model,
    video_operation: 'generate',
    duration: req.duration,
    resolution: req.resolution,
    aspect_ratio: ratio,
    output_format: 'mp4',
    generate_audio: req.audio !== false,
  }
  if (prompt) body.prompt = prompt
  const refs = req.references || []
  if (req.mode === 'text') {
    if (refs.length) throw new Error('文生视频不能附带参考素材')
    return body
  }
  const error = validateReferences('seedance25', refs)
  if (error) throw new Error(error)
  for (const kind of ['image', 'video', 'audio'] as const) {
    const assets = refs.filter((item) => item.kind === kind).map(({ url }) => ({ url, role: `reference_${kind}` }))
    if (assets.length) body[`${kind}_with_roles`] = assets
  }
  return body
}

export function parseToapisVideoQuery(json: any): VideoTaskView {
  const status = json?.status
  if (status === 'completed') {
    const result = json.result?.data?.[0]
    const videoUrl = typeof result?.url === 'string' ? result.url : undefined
    const fallbackVideoUrl = typeof result?.fallback_url === 'string' ? result.fallback_url : undefined
    return { status, progress: 100, videoUrl, fallbackVideoUrl }
  }
  if (status === 'failed') {
    return { status, progress: 0, errorCode: json.error?.code, errorMessage: String(json.error?.message || '生成失败') }
  }
  if (status === 'queued' || status === 'in_progress') {
    const progress = Number(json.progress)
    return { status, progress: Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0 }
  }
  throw new Error('ToAPIs 未返回有效的视频任务状态')
}
