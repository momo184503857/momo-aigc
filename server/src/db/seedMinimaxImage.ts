import { db } from './index.js'
import {
  MINIMAX_IMAGE_BASE_URL,
  MINIMAX_IMAGE_CHANNEL_CREDITS,
  MINIMAX_IMAGE_DISPLAY_NAME,
  MINIMAX_IMAGE_LOGICAL_CODE,
} from '../providers/minimaxImageProtocol.js'

const PROVIDER_CODE = 'minimax'
const CHANNEL_MODEL_ID = 'minimax-h3'
const RESOLUTIONS = ['1K', '2K', '4K']
const HIDDEN_NAMES = ['MiniMax-H3', 'minimax-H3', 'MiniMax-H3-Image', 'minimax-h3']

/**
 * 预置官方图片渠道。不写 Key，也不覆盖管理员后来改过的地址或价格。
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
  if (!provider || !logical) {
    console.warn('[DB] minimax image channel skipped: provider or logical model missing')
    return
  }

  db.prepare(`
    UPDATE ai_logical_models SET name = ? WHERE id = ? AND name IN (${HIDDEN_NAMES.map(() => '?').join(', ')})
  `).run(MINIMAX_IMAGE_DISPLAY_NAME, logical.id, ...HIDDEN_NAMES)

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
        display_name = CASE WHEN display_name IN (${HIDDEN_NAMES.map(() => '?').join(', ')}) OR display_name = ''
          THEN ? ELSE display_name END
    WHERE provider_id = ? AND model_id = ?
  `).run(logical.id, ...HIDDEN_NAMES, MINIMAX_IMAGE_DISPLAY_NAME, provider.id, CHANNEL_MODEL_ID)

  const insertPrice = db.prepare(`
    INSERT INTO channel_model_prices (provider_id, logical_model_id, resolution, credits)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(provider_id, logical_model_id, resolution) DO NOTHING
  `)
  for (const resolution of RESOLUTIONS) {
    insertPrice.run(provider.id, logical.id, resolution, MINIMAX_IMAGE_CHANNEL_CREDITS)
  }
}
