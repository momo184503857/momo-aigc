import { db } from '../db/index.js'

const USER_FACING_ADAPTER = 'toapis'

export interface ResolvedClientChannel {
  channelRef: string
  keyRef: string
  baseUrl: string
  adapter: string
  upstreamModel: string
  logicalCode: string | null
  channelModelId: number | null
}

export function resolveClientChannel(_userId: number, channelRef: string, logicalModelId: number): ResolvedClientChannel {
  const platform = /^platform-model:(\d+)$/.exec(channelRef)
  if (platform) {
    const row = db.prepare(`
      SELECT m.id, m.model_id, m.logical_model_id, m.status AS model_status,
             p.id AS provider_id, p.base_url, p.adapter, p.status AS provider_status,
             l.code AS logical_code
      FROM ai_models m
      JOIN api_providers p ON p.id = m.provider_id
      LEFT JOIN ai_logical_models l ON l.id = m.logical_model_id
      WHERE m.id = ?
    `).get(Number(platform[1])) as any
    if (!row || row.model_status !== 'active' || row.provider_status !== 'active') {
      throw Object.assign(new Error('渠道模型不可用'), { status: 400 })
    }
    if (logicalModelId > 0 && row.logical_model_id !== logicalModelId) {
      throw Object.assign(new Error('渠道与所选模型不一致'), { status: 400 })
    }
    if (row.adapter !== USER_FACING_ADAPTER) {
      throw Object.assign(new Error('当前只开放 ToAPIs 渠道'), { status: 400 })
    }
    return {
      channelRef,
      keyRef: `platform:${row.provider_id}`,
      baseUrl: String(row.base_url || '').replace(/\/+$/, ''),
      adapter: row.adapter,
      upstreamModel: row.model_id,
      logicalCode: row.logical_code ?? null,
      channelModelId: row.id,
    }
  }

  if (/^mine-model:\d+$/.test(channelRef)) {
    throw Object.assign(new Error('自建渠道暂未对用户开放，请使用平台 ToAPIs'), { status: 400 })
  }

  throw Object.assign(new Error('无法识别的渠道'), { status: 400 })
}

