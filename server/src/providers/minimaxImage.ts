import type {
  ChatRequest,
  ChatResult,
  ConnectionTestResult,
  ImageGenRequest,
  ImageGenSubmitResult,
  ImageProviderAdapter,
  ImageTaskStatus,
  ProviderRuntimeConfig,
} from './types.js'
import { extractErrorMessage, getJson, joinUrl, postJson, ProviderCallError } from './http.js'
import { resolveUpstreamImageUrls } from '../utils/upstreamImages.js'
import {
  MINIMAX_IMAGE_TIMEOUT_MS,
  buildMinimaxImageCall,
  readMinimaxImages,
  redactMinimaxText,
  resolveMinimaxImageBase,
} from './minimaxImageProtocol.js'

/**
 * 官方图片渠道（同步）。
 * 无参考图：POST /v1/images/generations。
 * 有参考图：POST /v1/images/edits。
 * 接口不能幂等，成功或结果不明时都不自动重试。结果 URL 由生图编排转存，不长期只存上游地址。
 */
export const minimaxImageAdapter: ImageProviderAdapter = {
  code: 'minimax_image',
  label: 'MiniMax 官方生图',
  description: '同步文生图与图片编辑。Key 配在本渠道，用户不用单独填写。',

  async chat(_req: ChatRequest, _ctx: ProviderRuntimeConfig): Promise<ChatResult> {
    throw new ProviderCallError('该渠道只支持图片生成')
  },

  async testConnection(ctx): Promise<ConnectionTestResult> {
    if (!ctx.apiKey) return { ok: false, message: '未配置 API Key' }
    const started = Date.now()
    try {
      // 只探测鉴权，不调用生图或编辑，避免产生费用。
      const result = await getJson(joinUrl(resolveMinimaxImageBase(ctx.baseUrl), '/v1/models'), {
        Authorization: `Bearer ${ctx.apiKey}`,
      }, 20_000)
      if (result.status === 401 || result.status === 403) {
        return { ok: false, message: 'API Key 无效', latencyMs: Date.now() - started }
      }
      return { ok: true, message: '连接已探测，未调用生图', latencyMs: Date.now() - started }
    } catch (error: any) {
      return { ok: false, message: redactMinimaxText(error?.message || '连接失败', ctx.apiKey), latencyMs: Date.now() - started }
    }
  },

  async testImageConnection(ctx, _testModel): Promise<ConnectionTestResult> {
    return this.testConnection(ctx)
  },

  async submitImageTask(req: ImageGenRequest, ctx: ProviderRuntimeConfig): Promise<ImageGenSubmitResult> {
    if (!ctx.apiKey) throw new ProviderCallError('未配置 API Key（请先在该渠道下设置主 Key）')
    const imageUrls = await resolveUpstreamImageUrls('minimax_image', req.imageUrls, {
      baseUrl: ctx.baseUrl,
      apiKey: ctx.apiKey,
    })
    const call = buildMinimaxImageCall({
      prompt: req.prompt,
      aspectRatio: req.aspectRatio,
      resolution: req.resolution,
      imageUrls,
      n: 1,
    })
    let result
    try {
      result = await postJson(
        joinUrl(resolveMinimaxImageBase(ctx.baseUrl), call.path),
        { Authorization: `Bearer ${ctx.apiKey}` },
        call.body,
        MINIMAX_IMAGE_TIMEOUT_MS,
      )
    } catch (error: any) {
      throw new ProviderCallError(redactMinimaxText(error?.message || '生图请求失败', ctx.apiKey))
    }
    if (result.status !== 200) {
      throw new ProviderCallError(redactMinimaxText(extractErrorMessage(result, '生图请求失败'), ctx.apiKey), result.status)
    }
    return { mode: 'sync', images: readMinimaxImages(result.json) }
  },

  async queryImageTask(_providerTaskId: string, _ctx: ProviderRuntimeConfig): Promise<ImageTaskStatus> {
    return { status: 'failed', progress: 0, resultUrls: [], errorMessage: '同步渠道不支持任务轮询' }
  },
}
