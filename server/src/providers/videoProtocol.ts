/**
 * 万相 3.0 / 可灵 4.0 的请求体与任务响应解析。
 * 不发网络请求，方便在没有 Key 时做单测。
 */

export type VideoMode = 'image' | 'reference'

export interface VideoReference {
  kind: 'image' | 'video'
  url: string
  /** 秒。参考视频必填，用来卡住官方时长上限。 */
  duration?: number
}

/** 提示词片段。图片/视频的 index 是该类型里的序号（从 1 开始），对应上传顺序，不是内部素材 id。 */
export interface PromptPart {
  type: 'text' | 'image' | 'video'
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
}

export const WAN_REF_IMAGE_MAX = 10
export const WAN_REF_VIDEO_MAX = 5
export const KLING_REF_COMBINED_MAX = 15

export interface VideoTaskView {
  status: 'queued' | 'in_progress' | 'completed' | 'failed'
  progress: number
  videoUrl?: string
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

export function composePrompt(adapter: 'wan' | 'kling', parts: PromptPart[]): string {
  return parts.map((part) => {
    if (part.type === 'text') return part.text || ''
    const index = part.index
    if (!index || !Number.isInteger(index) || index < 1) throw new Error('引用序号无效')
    if (adapter === 'kling') return part.type === 'image' ? `@image_${index}` : `@video_${index}`
    return part.type === 'image' ? `图${index}` : `视频${index}`
  }).join('')
}

/** 官方数量和时长。返回错误文案，通过则返回 null。 */
export function validateReferences(adapter: 'wan' | 'kling', refs: VideoReference[]): string | null {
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
    if (adapter === 'kling') {
      if (duration < 3 || duration > 30) return '可灵参考视频每段需在 3–30 秒'
    } else if (duration < 1 || duration > 15) {
      return '万相参考视频每段需在 1–15 秒'
    }
    total += duration
  }
  if (adapter === 'kling' && total > 30) return '可灵参考视频总时长不超过 30 秒'
  if (adapter !== 'kling' && total > 15) return '万相参考视频总时长不超过 15 秒'
  return null
}

function referencePrompt(adapter: 'wan' | 'kling', req: VideoGenRequest): string {
  const refs = req.references || []
  const counts = {
    image: refs.filter((item) => item.kind === 'image').length,
    video: refs.filter((item) => item.kind === 'video').length,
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

export function klingResolution(resolution: string): '720p' | '1080p' {
  const value = resolution.toLowerCase()
  if (value === '720p') return '720p'
  if (value === '1080p') return '1080p'
  throw new Error('可灵 4.0 只支持 720P / 1080P')
}

export function buildKlingRequest(req: VideoGenRequest): { path: string; body: Record<string, unknown> } {
  const resolution = klingResolution(req.resolution)
  if (req.mode === 'reference') {
    if (req.firstFrameUrl || req.lastFrameUrl) throw new Error('首尾帧不能和参考素材一起提交')
    const error = validateReferences('kling', req.references || [])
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
    return {
      path: `/omni-video/${req.model}`,
      body: { contents, settings, options: { watermark_info: { enabled: false } } },
    }
  }
  if ((req.references || []).length) throw new Error('图生视频不能附带参考素材')
  if (!req.firstFrameUrl) throw new Error('请上传首帧')
  const contents: Array<Record<string, string>> = []
  if (req.prompt) contents.push({ type: 'prompt', text: req.prompt })
  contents.push({ type: 'first_frame', url: req.firstFrameUrl, id: 'frame_1' })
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
