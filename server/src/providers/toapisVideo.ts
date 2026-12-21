import { isLocalFileUrl, readLocalImage } from '../utils/storage.js'
import { extractErrorMessage, getJson, joinUrl, postForm, postJson, ProviderCallError } from './http.js'
import type { ProviderRuntimeConfig } from './types.js'
import { buildToapisVideoRequest, parseToapisVideoQuery, redactSecret, TOAPIS_VIDEO_TASKS_PATH, type VideoGenRequest, type VideoTaskView } from './videoProtocol.js'

const uploadProfiles = {
  image: { path: 'images', limit: 30_000_000, extensions: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } },
  video: { path: 'videos', limit: 50_000_000, extensions: { 'video/mp4': 'mp4', 'video/quicktime': 'mov' } },
  audio: { path: 'audios', limit: 50_000_000, extensions: { 'audio/mpeg': 'mp3', 'audio/wav': 'wav' } },
} as const

function mediaUrl(value: string): string {
  const parsed = URL.canParse(value) ? new URL(value) : null
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new ProviderCallError('ToAPIs 视频素材需要可公开访问的 HTTP(S) 地址')
  }
  return value
}

async function resolveMedia(url: string, kind: keyof typeof uploadProfiles, ctx: ProviderRuntimeConfig): Promise<string> {
  if (!isLocalFileUrl(url)) return mediaUrl(url)
  const file = await readLocalImage(url)
  if (!file) throw new ProviderCallError('参考素材不存在或已删除，请重新上传')
  const profile = uploadProfiles[kind]
  const ext = (profile.extensions as Record<string, string>)[file.mimeType]
  if (!ext) throw new ProviderCallError('ToAPIs 视频素材格式不受支持')
  if (file.buffer.length > profile.limit) throw new ProviderCallError(`素材超过 ToAPIs 上传上限 ${profile.limit / 1_000_000} MB`)
  const form = new FormData()
  form.append('purpose', 'generation')
  form.append('file', new Blob([file.buffer], { type: file.mimeType }), `reference.${ext}`)
  const result = await postForm(joinUrl(ctx.baseUrl, `/v1/uploads/${profile.path}`), { Authorization: `Bearer ${ctx.apiKey}` }, form, 60_000)
  const hosted = result.json?.data?.url
  if (result.status >= 400 || result.json?.success === false || typeof hosted !== 'string') {
    throw new ProviderCallError(redactSecret(extractErrorMessage(result, 'ToAPIs 素材上传失败'), ctx.apiKey), result.status)
  }
  return mediaUrl(hosted)
}

export const toapisVideo = {
  async submitVideo(req: VideoGenRequest, ctx: ProviderRuntimeConfig): Promise<{ providerTaskId: string }> {
    if (!ctx.apiKey) throw new ProviderCallError('未配置 ToAPIs API Key')
    const body = buildToapisVideoRequest(req)
    await Promise.all((['image', 'video', 'audio'] as const).map(async (kind) => {
      const urls = body[`${kind}_urls`]
      if (Array.isArray(urls)) body[`${kind}_urls`] = await Promise.all(urls.map((url) => resolveMedia(url, kind, ctx)))
      const assets = body[`${kind}_with_roles`]
      if (Array.isArray(assets)) {
        body[`${kind}_with_roles`] = await Promise.all(assets.map(async ({ url, role }) => ({
          url: await resolveMedia(url, kind, ctx), role,
        })))
      }
    }))
    if (req.lastFrameUrl) body.last_frame_url = await resolveMedia(req.lastFrameUrl, 'image', ctx)
    const result = await postJson(joinUrl(ctx.baseUrl, TOAPIS_VIDEO_TASKS_PATH), { Authorization: `Bearer ${ctx.apiKey}` }, body, 55_000)
    const id = result.json?.id
    if (result.status >= 400 || result.json?.error || typeof id !== 'string' || !id.trim()) {
      throw new ProviderCallError(redactSecret(extractErrorMessage(result, 'ToAPIs 视频提交失败'), ctx.apiKey), result.status)
    }
    return { providerTaskId: id }
  },

  async queryVideo(id: string, ctx: ProviderRuntimeConfig): Promise<VideoTaskView> {
    if (!ctx.apiKey) throw new ProviderCallError('未配置 ToAPIs API Key')
    const url = joinUrl(ctx.baseUrl, `${TOAPIS_VIDEO_TASKS_PATH}/${encodeURIComponent(id)}`)
    const result = await getJson(url, { Authorization: `Bearer ${ctx.apiKey}` }, 30_000)
    if (result.status >= 400) {
      throw new ProviderCallError(redactSecret(extractErrorMessage(result, 'ToAPIs 视频任务查询失败'), ctx.apiKey), result.status)
    }
    const view = parseToapisVideoQuery(result.json)
    if (view.errorMessage) view.errorMessage = redactSecret(view.errorMessage, ctx.apiKey)
    return view
  },
}
