import http from './http'
import type { SunburstOptions } from '../../server/src/providers/sunburstOptions'
export type { SunburstOptions } from '../../server/src/providers/sunburstOptions'
import {
  clearPendingReport,
  isRetryableReportError,
  readPendingReport,
  rememberPendingReport,
  retryReport,
} from './clientReport'

/**
 * 生图编排 API（ai-provider 重构）。
 * 服务端统一编排：提交（校验/计价预扣/落库/派发）→ 轮询（查上游/转存 OSS/失败退款）。
 * 前端不再直调任何上游渠道，转存由服务端完成。
 */

export interface GenerationSubmitParams extends SunburstOptions {
  /** 逻辑模型 id；浏览器按本地 Key 选择可直连渠道 */
  logicalModelId: number
  /** 平台或自建渠道模型引用，不含 Key */
  channelRef?: string
  prompt: string
  prompt_truncated?: boolean
  userPrompt?: string
  systemPrompt?: string
  aspectRatio: string
  resolution: string
  /** 生成数量（服务端拆成多条任务） */
  n?: number
  /** 参考图（前端已上传 OSS 的 URL） */
  refImageUrls?: string[]
  templateImageIds?: number[]
  featureId?: string
  supplementaryImages?: { name: string; url: string }[]
  promptSegments?: Record<string, string>
  negativePrompt?: string
  suiteId?: number
  pointIndex?: number
  clientBusinessId?: string
}

export interface GenerationSubmitResult {
  tasks: Array<{ id: number; taskNo: string; status: string }>
  inputImageUrls: string[]
  callMode?: 'client_direct' | 'server_relay'
  billingMode?: 'points'
  balance?: number
  totalCost?: number
}

export interface GenerationStatus {
  status: string
  progress: number
  resultUrls: string[]
  errorMessage?: string
  errorCode?: string
  expiresAt?: string
  taskNo?: string
  /** 渠道侧任务号（异步渠道如 toapis 才有） */
  providerTaskId?: string | null
  completedAt?: string
  clientDirect?: boolean
  taskId?: number
  keyRef?: string | null
  baseUrl?: string | null
  adapter?: string | null
  upstreamModel?: string | null
  logicalCode?: string | null
  aspectRatio?: string | null
  resolution?: string | null
}

export interface GenerationTaskSummary {
  queued: number
  generating: number
  importing: number
  active: number
}

export interface GenerationTaskRecord {
  id: number
  task_no?: string
  taskNo?: string
  /** 渠道侧任务号（异步渠道如 toapis 才有） */
  provider_task_id?: string | null
  model: string
  prompt: string
  resolution?: string | null
  aspect_ratio?: string | null
  aspectRatio?: string | null
  status: string
  progress?: number | null
  result_image_urls?: string[]
  input_image_urls?: string[]
  error_message?: string | null
  feature_id?: string | null
  user_prompt?: string
  supplementaryImages?: { name: string; url: string }[]
  created_at: string
  completed_at?: string | null
  channelProviderName?: string | null
  channelModelName?: string | null
  logicalCode?: string | null
  points_cost?: number
  [key: string]: unknown
}

function failedReportOverlay(
  res: { data?: { data?: GenerationStatus } },
  message: string,
) {
  return {
    ...res,
    data: {
      success: true,
      ...res.data,
      data: {
        ...(res.data?.data || { status: 'failed', progress: 0, resultUrls: [] }),
        status: 'failed',
        errorMessage: message,
        errorCode: 'CLIENT_PROGRESS_LOST',
      },
    },
  }
}

async function advanceAndRefetch(taskId: number | string, data: GenerationStatus) {
  const { advanceClientTask } = await import('./clientGeneration')
  await advanceClientTask(data)
  return http.get(`/generations/${taskId}/status`)
}

