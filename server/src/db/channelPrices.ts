import type Database from 'better-sqlite3'
import { db } from './index.js'

/** 与前端展示一致：1000 ToAPIs 积分 = 35 元。库内只存积分。 */
export const RMB_PER_THOUSAND_CREDITS = 35

/** 积分换算成人民币金额（元）。与前端 rmbCentsFromCredits 同一取整，避免 3 积分显示 ¥0.11 却扣 0.10。 */
export function yuanFromCredits(credits: number): number {
  const milliCredits = Math.round(credits * 1000)
  const cents = Math.round(milliCredits * RMB_PER_THOUSAND_CREDITS / 10000)
  return cents / 100
}

/**
 * 平台 ToAPIs 六个生图逻辑模型的积分（每张）。产品确认的价目，按逻辑模型 code 存储。
 * 不要把 gpt_web 或其他渠道写进来。
 */
export const VERIFIED_TOAPIS_CREDIT_PRICES: Record<string, Record<string, number>> = {
  'gpt-image-2': { '1K': 3, '2K': 4, '4K': 5 },
  'gpt-image-2.5': { '1K': 4.5, '2K': 6, '4K': 7.5 },
  'gemini-3-pro-image-preview': { '1K': 8, '2K': 10, '4K': 12 },
  'gemini-3.1-flash-image-preview': { '1K': 5, '2K': 6, '4K': 8 },
  'gemini-nano-banana-2.1': { '1K': 3, '2K': 4, '4K': 6 },
  'gemini-nano-banana-2.1-vip': { '1K': 4, '2K': 6, '4K': 10 },
}

export function initChannelPrices(database: Database.Database = db): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS channel_model_prices (
      provider_id INTEGER NOT NULL,
      logical_model_id INTEGER NOT NULL,
      resolution TEXT NOT NULL,
      credits REAL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (provider_id, logical_model_id, resolution)
    );
  `)
}

/**
 * 一次性把平台 ToAPIs 的六个逻辑模型覆盖成确认积分。
 * v1 只写过 banana 2 且不覆盖，所以换标记。前置条件不齐（渠道或任一模型缺失、分辨率对不上）时不写、不打标记。
 * 不改 gpt_web，不改其他渠道。标记完成后管理员的修改不会被再次覆盖。
 */
export function seedVerifiedToapisCreditPrices(database: Database.Database = db): void {
  const marker = 'seed_toapis_credit_prices_v2'
  const flag = database.prepare(`SELECT value FROM system_config WHERE key = ?`).get(marker) as { value: string } | undefined
  if (flag?.value === 'done') return
  const provider = database.prepare(`
    SELECT id FROM api_providers WHERE code = 'toapis' AND owner_user_id IS NULL
  `).get() as { id: number } | undefined
  if (!provider) return
  const findLogical = database.prepare(`
    SELECT id, default_params FROM ai_logical_models WHERE code = ? AND deleted_at IS NULL
  `)
  const rows: Array<{ logicalId: number; resolution: string; credits: number }> = []
  const expected = Object.values(VERIFIED_TOAPIS_CREDIT_PRICES).reduce((total, prices) => total + Object.keys(prices).length, 0)
  for (const [code, prices] of Object.entries(VERIFIED_TOAPIS_CREDIT_PRICES)) {
    const logical = findLogical.get(code) as { id: number; default_params: string | null } | undefined
    if (!logical) return
    let resolutions: string[] = []
    try {
      const params = JSON.parse(logical.default_params || '{}') as { resolutions?: unknown }
      resolutions = Array.isArray(params.resolutions) ? params.resolutions.map(String) : []
    } catch {
      resolutions = []
    }
    for (const [resolution, credits] of Object.entries(prices)) {
      if (resolutions.length && !resolutions.includes(resolution)) continue
      rows.push({ logicalId: logical.id, resolution, credits })
    }
  }
  if (rows.length !== expected) return
  database.transaction(() => {
    const upsert = database.prepare(`
      INSERT INTO channel_model_prices (provider_id, logical_model_id, resolution, credits, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(provider_id, logical_model_id, resolution) DO UPDATE SET
        credits = excluded.credits,
        updated_at = CURRENT_TIMESTAMP
    `)
    for (const row of rows) upsert.run(provider.id, row.logicalId, row.resolution, row.credits)
    database.prepare(`
      INSERT INTO system_config (key, value) VALUES (?, 'done')
      ON CONFLICT(key) DO UPDATE SET value = 'done'
    `).run(marker)
  })()
  console.log(`[DB] Overwrote verified ToAPIs credit prices (${rows.length} cells)`)
}
