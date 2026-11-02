import { db } from '../db/index.js'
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

/** 用户可见生图目录。含直连所需的 base URL / 协议 / 上游模型名，不含任何 Key。定价不再下发。当前只下发平台 ToAPIs。 */
export function buildImageModels() {
  const logicalRows = db.prepare(`
    SELECT id, code, name, default_params
    FROM ai_logical_models
    WHERE kind = 'image' AND status = 'active' AND deleted_at IS NULL
    ORDER BY id ASC
  `).all() as any[]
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
      pricing: null,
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
