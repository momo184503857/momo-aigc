import { getJson, postJson, joinUrl, extractErrorMessage, ProviderCallError } from './http.js'
import type { ProviderAdapter, ProviderRuntimeConfig, ChatRequest, ChatResult, ConnectionTestResult } from './types.js'
import {
  buildKlingRequest, parseKlingQuery, parseKlingSubmit, redactSecret, resolveKlingBase,
  type VideoGenRequest, type VideoTaskView,
} from './videoProtocol.js'

export const klingVideoAdapter: ProviderAdapter & {
  submitVideo(req: VideoGenRequest, ctx: ProviderRuntimeConfig): Promise<{ providerTaskId: string }>
  queryVideo(providerTaskId: string, ctx: ProviderRuntimeConfig): Promise<VideoTaskView>
} = {
  code: 'kling_video',
  label: '可灵视频',
  description: '可灵官方 API。中国区默认 https://api-beijing.klingai.com 。',

  async chat(_req: ChatRequest, _ctx: ProviderRuntimeConfig): Promise<ChatResult> {
    throw new ProviderCallError('该渠道只支持视频生成')
  },

  async testConnection(ctx: ProviderRuntimeConfig): Promise<ConnectionTestResult> {
    if (!ctx.apiKey) return { ok: false, message: '未配置 API Key' }
    const started = Date.now()
    const base = resolveKlingBase(ctx.baseUrl)
    try {
      const result = await getJson(`${joinUrl(base, '/tasks')}?task_ids=auth-probe`, {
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
    if (!ctx.apiKey) throw new ProviderCallError('未配置可灵 API Key')
    const base = resolveKlingBase(ctx.baseUrl)
    const { path, body } = buildKlingRequest(req)
    const result = await postJson(joinUrl(base, path), {
      Authorization: `Bearer ${ctx.apiKey}`,
    }, body, 60_000)
    if (result.status >= 400) {
      throw new ProviderCallError(redactSecret(extractErrorMessage(result, '可灵视频提交失败'), ctx.apiKey), result.status, result.json)
    }
    try {
      return { providerTaskId: parseKlingSubmit(result.json) }
    } catch (error: any) {
      throw new ProviderCallError(redactSecret(error.message || '可灵视频提交失败', ctx.apiKey))
    }
  },

  async queryVideo(providerTaskId, ctx) {
    if (!ctx.apiKey) throw new ProviderCallError('未配置可灵 API Key')
    const base = resolveKlingBase(ctx.baseUrl)
    const result = await getJson(`${joinUrl(base, '/tasks')}?task_ids=${encodeURIComponent(providerTaskId)}`, {
      Authorization: `Bearer ${ctx.apiKey}`,
    }, 30_000)
    if (result.status === 401 || result.status === 403) {
      throw new ProviderCallError(redactSecret(extractErrorMessage(result, '可灵任务查询失败'), ctx.apiKey), result.status, result.json)
    }
    if (result.status >= 400) {
      throw new ProviderCallError(redactSecret(extractErrorMessage(result, '可灵任务查询失败'), ctx.apiKey), result.status, result.json)
    }
    return parseKlingQuery(result.json, providerTaskId)
  },
}
