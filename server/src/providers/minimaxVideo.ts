import { getJson, postJson, joinUrl, extractErrorMessage, ProviderCallError } from './http.js'
import type { ProviderAdapter, ProviderRuntimeConfig, ChatRequest, ChatResult, ConnectionTestResult } from './types.js'
import {
  buildMinimaxRequest, parseMinimaxQuery, parseMinimaxSubmit, redactSecret,
  resolveMinimaxVideoOrigin, MINIMAX_VIDEO_QUERY_PATH,
  type VideoGenRequest, type VideoTaskView,
} from './videoProtocol.js'

function redact(message: string, secret: string): string {
  return redactSecret(message, secret).replace(/Bearer\s+\S+/gi, 'Bearer ***')
}

function queryUrl(base: string, taskId: string): string {
  return joinUrl(resolveMinimaxVideoOrigin(base), `${MINIMAX_VIDEO_QUERY_PATH}/${encodeURIComponent(taskId)}`)
}

/**
 * 官方视频 V2。异步：创建任务拿 task_id，再查 /v2/query/video_generation/:task_id。
 * 与生图共用同一个 MiniMax 服务商和 Key。渠道 Base URL 可以仍是 /v1，请求会改打到 origin 的 /v2。
 * 结果地址由视频编排转存，不把第三方临时链接当成已落在本站。
 */
export const minimaxVideoAdapter: ProviderAdapter & {
  submitVideo(req: VideoGenRequest, ctx: ProviderRuntimeConfig): Promise<{ providerTaskId: string }>
  queryVideo(providerTaskId: string, ctx: ProviderRuntimeConfig): Promise<VideoTaskView>
} = {
  code: 'minimax_video',
  label: 'MiniMax 视频',
  description: '官方视频 V2。与生图共用 MiniMax 渠道的 Key，不要另建服务商或再填一把 Key。',

  async chat(_req: ChatRequest, _ctx: ProviderRuntimeConfig): Promise<ChatResult> {
    throw new ProviderCallError('该渠道只支持视频生成')
  },

  async testConnection(ctx: ProviderRuntimeConfig): Promise<ConnectionTestResult> {
    if (!ctx.apiKey) return { ok: false, message: '未配置 API Key' }
    const started = Date.now()
    try {
      const result = await getJson(queryUrl(ctx.baseUrl, 'auth-probe'), {
        Authorization: `Bearer ${ctx.apiKey}`,
      }, 20_000)
      if (result.status === 401 || result.status === 403) {
        return { ok: false, message: 'API Key 无效', latencyMs: Date.now() - started }
      }
      return { ok: true, message: '鉴权请求已发出（探测任务不存在是正常的）', latencyMs: Date.now() - started }
    } catch (error: any) {
      return { ok: false, message: redact(error?.message || '连接失败', ctx.apiKey), latencyMs: Date.now() - started }
    }
  },

  async submitVideo(req, ctx) {
    if (!ctx.apiKey) throw new ProviderCallError('未配置 MiniMax API Key')
    const built = buildMinimaxRequest(req)
    let result
    try {
      result = await postJson(joinUrl(resolveMinimaxVideoOrigin(ctx.baseUrl), built.path), {
        Authorization: `Bearer ${ctx.apiKey}`,
      }, built.body, 60_000)
    } catch (error: any) {
      throw new ProviderCallError(redact(error?.message || 'MiniMax 视频提交失败', ctx.apiKey))
    }
    if (result.status >= 400 || result.json?.error) {
      throw new ProviderCallError(redact(extractErrorMessage(result, 'MiniMax 视频提交失败'), ctx.apiKey), result.status, result.json)
    }
    try {
      return { providerTaskId: parseMinimaxSubmit(result.json) }
    } catch (error: any) {
      throw new ProviderCallError(redact(error.message || 'MiniMax 视频提交失败', ctx.apiKey))
    }
  },

  async queryVideo(providerTaskId, ctx) {
    if (!ctx.apiKey) throw new ProviderCallError('未配置 MiniMax API Key')
    let result
    try {
      result = await getJson(queryUrl(ctx.baseUrl, providerTaskId), {
        Authorization: `Bearer ${ctx.apiKey}`,
      }, 30_000)
    } catch (error: any) {
      throw new ProviderCallError(redact(error?.message || 'MiniMax 任务查询失败', ctx.apiKey))
    }
    if (result.status === 400) return parseMinimaxQuery(result.json)
    if (result.status === 401 || result.status === 403 || result.status >= 400) {
      throw new ProviderCallError(redact(extractErrorMessage(result, 'MiniMax 任务查询失败'), ctx.apiKey), result.status, result.json)
    }
    const view = parseMinimaxQuery(result.json)
    if (view.errorMessage) view.errorMessage = redact(view.errorMessage, ctx.apiKey)
    return view
  },
}
