import { db } from '../db/index.js'

const DIRECT_ADAPTERS = new Set(['toapis', 'openai_image'])

export interface ResolvedClientChannel {
  channelRef: string
  keyRef: string
  baseUrl: string
  adapter: string
  upstreamModel: string
  logicalCode: string | null
  channelModelId: number | null
}

export function resolveClientChannel(userId: number, channelRef: string, logicalModelId: number): ResolvedClientChannel {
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
    assertDirect(row.adapter)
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

  const mine = /^mine-model:(\d+)$/.exec(channelRef)
  if (mine) {
    const row = db.prepare(`
      SELECT m.id, m.model_id, m.logical_model_id, m.display_name,
             c.id AS channel_id, c.user_id, c.base_url, c.adapter, c.status,
             l.code AS logical_code
      FROM user_channel_models m
      JOIN user_channels c ON c.id = m.channel_id
      LEFT JOIN ai_logical_models l ON l.id = m.logical_model_id
      WHERE m.id = ?
    `).get(Number(mine[1])) as any
    if (!row || row.user_id !== userId || row.status !== 'active') {
      throw Object.assign(new Error('自建渠道不存在或已停用'), { status: 400 })
    }
    if (logicalModelId > 0 && row.logical_model_id && row.logical_model_id !== logicalModelId) {
      throw Object.assign(new Error('自建渠道与所选模型不一致'), { status: 400 })
    }
    assertDirect(row.adapter)
    return {
      channelRef,
      keyRef: `mine:${row.channel_id}`,
      baseUrl: String(row.base_url || '').replace(/\/+$/, ''),
      adapter: row.adapter,
      upstreamModel: row.model_id,
      logicalCode: row.logical_code ?? null,
      channelModelId: null,
    }
  }

  throw Object.assign(new Error('无法识别的渠道'), { status: 400 })
}

function assertDirect(adapter: string) {
  if (!DIRECT_ADAPTERS.has(adapter)) {
    throw Object.assign(new Error('该协议暂不支持浏览器直连，请改用 ToAPIs 或 OpenAI 兼容生图渠道'), { status: 400 })
  }
}
