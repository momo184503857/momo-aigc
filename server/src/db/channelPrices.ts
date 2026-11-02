import type Database from 'better-sqlite3'
import { db } from './index.js'

/** 与前端展示一致：1000 ToAPIs 积分 = 35 元。库内只存积分。 */
export const RMB_PER_THOUSAND_CREDITS = 35

/**
 * 已核对的 ToAPIs 公开积分。没有公开积分表的模型不要写进这里。
 * Nano Banana 2（站内逻辑模型 gemini-3.1-flash-image-preview / banana 2）：
 * https://toapis.com/lp/nano-banana-2 — 1K 6、2K 8、4K 12 credits。
 */
export const VERIFIED_TOAPIS_CREDIT_PRICES: Record<string, Record<string, number>> = {
  'gemini-3.1-flash-image-preview': { '1K': 6, '2K': 8, '4K': 12 },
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

/** 只给平台 ToAPIs × 已核对模型补空档。已有单元格不覆盖。前置条件不齐时不打完成标记。 */
export function seedVerifiedToapisCreditPrices(database: Database.Database = db): void {
  const marker = 'seed_toapis_credit_prices_v1'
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
  database.transaction(() => {
    const insert = database.prepare(`
      INSERT INTO channel_model_prices (provider_id, logical_model_id, resolution, credits, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(provider_id, logical_model_id, resolution) DO NOTHING
    `)
    for (const row of rows) insert.run(provider.id, row.logicalId, row.resolution, row.credits)
    database.prepare(`
      INSERT INTO system_config (key, value) VALUES (?, 'done')
      ON CONFLICT(key) DO UPDATE SET value = 'done'
    `).run(marker)
  })()
  console.log(`[DB] Seeded verified ToAPIs credit prices (${rows.length} cells)`)
}
