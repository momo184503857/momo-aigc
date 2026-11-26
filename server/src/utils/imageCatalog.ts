import { db } from '../db/index.js'
import { canUseSunburst } from '../middleware/generationAccess.js'
import { SUNBURST_MODEL } from '../providers/sunburstOptions.js'
import { getChannelModelCapabilities, parseParams } from './channelModel.js'
import { sortImageModels } from './imageModelOrder.js'

export interface CatalogImageRoute {
  keyRef: string
  channelRef: string
  providerName: string
  baseUrl: string
  adapter: string
  upstreamModelId: string
  logicalCode: string | null
}

const FALLBACK_RATIOS = ['1:1', '3:4', '4:3', '16:9', '9:16']

function platformToapisPriceIndex(): Map<string, Record<string, number>> {
  const rows = db.prepare(`
    SELECT c.provider_id AS providerId, c.logical_model_id AS logicalModelId,
           c.resolution AS resolution, c.credits AS credits
    FROM channel_model_prices c
    JOIN api_providers p ON p.id = c.provider_id
    WHERE p.code = 'toapis' AND p.owner_user_id IS NULL AND c.credits IS NOT NULL
  `).all() as Array<{ providerId: number; logicalModelId: number; resolution: string; credits: number }>
  const index = new Map<string, Record<string, number>>()
  for (const row of rows) {
    const credits = Number(row.credits)
    if (!Number.isFinite(credits)) continue
    const key = `${row.providerId}:${row.logicalModelId}`
    const bucket = index.get(key) ?? {}
    bucket[String(row.resolution)] = credits
    index.set(key, bucket)
  }
  return index
}

/** 只取这一条逻辑模型实际挂上的那一个平台 ToAPIs 渠道的积分。其他渠道的单元格不下发。 */
function toapisPricing(
  logicalId: number,
  resolutions: string[],
  routes: CatalogImageRoute[],
  index: Map<string, Record<string, number>>,
): Record<string, number> | null {
  const providerIds = [...new Set(routes.map((route) => Number(route.keyRef.slice('platform:'.length))))]
    .filter((id) => Number.isInteger(id) && id > 0)
  if (providerIds.length !== 1) return null
  const cells = index.get(`${providerIds[0]}:${logicalId}`)
  if (!cells) return null
  const pricing: Record<string, number> = {}
  for (const resolution of resolutions) {
    const credits = cells[resolution]
    if (typeof credits === 'number' && Number.isFinite(credits)) pricing[resolution] = credits
  }
  return Object.keys(pricing).length ? pricing : null
}

/** 用户可见生图目录。含直连所需的 base URL / 协议 / 上游模型名，不含任何 Key。pricing 只带平台 ToAPIs 已填写的积分。当前路由只下发平台 ToAPIs。 */
export function buildImageModels(userId?: number) {
  const toapisPrices = platformToapisPriceIndex()
  const logicalRows = db.prepare(`
    SELECT id, code, name, default_params
    FROM ai_logical_models
    WHERE kind = 'image' AND status = 'active' AND deleted_at IS NULL
      AND (code <> ? OR ?)
    ORDER BY id ASC
  `).all(SUNBURST_MODEL, userId !== undefined && canUseSunburst(userId) ? 1 : 0) as any[]
  const channelRows = db.prepare(`
    SELECT m.*, p.id AS provider_id, p.name AS provider_name, p.display_name AS provider_display_name,
           p.base_url, p.adapter AS provider_adapter
    FROM ai_models m
    JOIN api_providers p ON p.id = m.provider_id
    WHERE m.logical_model_id = ? AND m.status = 'active' AND p.status = 'active'
      AND m.supports_image_gen = 1
      AND (p.owner_user_id IS NULL)
    ORDER BY m.id ASC
  `)

  return sortImageModels(logicalRows).flatMap((logical) => {
    const base = parseParams(logical.default_params)
    if (!base?.resolutions?.length) return []
    const channels = channelRows.all(logical.id) as any[]
    const availableResolutions = (base.resolutions as string[]).filter((resolution) => {
      if (channels.length === 0) return true
      return channels.some((row) => getChannelModelCapabilities(row)?.resolutions.includes(resolution))
    })
    if (availableResolutions.length === 0) return []
    const ratiosByResolution: Record<string, string[]> = {}
    for (const resolution of availableResolutions) {
      const ratios = new Set<string>()
      for (const row of channels) {
        const caps = getChannelModelCapabilities(row)
        if (!caps?.resolutions.includes(resolution)) continue
        const values = caps.aspectRatiosByResolution?.[resolution] ?? caps.aspectRatios ?? []
        values.forEach((value) => ratios.add(value))
      }
      if (ratios.size === 0) {
        const fallback = base.aspectRatiosByResolution?.[resolution] ?? base.aspectRatios ?? FALLBACK_RATIOS
        fallback.forEach((value: string) => ratios.add(value))
      }
      ratiosByResolution[resolution] = [...ratios]
    }
    const routes: CatalogImageRoute[] = channels
      .filter((row) => row.provider_adapter === 'toapis')
      .map((row) => ({
        keyRef: `platform:${row.provider_id}`,
        channelRef: `platform-model:${row.id}`,
        providerName: row.provider_display_name || row.provider_name,
        baseUrl: String(row.base_url || '').replace(/\/+$/, ''),
        adapter: row.provider_adapter,
        upstreamModelId: row.model_id,
        logicalCode: logical.code,
      }))
    return [{
      id: logical.id,
      modelId: logical.code,
      displayName: logical.name || logical.code,
      logicalCode: logical.code,
      capabilities: {
        resolutions: availableResolutions,
        aspectRatiosByResolution: ratiosByResolution,
        maxReferenceImages: base.maxReferenceImages ?? 14,
        maxPromptChars: base.maxPromptChars ?? 32000,
      },
      pricing: toapisPricing(logical.id, availableResolutions, routes, toapisPrices),
      routes,
      kind: 'image' as const,
    }]
  })
}

