import type { RequestHandler } from 'express'
import { db } from '../db/index.js'

/** 切换账本期间同时阻止消费和管理员调账。 */
export const pointsMaintenance: RequestHandler = (_req, res, next) => {
  const flag = db.prepare("SELECT value FROM system_config WHERE key = 'points_billing_maintenance'").get() as { value: string } | undefined
  if (flag?.value === '1') { res.status(503).json({ success: false, error: '积分系统维护中，请稍后重试' }); return }
  next()
}
