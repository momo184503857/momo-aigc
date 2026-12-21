import { getJson, postJson, joinUrl, extractErrorMessage, ProviderCallError } from './http.js'
import type { ProviderAdapter, ProviderRuntimeConfig, ChatRequest, ChatResult, ConnectionTestResult } from './types.js'
import {
  buildHappyWanBody, buildWanBody, isHappyWanModel, parseWanQuery, parseWanSubmit, redactSecret, resolveBailianBase,
  type VideoGenRequest, type VideoTaskView,
} from './videoProtocol.js'

async function fail(result: { status: number; json: any; text: string }, secret: string, fallback: string): Promise<never> {
  throw new ProviderCallError(redactSecret(extractErrorMessage(result, fallback), secret), result.status, result.json)
}

export const bailianVideoAdapter: ProviderAdapter & {
  submitVideo(req: VideoGenRequest, ctx: ProviderRuntimeConfig): Promise<{ providerTaskId: string }>
  queryVideo(providerTaskId: string, ctx: ProviderRuntimeConfig): Promise<VideoTaskView>
} = {
  code: 'bailian_video',
  label: '阿里云百炼视频',
  description: '阿里云百炼万相 3.0 / HappyWan 异步视频。Base URL 可填北京业务空间根地址或默认百炼地址。',

  async chat(_req: ChatRequest, _ctx: ProviderRuntimeConfig): Promise<ChatResult> {
    throw new ProviderCallError('该渠道只支持视频生成')
  },

  async testConnection(ctx: ProviderRuntimeConfig): Promise<ConnectionTestResult> {
    if (!ctx.apiKey) return { ok: false, message: '未配置 API Key' }
    const started = Date.now()
    const base = resolveBailianBase(ctx.baseUrl)
    try {
      const result = await getJson(joinUrl(base, '/api/v1/tasks/auth-probe'), {
        Authorization: `Bearer ${ctx.apiKey}`,
      }, 20_000)
      if (result.status === 401 || result.status === 403) {
        return { ok: false, message: 'API Key 无效', latencyMs: Date.now() - started }
      }
      return { ok: true, message: '鉴权请求已发出（探测任务不存在是正常的）', latencyMs: Date.now() - started }
    } catch (error: any) {
      return { ok: false, message: redactSecret(error?.message || '连接失败', ctx.apiKey), latencyMs: Date.now() - started }
    }
  },

  async submitVideo(req, ctx) {
    if (!ctx.apiKey) throw new ProviderCallError('未配置百炼 API Key')
    const base = resolveBailianBase(ctx.baseUrl)
    const happywan = isHappyWanModel(req.model)
    const body = happywan ? buildHappyWanBody(req) : buildWanBody(req)
    const fallback = happywan ? 'HappyWan 视频提交失败' : '万相视频提交失败'
    const result = await postJson(
      joinUrl(base, '/api/v1/services/aigc/video-generation/video-synthesis'),
      { Authorization: `Bearer ${ctx.apiKey}`, 'X-DashScope-Async': 'enable' },
      body,
      60_000,
    )
    if (result.status >= 400 || result.json?.code) await fail(result, ctx.apiKey, fallback)
    try {
      return { providerTaskId: parseWanSubmit(result.json) }
    } catch (error: any) {
      throw new ProviderCallError(redactSecret(error.message || fallback, ctx.apiKey))
    }
  },

  async queryVideo(providerTaskId, ctx) {
    if (!ctx.apiKey) throw new ProviderCallError('未配置百炼 API Key')
    const base = resolveBailianBase(ctx.baseUrl)
    const result = await getJson(joinUrl(base, `/api/v1/tasks/${encodeURIComponent(providerTaskId)}`), {
      Authorization: `Bearer ${ctx.apiKey}`,
    }, 30_000)
    if (result.status === 401 || result.status === 403) await fail(result, ctx.apiKey, '万相任务查询失败')
    if (result.status >= 400 && !result.json?.output) await fail(result, ctx.apiKey, '万相任务查询失败')
    return parseWanQuery(result.json)
  },
}