export function attachUserChannelRoutes<T extends { id: number; logicalCode: string | null; routes: CatalogImageRoute[] }>(
  models: T[],
  _userId: number,
): T[] {
  // 用户侧暂时只开放平台 ToAPIs。自建渠道壳仍可留在库里，但不进入目录。
  return models
}

/** 网页积分目录。无 billing 参数的旧目录仍返回渠道与直连路由。 */
export function buildPointsImageModels(userId?: number) {
  const logical = db.prepare(`SELECT id, code, name, default_params, sale_pricing
    FROM ai_logical_models WHERE kind = 'image' AND status = 'active' AND deleted_at IS NULL
      AND (code <> ? OR ?)
  `).all(SUNBURST_MODEL, userId !== undefined && canUseSunburst(userId) ? 1 : 0) as any[]
  return sortImageModels(logical).flatMap((row) => {
    const base = parseParams(row.default_params)
    const prices = parseParams(row.sale_pricing) as Record<string, number> | null
    if (!base?.resolutions?.length || !prices || base.resolutions.some((r: string) =>
      typeof prices[r] !== 'number' || !Number.isFinite(prices[r]) || prices[r] < 0 || Math.abs(prices[r] * 100 - Math.round(prices[r] * 100)) > 0.000001)) return []
    const routes = db.prepare(`SELECT m.* FROM ai_models m JOIN api_providers p ON p.id = m.provider_id
      WHERE m.logical_model_id = ? AND m.supports_image_gen = 1 AND m.route_enabled = 1
      AND m.status = 'active' AND p.status = 'active' AND p.owner_user_id IS NULL
      AND EXISTS (SELECT 1 FROM api_provider_keys k WHERE k.provider_id = p.id AND k.status = 'active')`).all(row.id) as any[]
    const capabilities = routes.map(getChannelModelCapabilities).filter(Boolean)
    const resolutions = base.resolutions.filter((r: string) => capabilities.some(c => c!.resolutions.includes(r)))
    if (!resolutions.length) return []
    const aspectRatiosByResolution: Record<string, string[]> = {}
    for (const r of resolutions) aspectRatiosByResolution[r] = [...new Set(capabilities.flatMap(c =>
      c!.resolutions.includes(r) ? (c!.aspectRatiosByResolution?.[r] ?? c!.aspectRatios ?? FALLBACK_RATIOS) : []))]
    return [{ id: row.id, modelId: row.code, logicalCode: row.code, displayName: row.name,
      kind: 'image', pricing: Object.fromEntries(resolutions.map((r: string) => [r, prices[r]])),
      billingMode: 'points', routes: [], capabilities: { ...base, resolutions, aspectRatiosByResolution } }]
  })
}
