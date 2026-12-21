import { db } from './index.js'
import {
  HAPPYWAN_MODEL, MAGI_MODEL, SEEDANCE_25_MODEL, resolveBailianBase, resolveKlingBase, resolveSeedanceBase,
} from '../providers/videoProtocol.js'

/**
 * 预置视频渠道，并把 MAGI-2 加到平台 ToAPIs 渠道。不覆盖管理员后来改过的地址。
 * 不写入 Key：视频 Key 只在管理后台「模型配置 → 服务商」里填写。
 * 视频积分价目不在这里填数字：到「渠道价格」里按分辨率补，留空即未定价。
 */
export function seedVideoChannels(): void {
  ensureProvider({
    code: 'bailian',
    name: '阿里云百炼',
    baseUrl: resolveBailianBase(''),
    adapter: 'bailian_video',
    remark: '万相 3.0 / HappyWan 视频。Base URL 可填北京业务空间根地址或默认地址，并在本渠道填写 Key。',
    models: [
      { modelId: 'wan3.0-video', name: '万相 3.0', logicalCode: 'wan3.0-video' },
      { modelId: 'wan3.0-video-prime', name: '万相 3.0 高速', logicalCode: 'wan3.0-video-prime' },
      { modelId: HAPPYWAN_MODEL, name: 'HappyWan', logicalCode: HAPPYWAN_MODEL },
    ],
  })
  ensureProvider({
    code: 'kling',
    name: '可灵',
    baseUrl: resolveKlingBase(''),
    adapter: 'kling_video',
    remark: '可灵官方 API。可灵 4.0 与 4.0 Flash 共用本渠道 Key。中国区默认北京节点。',
    models: [
      { modelId: 'kling-4.0', name: '可灵 4.0', logicalCode: 'kling-4.0' },
      { modelId: 'kling-4.0-flash', name: '可灵 4.0 Flash', logicalCode: 'kling-4.0-flash' },
    ],
  })
  ensureProvider({
    code: 'seedance',
    name: 'Seedance',
    baseUrl: resolveSeedanceBase(''),
    adapter: 'seedance_video',
    remark: 'Seedance 2.0 第三方网关，不是火山方舟。Base URL 只填站点根地址。请在本渠道填写 Key。',
    models: [
      { modelId: 'doubao-seedance-2.0', name: 'Seedance 2.0', logicalCode: 'seedance-2.0' },
    ],
  })
  const toapis = db.prepare(`SELECT id FROM api_providers WHERE code = 'toapis' AND adapter = 'toapis' AND owner_user_id IS NULL`).get() as { id: number } | undefined
  if (toapis) ensureModels(toapis.id, 'toapis', [
    { modelId: MAGI_MODEL, name: 'MAGI-2', logicalCode: MAGI_MODEL },
    { modelId: SEEDANCE_25_MODEL, name: 'Seedance 2.5', logicalCode: SEEDANCE_25_MODEL },
  ])
}

type VideoModelSeed = { modelId: string; name: string; logicalCode: string }

function ensureProvider(input: {
  code: string
  name: string
  baseUrl: string
  adapter: string
  remark: string
  models: VideoModelSeed[]
}): void {
  db.prepare(`
    INSERT OR IGNORE INTO api_providers (code, name, base_url, adapter, remark, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(input.code, input.name, input.baseUrl, input.adapter, input.remark)
  const provider = db.prepare(`SELECT id FROM api_providers WHERE code = ?`).get(input.code) as { id: number } | undefined
  if (!provider) return
  ensureModels(provider.id, input.code, input.models)
}

function ensureModels(providerId: number, providerCode: string, models: VideoModelSeed[]): void {
  const insertModel = db.prepare(`
    INSERT OR IGNORE INTO ai_models (
      provider_id, model_id, display_name, supports_vision, supports_image_gen, supports_chat, supports_video,
      logical_model_id, route_priority, route_enabled, status, remark, created_at, updated_at
    ) VALUES (?, ?, ?, 0, 0, 0, 1, (SELECT id FROM ai_logical_models WHERE code = ? AND deleted_at IS NULL), ?, 1, 'active', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `)
  models.forEach((model, index) => {
    const logical = db.prepare(`SELECT id FROM ai_logical_models WHERE code = ? AND deleted_at IS NULL`).get(model.logicalCode) as { id: number } | undefined
    if (!logical) {
      console.warn(`[DB] video channel ${providerCode} skipped model ${model.modelId}: logical model missing`)
      return
    }
    insertModel.run(providerId, model.modelId, model.name, model.logicalCode, index + 1)
    db.prepare(`
      UPDATE ai_models
      SET supports_video = 1, logical_model_id = COALESCE(logical_model_id, ?)
      WHERE provider_id = ? AND model_id = ?
    `).run(logical.id, providerId, model.modelId)
  })
}
