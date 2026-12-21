import { db } from './index.js'
import { SUNBURST_MODEL } from '../providers/sunburstOptions.js'
import {
  HAPPYWAN_MODEL, HAPPYWAN_VIDEO_PARAMS, MAGI_MODEL, MAGI_VIDEO_PARAMS, SEEDANCE_25_MODEL, SEEDANCE_25_VIDEO_PARAMS,
} from '../providers/videoProtocol.js'

/**
 * 逻辑模型清单（平台代码内置，唯一事实源）。
 *
 * code、类型、能力和状态以本清单为准。Sunburst 的使用权限按用户保存。
 * 启动时 syncCanonicalLogicalModels() 幂等同步进 ai_logical_models：
 *   - 清单内的行：按 code upsert，保留显示名和售价；已删除的行不恢复；
 *   - 清单外且无渠道模型关联的行：清除（历史验收/试错残留）；
 *   - 清单外但仍被渠道模型引用的行：保留（避免破坏关联），但不再可管理。
 * 新增/调整逻辑模型 = 修改本清单后重启服务。
 */

const ASPECTS_10 = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '4:5', '5:4', '2:3', '3:2', '21:9']
const ASPECTS_GPT_IMAGE_25 = ['auto', '1:1', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5', '16:9', '9:16', '2:1', '1:2', '21:9', '9:21']
const ASPECTS_14 = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '4:5', '5:4', '2:3', '3:2', '1:4', '4:1', '1:8', '8:1', '21:9']
const IMAGE_26_DEFAULT_PARAMS = {
  resolutions: ['1K', '2K', '4K'],
  aspectRatios: ASPECTS_10,
  maxReferenceImages: 10,
  maxPromptChars: 32000,
}
const IMAGE_26_SALE_PRICING = { '1K': 0.13, '2K': 0.17, '4K': 0.21 }

export interface LogicalModelSeed {
  code: string
  name: string
  kind: 'image' | 'text' | 'video'
  default_params: Record<string, unknown>
  /** 初始售卖价，单位为积分（1 积分 = ¥1）；后续由管理员维护。 */
  sale_pricing?: Record<string, number>
  /** 缺省 active；disabled 的模型不会出现在用户端目录。 */
  status?: 'active' | 'disabled'
}

