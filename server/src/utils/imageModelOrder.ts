import { db } from '../db/index.js'

const CONFIG_KEY = 'image_model_display_order'

export function sortImageModels<T extends { code: string; kind?: string }>(rows: T[]): T[] {
  const setting = db.prepare('SELECT value FROM system_config WHERE key = ?').get(CONFIG_KEY) as { value: string } | undefined
  let codes: unknown
  try { codes = JSON.parse(setting?.value || '[]') } catch { codes = [] }
  const order = new Map<string, number>()
  if (Array.isArray(codes)) codes.forEach((code, index) => { if (typeof code === 'string' && !order.has(code)) order.set(code, index) })
  const group = (row: { kind?: string }) => row.kind === 'text' ? 2 : row.kind === 'video' ? 1 : 0
  return [...rows].sort((a, b) => {
    const delta = group(a) - group(b)
    if (delta !== 0) return delta
    if (group(a) !== 0) return 0
    return (order.get(a.code) ?? Infinity) - (order.get(b.code) ?? Infinity)
  })
}

/** Validate the complete list in a transaction, so a stale admin cannot drop new models. */
export function saveImageModelOrder(codes: unknown): string | null {
  if (!Array.isArray(codes) || codes.some(code => typeof code !== 'string') || new Set(codes).size !== codes.length) return '模型排序格式错误或包含重复模型'
  return db.transaction(() => {
    const models = db.prepare("SELECT code FROM ai_logical_models WHERE kind = 'image' AND deleted_at IS NULL").all() as { code: string }[]
    const valid = new Set(models.map(model => model.code))
    if (codes.length !== models.length || codes.some(code => !valid.has(code))) return '模型列表已变化，请刷新后重新排序'
    db.prepare(`INSERT INTO system_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(CONFIG_KEY, JSON.stringify(codes))
    return null
  })()
}
