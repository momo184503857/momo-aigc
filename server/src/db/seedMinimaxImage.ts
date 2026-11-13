import { db } from './index.js'
import {
  MINIMAX_IMAGE_BASE_URL,
  MINIMAX_IMAGE_CHANNEL_CREDITS,
  MINIMAX_IMAGE_DISPLAY_NAME,
  MINIMAX_IMAGE_LOGICAL_CODE,
  MINIMAX_IMAGE_SALE_YUAN,
} from '../providers/minimaxImageProtocol.js'

const PROVIDER_CODE = 'minimax'
const CHANNEL_MODEL_ID = 'minimax-h3'
const RESOLUTIONS = ['1K', '2K', '4K']
/** 上架前的用户名，以及不能出现在界面上的上游型号。 */
const PREVIOUS_DISPLAY_NAMES = ['神秘模型 3', 'MiniMax-H3', 'minimax-H3', 'MiniMax-H3-Image', 'minimax-h3']
/** 上架前的用户售价。只替换这一档，管理员后来改过的售价保留。 */
const PREVIOUS_SALE_YUAN = 0.01

function isPreviousSale(raw: string | null): boolean {
  if (!raw) return false
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const keys = Object.keys(parsed)
    return keys.length === RESOLUTIONS.length
      && RESOLUTIONS.every((resolution) => parsed[resolution] === PREVIOUS_SALE_YUAN)
  } catch {
    return false
  }
}

/**
 * 预置官方图片渠道。不写 Key，也不覆盖管理员后来改过的地址或渠道成本。
 * 已有行若仍叫旧显示名，或售价仍是 ¥0.01，启动时改成 minimax H3 / 各分辨率 ¥0.25。
 * Key 在管理后台「模型配置 → 服务商」里填写。
 */
export function seedMinimaxImageChannel(): void {
  db.prepare(`
    INSERT OR IGNORE INTO api_providers (code, name, base_url, adapter, remark, status, created_at, updated_at)
    VALUES (?, 'MiniMax', ?, 'minimax_image', ?, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(PROVIDER_CODE, MINIMAX_IMAGE_BASE_URL, '官方图片。请在本渠道填写 Key，用户无需单独填写。')

  const provider = db.prepare(`SELECT id FROM api_providers WHERE code = ?`).get(PROVIDER_CODE) as { id: number } | undefined
  const logical = db.prepare(`
    SELECT id FROM ai_logical_models WHERE code = ? AND deleted_at IS NULL
  `).get(MINIMAX_IMAGE_LOGICAL_CODE) as { id: number } | undefined
  if (!provider) {
    console.warn('[DB] minimax image channel skipped: provider missing')
    return
  }
  if (!logical) {
    console.warn('[DB] minimax image channel skipped: logical model missing')
  } else {
    db.prepare(`
      UPDATE ai_logical_models SET name = ? WHERE id = ? AND name IN (${PREVIOUS_DISPLAY_NAMES.map(() => '?').join(', ')})
    `).run(MINIMAX_IMAGE_DISPLAY_NAME, logical.id, ...PREVIOUS_DISPLAY_NAMES)

    const currentSale = db.prepare(`SELECT sale_pricing FROM ai_logical_models WHERE id = ?`).get(logical.id) as { sale_pricing: string | null }
    if (isPreviousSale(currentSale.sale_pricing)) {
      const nextSale = JSON.stringify(Object.fromEntries(RESOLUTIONS.map((resolution) => [resolution, MINIMAX_IMAGE_SALE_YUAN])))
      db.prepare(`
        UPDATE ai_logical_models SET sale_pricing = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(nextSale, logical.id)
    }

    db.prepare(`
      INSERT OR IGNORE INTO ai_models (
        provider_id, model_id, display_name, supports_vision, supports_image_gen, supports_chat, supports_video,
        logical_model_id, route_priority, route_enabled, status, remark, created_at, updated_at
      ) VALUES (?, ?, ?, 0, 1, 0, 0, ?, 1, 1, 'active', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(provider.id, CHANNEL_MODEL_ID, MINIMAX_IMAGE_DISPLAY_NAME, logical.id)

    db.prepare(`
      UPDATE ai_models
      SET supports_image_gen = 1,
          logical_model_id = COALESCE(logical_model_id, ?),
          display_name = CASE WHEN display_name IN (${PREVIOUS_DISPLAY_NAMES.map(() => '?').join(', ')}) OR display_name = ''
            THEN ? ELSE display_name END
      WHERE provider_id = ? AND model_id = ?
    `).run(logical.id, ...PREVIOUS_DISPLAY_NAMES, MINIMAX_IMAGE_DISPLAY_NAME, provider.id, CHANNEL_MODEL_ID)

    const insertPrice = db.prepare(`
      INSERT INTO channel_model_prices (provider_id, logical_model_id, resolution, credits)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(provider_id, logical_model_id, resolution) DO NOTHING
    `)
    for (const resolution of RESOLUTIONS) {
      insertPrice.run(provider.id, logical.id, resolution, MINIMAX_IMAGE_CHANNEL_CREDITS)
    }
  }
  seedMinimaxVideoModels(provider.id)
}

/**
 * 四个官方视频模型挂在已有 MiniMax 服务商上，沿用生图那把 Key。
 * 不新建服务商，也不写 Key。渠道价格留空，即未定价。
 */
function seedMinimaxVideoModels(providerId: number): void {
  const models = [
    { modelId: 'MiniMax-H3', name: 'MiniMax H3', logicalCode: 'minimax-h3-video' },
    { modelId: 'MiniMax-H3-Highspeed', name: 'MiniMax H3 Highspeed', logicalCode: 'minimax-h3-highspeed' },
    { modelId: 'MiniMax-H3-Lite', name: 'MiniMax H3 Lite', logicalCode: 'minimax-h3-lite' },
    { modelId: 'MiniMax-H3-Max', name: 'MiniMax H3 Max', logicalCode: 'minimax-h3-max' },
  ]
  const insert = db.prepare(`
    INSERT OR IGNORE INTO ai_models (
      provider_id, model_id, display_name, supports_vision, supports_image_gen, supports_chat, supports_video,
      logical_model_id, route_priority, route_enabled, status, remark, created_at, updated_at
    ) VALUES (?, ?, ?, 0, 0, 0, 1, ?, 1, 1, 'active', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `)
  for (const model of models) {
    const logical = db.prepare(`
      SELECT id FROM ai_logical_models WHERE code = ? AND deleted_at IS NULL
    `).get(model.logicalCode) as { id: number } | undefined
    if (!logical) {
      console.warn(`[DB] minimax video channel skipped model ${model.modelId}: logical model missing`)
      continue
    }
    insert.run(providerId, model.modelId, model.name, logical.id)
    db.prepare(`
      UPDATE ai_models
      SET supports_video = 1,
          supports_image_gen = 0,
          logical_model_id = COALESCE(logical_model_id, ?)
      WHERE provider_id = ? AND model_id = ?
    `).run(logical.id, providerId, model.modelId)
  }
}
