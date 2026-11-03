import type { Database } from 'better-sqlite3'

/**
 * 浏览器直连任务在上游已受理、但 provider_task_id 没写回时会停在 submitted。
 * 超过短超时后标失败，避免界面一直「生产中」。已知上游任务号可再绑定回来。
 */
export const CLIENT_DIRECT_ORPHAN_TIMEOUT_MIN = 3

export const CLIENT_DIRECT_ORPHAN_CODE = 'CLIENT_PROGRESS_LOST'

export const CLIENT_DIRECT_ORPHAN_MESSAGE =
  '上游任务号没有写回服务器，任务已自动结束，避免一直显示生产中。若 ToAPIs 已经出图，请在任务详情填入上游任务号并绑定，绑定后会继续转存到本站。'

type SqlDatabase = Pick<Database, 'prepare'>

export function failStuckClientDirectTasks(
  database: SqlDatabase,
  timeoutMin = CLIENT_DIRECT_ORPHAN_TIMEOUT_MIN,
): number {
  const minutes = Number.isFinite(timeoutMin) && timeoutMin > 0
    ? timeoutMin
    : CLIENT_DIRECT_ORPHAN_TIMEOUT_MIN
  const result = database.prepare(`
    UPDATE generation_tasks
    SET status = 'failed',
        error_code = ?,
        error_message = ?,
        points_cost = 0,
        updated_at = CURRENT_TIMESTAMP
    WHERE COALESCE(client_direct, 0) = 1
      AND status IN ('submitted', 'queued', 'in_progress')
      AND (provider_task_id IS NULL OR provider_task_id = '')
      AND created_at <= datetime('now', ?)
  `).run(CLIENT_DIRECT_ORPHAN_CODE, CLIENT_DIRECT_ORPHAN_MESSAGE, `-${minutes} minutes`)
  return Number(result.changes || 0)
}

export function readProviderTaskId(value: unknown): { ok: true; id: string } | { ok: false; error: string } {
  if (typeof value !== 'string' || value.trim() === '') {
    return { ok: false, error: '请填写上游任务号' }
  }
  const id = value.trim()
  if (/\s/.test(id)) return { ok: false, error: '上游任务号不能包含空格' }
  return { ok: true, id: id.slice(0, 255) }
}

export function bindClientDirectProviderTask(
  database: SqlDatabase,
  taskId: number,
  userId: number,
  providerTaskId: unknown,
): { ok: true } | { ok: false; status: number; error: string } {
  const parsed = readProviderTaskId(providerTaskId)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }

  const task = database.prepare(`
    SELECT id, user_id, status, client_direct, provider_task_id
    FROM generation_tasks WHERE id = ?
  `).get(taskId) as {
    id: number
    user_id: number
    status: string
    client_direct?: number | null
    provider_task_id?: string | null
  } | undefined

  if (!task || Number(task.user_id) !== Number(userId)) {
    return { ok: false, status: 404, error: '任务不存在' }
  }
  if (!task.client_direct) {
    return { ok: false, status: 409, error: '该任务不是浏览器直连任务' }
  }
  if (task.status === 'completed') {
    return { ok: false, status: 409, error: '任务已完成，不能再绑定上游任务号' }
  }
  if (task.provider_task_id) {
    return { ok: false, status: 409, error: '任务已有上游任务号' }
  }

  const updated = database.prepare(`
    UPDATE generation_tasks
    SET provider_task_id = ?,
        status = 'in_progress',
        progress = CASE WHEN COALESCE(progress, 0) < 5 THEN 5 ELSE progress END,
        error_code = NULL,
        error_message = NULL,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
      AND user_id = ?
      AND COALESCE(client_direct, 0) = 1
      AND status != 'completed'
      AND (provider_task_id IS NULL OR provider_task_id = '')
  `).run(parsed.id, taskId, userId)

  if (Number(updated.changes || 0) !== 1) {
    return { ok: false, status: 409, error: '任务状态已变化，请刷新后重试' }
  }
  return { ok: true }
}
