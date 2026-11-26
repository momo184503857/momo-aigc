import { Response, NextFunction } from 'express'
import { db } from '../db/index.js'
import { AuthRequest } from './auth.js'

function deny(res: Response, error: string): void {
  res.status(403).json({ success: false, error })
}

function flagEnabled(userId: number, column: 'image_enabled' | 'video_enabled'): boolean {
  const row = db.prepare(`SELECT ${column} AS enabled FROM users WHERE id = ?`).get(userId) as { enabled: number } | undefined
  return !!row?.enabled
}

export function canUseSunburst(userId: number): boolean {
  return !!db.prepare(`
    SELECT 1 FROM users WHERE id = ? AND status = 'active' AND image_enabled = 1 AND sunburst_enabled = 1
  `).get(userId)
}

export function requireImagePermission(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user || !flagEnabled(req.user.userId, 'image_enabled')) {
    deny(res, '无图片权限')
    return
  }
  next()
}

export function requireVideoPermission(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user || !flagEnabled(req.user.userId, 'video_enabled')) {
    deny(res, '无视频权限')
    return
  }
  next()
}
