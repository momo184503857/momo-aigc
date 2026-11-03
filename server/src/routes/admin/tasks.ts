import { imageRetention } from '../../utils/imageRetentionRuntime.js'
import { Router } from 'express'
import { db } from '../../db/index.js'
import { authMiddleware, AuthRequest } from '../../middleware/auth.js'
import { adminMiddleware } from '../../middleware/admin.js'
import { bjDateRangeClause } from '../../utils/datetime.js'
import { ADMIN_TASK_PAGE_SIZE_MAX, parseTaskListRow, positiveInt, TASK_PAGE_MAX, taskListSelect } from '../../utils/taskList.js'
import { findSecretField } from '../../utils/noApiKey.js'
import { bindClientDirectProviderTask } from '../../utils/clientDirectOrphan.js'

export const adminTasksRouter = Router()

adminTasksRouter.use(authMiddleware, adminMiddleware)

// List all tasks
adminTasksRouter.get('/', (req: AuthRequest, res) => {
  const page = positiveInt(req.query.page, 1, TASK_PAGE_MAX)
  const pageSize = positiveInt(req.query.pageSize, 20, ADMIN_TASK_PAGE_SIZE_MAX)
  const status = req.query.status as string | undefined
  const userId = req.query.user_id as string | undefined
  const startDate = req.query.start_date as string | undefined
  const endDate = req.query.end_date as string | undefined

  let where = 'WHERE 1=1'
  const params: any[] = []

  if (status) {
    where += ' AND t.status = ?'
    params.push(status)
  }
  if (userId) {
    where += ' AND t.user_id = ?'
    params.push(userId)
  }
  const range = bjDateRangeClause('t.created_at', startDate, endDate)
  if (range.clause) {
    where += range.clause
    params.push(...range.params)
  }

  const countRow = db.prepare(
    `SELECT COUNT(*) as total FROM generation_tasks t ${where}`
  ).get(...params) as any

  const rows = db.prepare(`
    SELECT ${taskListSelect('t')}, t.provider_task_id, t.client_direct, u.username
    FROM generation_tasks t
    LEFT JOIN users u ON t.user_id = u.id
    ${where}
    ORDER BY t.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, pageSize, (page - 1) * pageSize)

  res.json({
    success: true,
    data: {
      records: (rows as any[]).map((row) => {
        const parsed = imageRetention().decorateTask(parseTaskListRow(row))
        parsed.route_attempts = db.prepare(`
          SELECT a.*, p.name AS provider_name, m.display_name AS channel_model_name, k.name AS key_name
          FROM generation_route_attempts a
          LEFT JOIN api_providers p ON p.id = a.provider_id
          LEFT JOIN ai_models m ON m.id = a.channel_model_id
          LEFT JOIN api_provider_keys k ON k.id = a.provider_key_id
          WHERE a.task_id = ? ORDER BY a.attempt_no ASC
        `).all(row.id)
        return parsed
      }),
      total: countRow.total, page, pageSize,
    },
  })
})

// 把已知 ToAPIs 任务号写回卡住的浏览器直连任务。用户下次打开页面会继续查询并转存，Key 仍只留在浏览器。
adminTasksRouter.post('/:id/client-bind', (req: AuthRequest, res) => {
  if (findSecretField(req.body)) {
    res.status(400).json({ success: false, error: 'API Key 不能提交到服务器' })
    return
  }
  const task = db.prepare('SELECT id, user_id FROM generation_tasks WHERE id = ?').get(req.params.id) as { id: number; user_id: number } | undefined
  if (!task) {
    res.status(404).json({ success: false, error: '任务不存在' })
    return
  }
  const result = bindClientDirectProviderTask(db, task.id, task.user_id, req.body?.providerTaskId)
  if (!result.ok) {
    res.status(result.status).json({ success: false, error: result.error })
    return
  }
  const updated = db.prepare('SELECT id, status, provider_task_id FROM generation_tasks WHERE id = ?').get(task.id)
  res.json({ success: true, data: updated })
})

// Delete a task (admin)
adminTasksRouter.delete('/:id', (req: AuthRequest, res) => {
  const result = db.prepare('DELETE FROM generation_tasks WHERE id = ?').run(req.params.id)
  if (result.changes === 0) {
    res.status(404).json({ success: false, error: '任务不存在' })
    return
  }
  res.json({ success: true })
})