export const generationApi = {
  /** 当前用户的全量待完成任务数，不受任务列表分页和筛选影响 */
  summary(): Promise<{ data: { data: GenerationTaskSummary } }> {
    return http.get('/generations/summary')
  },
  /** 提交生成任务（n>1 服务端返回多条任务） */
  submit(params: GenerationSubmitParams): Promise<{ data: { success: boolean; data: GenerationSubmitResult; error?: string } }> {
    return http.post('/generations', params, { timeout: 90000 })
  },

  /** 单次状态。浏览器直连任务会在本地再查一次上游，Key 不经过本接口。 */
  async getStatus(taskId: number | string): Promise<{ data: { success: boolean; data: GenerationStatus } }> {
    const res = await http.get(`/generations/${taskId}/status`)
    const data = res.data?.data as GenerationStatus | undefined
    if (!data?.clientDirect || data.status === 'completed') return res

    const taskKey = Number(data.taskId || taskId)
    const pending = readPendingReport(taskKey)
    if (data.providerTaskId) clearPendingReport(taskKey)

    if (pending?.providerTaskId && !data.providerTaskId) {
      if ((pending.attemptsLeft ?? 0) > 0) {
        rememberPendingReport(taskKey, { ...pending, attemptsLeft: pending.attemptsLeft - 1 })
        try {
          await generationApi.clientProgress(taskKey, {
            providerTaskId: pending.providerTaskId,
            progress: Math.max(5, data.progress || 0),
          }, { retry: false })
          clearPendingReport(taskKey)
          const revived = await http.get(`/generations/${taskId}/status`)
          const next = revived.data?.data as GenerationStatus | undefined
          if (next?.clientDirect && next.providerTaskId && next.status !== 'completed' && next.status !== 'failed') {
            return advanceAndRefetch(taskId, next)
          }
          return revived
        } catch (error) {
          if (!isRetryableReportError(error)) {
            rememberPendingReport(taskKey, { ...pending, attemptsLeft: 0 })
          }
          if (data.status === 'failed') return res
          return failedReportOverlay(res, pending.message)
        }
      }
      if (data.status !== 'failed') return failedReportOverlay(res, pending.message)
    } else if (pending && !data.providerTaskId && data.status !== 'failed') {
      return failedReportOverlay(res, pending.message)
    }

    if (data.status === 'failed') return res
    return advanceAndRefetch(taskId, data)
  },

  clientProgress(
    taskId: number | string,
    body: { providerTaskId?: string; progress?: number },
    options?: { retry?: boolean },
  ) {
    const post = () => http.post(`/generations/${taskId}/client-progress`, body)
    return options?.retry === false ? post() : retryReport(post)
  },

  clientFail(taskId: number | string, errorMessage: string, errorCode = 'UPSTREAM_ERROR') {
    return retryReport(() => http.post(`/generations/${taskId}/client-fail`, { errorMessage, errorCode }))
  },

  /** 把已知的上游任务号写回卡住的浏览器直连任务，之后轮询会继续转存。 */
  clientBind(taskId: number | string, providerTaskId: string) {
    return retryReport(() => http.post(`/generations/${taskId}/client-bind`, { providerTaskId }))
  },

  clientComplete(taskId: number | string, resultUrls: string[]) {
    return http.post(`/generations/${taskId}/client-complete`, { resultUrls })
  },

  /** 已完成但转存失败的任务重跑转存 */
  reimport(taskId: number | string): Promise<{ data: { success: boolean; data: { resultUrls: string[] } } }> {
    return http.post(`/generations/${taskId}/reimport`)
  },

  /** 任务列表（过滤参数兼容旧 /api/tasks） */
  list(params?: {
    page?: number
    pageSize?: number
    status?: string
    model?: string
    feature_id?: string
    suiteId?: number
    remark?: string
    start_date?: string
    end_date?: string
  }): Promise<{ data: { data: { records: GenerationTaskRecord[]; total: number; page: number; pageSize: number } } }> {
    return http.get('/generations', { params })
  },
}
