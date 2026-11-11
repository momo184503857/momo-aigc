import { ProviderCallError } from './http.js'

/** 官方上游模型名。只放进出站请求，不写入用户能看到的目录或文案。 */
export const MINIMAX_IMAGE_UPSTREAM_MODEL = 'MiniMax-H3-Image'
export const MINIMAX_IMAGE_BASE_URL = 'https://api.minimax.cn/v1'
export const MINIMAX_IMAGE_TIMEOUT_MS = 600_000
export const MINIMAX_IMAGE_LOGICAL_CODE = 'minimax-h3'
export const MINIMAX_IMAGE_DISPLAY_NAME = '神秘模型 3'
/** 用户售价，平台积分。1 积分 = ¥1，所以 0.01 积分显示并扣除 ¥0.01。 */
export const MINIMAX_IMAGE_SALE_YUAN = 0.01
/**
 * 渠道价格表使用的积分。1000 积分 = ¥35，
 * 0.285714 积分经同一换算显示为 ¥0.01。
 */
export const MINIMAX_IMAGE_CHANNEL_CREDITS = 0.285714

const AREAS = ['1K', '2K', '4K'] as const
type Area = (typeof AREAS)[number]

export interface MinimaxImageCall {
  path: '/v1/images/generations' | '/v1/images/edits'
  body: Record<string, unknown>
}

export function resolveMinimaxImageBase(baseUrl: string | null | undefined): string {
  const trimmed = String(baseUrl || '').trim().replace(/\/+$/, '')
  return trimmed || MINIMAX_IMAGE_BASE_URL
}

export function redactMinimaxText(text: string, secret = ''): string {
  let out = String(text || '')
  if (secret) out = out.split(secret).join('***')
  return out.replace(/Bearer\s+\S+/gi, 'Bearer ***')
}

/** 官方示例用图1、图2。序号从 1 开始，对应参考图数组。超出张数的标记保持原样。 */
export function minimaxPrompt(prompt: string, imageCount: number): string {
  if (imageCount < 1) return prompt
  return prompt.replace(/@图片(\d+)/g, (token, raw: string) => {
    const index = Number(raw)
    if (!Number.isInteger(index) || index < 1 || index > imageCount) return token
    return `图${index}`
  })
}

function assertAspect(ratio: string): void {
  if (ratio === 'auto') return
  const match = /^(\d{1,3}):(\d{1,3})$/.exec(ratio)
  if (!match) throw new ProviderCallError(`不支持的宽高比 ${ratio}`)
  const width = Number(match[1])
  const height = Number(match[2])
  if (width < 1 || height < 1 || width * 3 < height || width > height * 3) {
    throw new ProviderCallError('宽高比需在 1:3 到 3:1 之间')
  }
}

/**
 * 文生图走 generations；有 1–16 张参考图走 edits。
 * size 只用 auto，同时传 aspect_ratio 与 area。不传像素宽高，避免和比例、面积同时出现。
 * 不传 stream，也不关闭提示词增强。调用方只发这一次，失败不自动重试。
 */
export function buildMinimaxImageCall(input: {
  prompt: string
  aspectRatio?: string
  resolution?: string
  imageUrls?: string[]
  n?: number
}): MinimaxImageCall {
  const images = input.imageUrls ?? []
  if (images.length > 16) throw new ProviderCallError('参考图最多 16 张')
  if (images.some((url) => !url)) throw new ProviderCallError('参考图地址为空')
  const prompt = minimaxPrompt(input.prompt || '', images.length)
  if (!prompt.trim()) throw new ProviderCallError('请输入提示词')
  if (prompt.length > 32000) throw new ProviderCallError('提示词最长 32000 字')
  const n = input.n ?? 1
  if (!Number.isInteger(n) || n < 1 || n > 10) throw new ProviderCallError('生成张数须为 1 到 10')
  const area = String(input.resolution || '')
  if (!AREAS.includes(area as Area)) throw new ProviderCallError(`不支持的清晰度 ${area || '空'}`)
  const aspect = String(input.aspectRatio || 'auto').trim() || 'auto'
  assertAspect(aspect)

  const body: Record<string, unknown> = {
    model: MINIMAX_IMAGE_UPSTREAM_MODEL,
    prompt,
    n,
    response_format: 'url',
    output_format: 'jpeg',
    size: 'auto',
    aspect_ratio: aspect,
    area,
  }
  if (images.length > 0) {
    body.images = images.map((imageUrl) => ({ image_url: imageUrl }))
    return { path: '/v1/images/edits', body }
  }
  return { path: '/v1/images/generations', body }
}

export function readMinimaxImages(payload: unknown): Array<{ url: string; mimeType: string }> {
  const data = (payload as { data?: unknown } | null)?.data
  if (!Array.isArray(data) || data.length === 0) {
    throw new ProviderCallError('上游未返回任何图片')
  }
  const images: Array<{ url: string; mimeType: string }> = []
  const errors: string[] = []
  for (const item of data) {
    if (!item || typeof item !== 'object') continue
    const row = item as { url?: unknown; error?: { message?: unknown; code?: unknown } }
    if (row.error) {
      errors.push(String(row.error.message || row.error.code || '生成失败'))
      continue
    }
    if (typeof row.url === 'string' && row.url) images.push({ url: row.url, mimeType: 'image/jpeg' })
  }
  if (images.length === 0) throw new ProviderCallError(errors.join('；') || '上游未返回任何图片')
  return images
}
