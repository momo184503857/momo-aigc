/**
 * 浏览器直连任务把上游进度/失败写回本站。PM2 重启期间这两次 POST 会 502，
 * 不重试的话 provider_task_id 永远为空，界面一直停在「生产中」。
 */

export const CLIENT_REPORT_ATTEMPTS = 4
export const CLIENT_REPORT_DELAYS_MS = [400, 1000, 2000]
export const CLIENT_REPORT_RECOVERY_ATTEMPTS = 8

const PENDING_PREFIX = 'momo:client-report:'

export interface PendingClientReport {
  message: string
  providerTaskId?: string
  attemptsLeft: number
}

export class ClientReportError extends Error {
  taskId: number
  taskNo: string
  providerTaskId?: string
  code: string

  constructor(message: string, info: { taskId: number; taskNo?: string; providerTaskId?: string; code?: string }) {
    super(message)
    this.name = 'ClientReportError'
    this.taskId = info.taskId
    this.taskNo = info.taskNo || ''
    this.providerTaskId = info.providerTaskId
    this.code = info.code || 'CLIENT_PROGRESS_LOST'
  }
}

export function isClientReportError(error: unknown): error is ClientReportError {
  if (error instanceof ClientReportError) return true
  if (!error || typeof error !== 'object') return false
  const candidate = error as { name?: string; taskId?: unknown; message?: unknown }
  return candidate.name === 'ClientReportError'
    && typeof candidate.taskId === 'number'
    && typeof candidate.message === 'string'
}

export function progressLostMessage(providerTaskId: string): string {
  return `上游已受理（任务号 ${providerTaskId}），但任务号没能写回服务器。请打开任务详情，绑定该任务号后继续转存。若一直无法写回，系统会在几分钟内自动结束任务，避免一直显示生产中。`
}

export function reportLostMessage(reason: string): string {
  return `生成失败，且失败结果没能写回服务器：${reason}。任务可能仍显示生产中，系统会在几分钟后自动结束。`
}

export function isRetryableReportError(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status
  if (typeof status !== 'number') return true
  return status >= 500
}

export async function retryReport<T>(
  run: () => Promise<T>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  let last: unknown
  for (let attempt = 0; attempt < CLIENT_REPORT_ATTEMPTS; attempt += 1) {
    try {
      return await run()
    } catch (error) {
      last = error
      if (!isRetryableReportError(error) || attempt >= CLIENT_REPORT_ATTEMPTS - 1) throw error
      await wait(CLIENT_REPORT_DELAYS_MS[attempt] ?? 1000)
    }
  }
  throw last
}

function reportStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

export function rememberPendingReport(taskId: number, value: PendingClientReport): void {
  const store = reportStorage()
  if (!store || !Number.isFinite(taskId) || taskId <= 0) return
  try {
    store.setItem(PENDING_PREFIX + taskId, JSON.stringify(value))
  } catch { /* 隐私模式等写不进 sessionStorage 时，界面仍会显示本次错误 */ }
}

export function readPendingReport(taskId: number): PendingClientReport | null {
  const store = reportStorage()
  if (!store || !Number.isFinite(taskId) || taskId <= 0) return null
  try {
    const raw = store.getItem(PENDING_PREFIX + taskId)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PendingClientReport
    if (!parsed || typeof parsed.message !== 'string') return null
    return {
      message: parsed.message,
      providerTaskId: typeof parsed.providerTaskId === 'string' ? parsed.providerTaskId : undefined,
      attemptsLeft: Number.isFinite(parsed.attemptsLeft) ? parsed.attemptsLeft : 0,
    }
  } catch {
    return null
  }
}

export function clearPendingReport(taskId: number): void {
  const store = reportStorage()
  if (!store || !taskId) return
  try { store.removeItem(PENDING_PREFIX + taskId) } catch { /* ignore */ }
}
