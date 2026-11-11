import { getJson, postJson, joinUrl, extractErrorMessage, ProviderCallError } from './http.js'
import type { ProviderAdapter, ProviderRuntimeConfig, ChatRequest, ChatResult, ConnectionTestResult } from './types.js'
import {
  buildSeedanceRequest, parseSeedanceQuery, parseSeedanceSubmit, redactSecret, resolveSeedanceBase,
  SEEDANCE_TASKS_PATH,
  type VideoGenRequest, type VideoTaskView,
} from './videoProtocol.js'

function taskUrl(base: string, taskId: string): string {
  return joinUrl(resolveSeedanceBase(base), `${SEEDANCE_TASKS_PATH}/${encodeURIComponent(taskId)}`)
}

export const seedanceVideoAdapter: ProviderAdapter & {
  submitVideo(req: VideoGenRequest, ctx: ProviderRuntimeConfig): Promise<{ providerTaskId: string }>
  queryVideo(providerTaskId: string, ctx: ProviderRuntimeConfig): Promise<VideoTaskView>
} = {
  code: 'seedance_video',
  label: 'Seedance 视频',
  description: '第三方 New API 兼容视频网关，不是火山方舟。Base URL 只填站点根地址，不要带 /v1。',

  async chat(_req: ChatRequest, _ctx: ProviderRuntimeConfig): Promise<ChatResult> {
    throw new ProviderCallError('该渠道只支持视频生成')
  },

  async testConnection(ctx: ProviderRuntimeConfig): Promise<ConnectionTestResult> {
    if (!ctx.apiKey) return { ok: false, message: '未配置 API Key' }
    const started = Date.now()
    try {
      const result = await getJson(taskUrl(ctx.baseUrl, 'auth-probe'), {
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
    if (!ctx.apiKey) throw new ProviderCallError('未配置 Seedance API Key')
    const built = buildSeedanceRequest(req)
    const result = await postJson(joinUrl(resolveSeedanceBase(ctx.baseUrl), built.path), {
      Authorization: `Bearer ${ctx.apiKey}`,
    }, built.body, 60_000)
    if (result.status >= 400 || result.json?.error) {
      throw new ProviderCallError(redactSecret(extractErrorMessage(result, 'Seedance 视频提交失败'), ctx.apiKey), result.status, result.json)
    }
    try {
      return { providerTaskId: parseSeedanceSubmit(result.json) }
    } catch (error: any) {
      throw new ProviderCallError(redactSecret(error.message || 'Seedance 视频提交失败', ctx.apiKey))
    }
  },

  async queryVideo(providerTaskId, ctx) {
    if (!ctx.apiKey) throw new ProviderCallError('未配置 Seedance API Key')
    const result = await getJson(taskUrl(ctx.baseUrl, providerTaskId), {
      Authorization: `Bearer ${ctx.apiKey}`,
    }, 30_000)
    if (result.status === 400 && (result.json?.code === 'task_not_exist' || result.json?.message === 'task_not_exist')) {
      return parseSeedanceQuery(result.json)
    }
    if (result.status === 401 || result.status === 403 || result.status >= 400) {
      throw new ProviderCallError(redactSecret(extractErrorMessage(result, 'Seedance 任务查询失败'), ctx.apiKey), result.status, result.json)
    }
    return parseSeedanceQuery(result.json)
  },
}