export const CANONICAL_LOGICAL_MODELS: LogicalModelSeed[] = [
  {
    code: 'gpt-image-2',
    name: 'image2',
    kind: 'image',
    default_params: {
      resolutions: ['1K', '2K', '4K'],
      aspectRatiosByResolution: {
        '1K': ['auto', '1:1', '4:3', '3:4'],
        '2K': ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '4:5', '5:4', '2:3', '3:2', '21:9'],
        '4K': ['auto', '16:9', '9:16', '21:9', '4:3', '3:4', '2:3', '3:2'],
      },
      aspectRatios: ASPECTS_10,
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
  },
  {
    code: 'gpt-image-2.5',
    name: 'image2.5',
    kind: 'image',
    default_params: {
      resolutions: ['1K', '2K', '4K'],
      aspectRatios: ASPECTS_GPT_IMAGE_25,
      // ToAPIs 文档未声明参考图数量与提示词长度上限，沿用平台通用保护上限。
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
  },
  {
    code: 'gpt-image-2.6',
    name: 'image2.6',
    kind: 'image',
    sale_pricing: IMAGE_26_SALE_PRICING,
    default_params: IMAGE_26_DEFAULT_PARAMS,
  },
  {
    code: SUNBURST_MODEL,
    name: SUNBURST_MODEL,
    kind: 'image',
    sale_pricing: IMAGE_26_SALE_PRICING,
    default_params: IMAGE_26_DEFAULT_PARAMS,
  },
  {
    code: 'gpt_web',
    name: 'gpt_web',
    kind: 'image',
    default_params: {
      resolutions: ['1K'],
      aspectRatios: ASPECTS_GPT_IMAGE_25,
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
  },
  {
    code: 'gemini-nano-banana-3',
    name: 'banana3',
    kind: 'image',
    default_params: {
      resolutions: ['1K', '2K', '4K', '8K'],
      aspectRatios: ASPECTS_14,
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
    sale_pricing: { '1K': 0.14, '2K': 0.18, '4K': 0.28, '8K': 0.42 },
  },
  {
    code: 'gemini-3-pro-image-preview',
    name: 'banana pro',
    kind: 'image',
    default_params: {
      resolutions: ['1K', '2K', '4K'],
      aspectRatios: ASPECTS_10,
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
  },
  {
    code: 'gemini-3.1-flash-image-preview',
    name: 'banana 2',
    kind: 'image',
    default_params: {
      resolutions: ['1K', '2K', '4K'],
      aspectRatios: ASPECTS_14,
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
  },
  {
    code: 'gemini-nano-banana-2.1',
    name: 'banana 2.1',
    kind: 'image',
    default_params: {
      resolutions: ['1K', '2K', '4K'],
      aspectRatios: ASPECTS_14,
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
    sale_pricing: { '1K': 0.15, '2K': 0.2, '4K': 0.25 },
  },
  {
    code: 'gemini-nano-banana-2.1-vip',
    name: 'banana 2.1 vip',
    kind: 'image',
    default_params: {
      resolutions: ['1K', '2K', '4K'],
      aspectRatios: ASPECTS_14,
      maxReferenceImages: 14,
      maxPromptChars: 32000,
    },
    sale_pricing: { '1K': 0.2, '2K': 0.3, '4K': 0.4 },
  },
  {
    code: 'gemini-2.5-flash-image-preview',
    name: 'banana',
    kind: 'image',
    status: 'disabled',
    default_params: {
      resolutions: ['1K'],
      aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
      maxReferenceImages: 14,
      maxPromptChars: 1000,
    },
  },
  {
    // 用户看到的名字是 minimax H3。上游模型名只出现在服务端请求里。
    // 同步不改已有行的显示名；旧名「神秘模型 3」和旧售价 ¥0.01 由启动时的 MiniMax 种子改写。
    code: 'minimax-h3',
    name: 'minimax H3',
    kind: 'image',
    sale_pricing: { '1K': 0.25, '2K': 0.25, '4K': 0.25 },
    default_params: {
      resolutions: ['1K', '2K', '4K'],
      aspectRatios: ASPECTS_10,
      maxReferenceImages: 16,
      maxPromptChars: 32000,
    },
  },
  // 视频售价不在代码里写死。管理员在「渠道价格」按分辨率填积分（1000 积分 = ¥35）。
  // 单元格留空表示未定价：可以生成，不扣平台积分。正式价目确定后只改后台。
  {
    code: 'wan3.0-video',
    name: '万相 3.0',
    kind: 'video',
    default_params: {
      resolutions: ['480P', '720P', '1080P'],
      aspectRatios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      durationMin: 2,
      durationMax: 30,
      smartDuration: true,
      audio: true,
      maxPromptChars: 20000,
    },
  },
  {
    code: 'wan3.0-video-prime',
    name: '万相 3.0 高速',
    kind: 'video',
    default_params: {
      resolutions: ['480P', '720P', '1080P'],
      aspectRatios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      durationMin: 2,
      durationMax: 30,
      smartDuration: true,
      audio: true,
      maxPromptChars: 20000,
    },
  },
  {
    code: HAPPYWAN_MODEL,
    name: 'HappyWan',
    kind: 'video',
    default_params: HAPPYWAN_VIDEO_PARAMS,
  },
  {
    code: 'kling-4.0',
    name: '可灵 4.0',
    kind: 'video',
    default_params: {
      resolutions: ['720P', '1080P'],
      aspectRatios: ['adaptive', '21:9', '16:9', '9:16', '1:1'],
      durationMin: 3,
      durationMax: 30,
      smartDuration: false,
      audio: false,
      maxPromptChars: 11000,
    },
  },
  {
    code: 'kling-4.0-flash',
    name: '可灵 4.0 Flash',
    kind: 'video',
    default_params: {
      resolutions: ['720P'],
      aspectRatios: ['adaptive', '21:9', '16:9', '9:16', '1:1'],
      durationMin: 3,
      durationMax: 20,
      smartDuration: false,
      audio: false,
      maxPromptChars: 11000,
    },
  },
  {
    // 售价不写。渠道价格留空即未定价，生成不扣积分。
    code: 'seedance-2.0',
    name: 'Seedance 2.0',
    kind: 'video',
    default_params: {
      resolutions: ['480p', '720p', '1080p', '4k'],
      aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'],
      durationMin: 4,
      durationMax: 15,
      smartDuration: true,
      audio: true,
      maxPromptChars: 20000,
    },
  },
  // 视频售价不写。与生图逻辑模型 minimax-h3 分开。上游型号只放在渠道 model_id。
  {
    code: 'minimax-h3-video',
    name: 'MiniMax H3',
    kind: 'video',
    default_params: {
      resolutions: ['768P', '2K'],
      aspectRatios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      durationMin: 4,
      durationMax: 15,
      smartDuration: false,
      audio: false,
      maxPromptChars: 7000,
    },
  },
  {
    code: 'minimax-h3-highspeed',
    name: 'MiniMax H3 Highspeed',
    kind: 'video',
    default_params: {
      resolutions: ['480P', '768P'],
      aspectRatios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      durationMin: 4,
      durationMax: 15,
      smartDuration: false,
      audio: false,
      maxPromptChars: 7000,
    },
  },
  {
    code: 'minimax-h3-lite',
    name: 'MiniMax H3 Lite',
    kind: 'video',
    default_params: {
      resolutions: ['480P', '768P'],
      aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      durationMin: 4,
      durationMax: 15,
      smartDuration: false,
      audio: false,
      maxPromptChars: 7000,
    },
  },
  {
    code: 'minimax-h3-max',
    name: 'MiniMax H3 Max',
    kind: 'video',
    default_params: {
      resolutions: ['480P', '768P'],
      aspectRatios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      durationMin: 5,
      durationMax: 15,
      smartDuration: false,
      audio: false,
      maxPromptChars: 7000,
      promptExpansionModes: ['disabled', 'balanced', 'quality'],
      promptExpansionDefault: 'balanced',
    },
  },
  { code: MAGI_MODEL, name: 'MAGI-2', kind: 'video', default_params: MAGI_VIDEO_PARAMS },
  { code: SEEDANCE_25_MODEL, name: 'Seedance 2.5', kind: 'video', default_params: SEEDANCE_25_VIDEO_PARAMS },
  { code: 'gpt-5.5', name: 'GPT-5.5', kind: 'text', default_params: {} },
  { code: 'gemini-3-flash', name: 'Gemini 3 Flash', kind: 'text', default_params: {} },
  { code: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', kind: 'text', default_params: {} },
]

/** 启动同步：代码清单 → ai_logical_models（幂等） */
export function syncCanonicalLogicalModels(): void {
  const codes = CANONICAL_LOGICAL_MODELS.map((m) => m.code)
  const upsert = db.prepare(`
    INSERT INTO ai_logical_models (code, name, kind, default_params, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT(code) DO UPDATE SET
      kind = excluded.kind,
      default_params = excluded.default_params,
      status = excluded.status,
      updated_at = CURRENT_TIMESTAMP
    WHERE ai_logical_models.deleted_at IS NULL
  `)
  const prune = db.prepare(`
    DELETE FROM ai_logical_models
    WHERE code NOT IN (${codes.map(() => '?').join(', ')})
      AND deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM ai_models m WHERE m.logical_model_id = ai_logical_models.id)
      AND NOT EXISTS (SELECT 1 FROM generation_tasks t WHERE t.logical_model_id = ai_logical_models.id)
  `)
  db.transaction(() => {
    for (const m of CANONICAL_LOGICAL_MODELS) {
      upsert.run(m.code, m.name, m.kind, JSON.stringify(m.default_params), m.status ?? 'active')
    }
    prune.run(...codes)
  })()
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM ai_logical_models`).get() as any).c
  console.log(`[DB] Canonical logical models synced: ${CANONICAL_LOGICAL_MODELS.length} defined, ${total} rows in table`)
}

/** 金额迁移完成后初始化售价，避免冷启动时被旧积分汇率换算；不覆盖管理员配置。 */
export function seedCanonicalLogicalModelPricing(): void {
  const update = db.prepare(`
    UPDATE ai_logical_models
    SET sale_pricing = ?, updated_at = CURRENT_TIMESTAMP
    WHERE code = ? AND sale_pricing IS NULL AND deleted_at IS NULL
  `)
  db.transaction(() => {
    for (const m of CANONICAL_LOGICAL_MODELS) {
      if (m.sale_pricing) update.run(JSON.stringify(m.sale_pricing), m.code)
    }
  })()
}
