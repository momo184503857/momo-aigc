import { db } from '../db/index.js'
import { getChannelModelCapabilities, parseParams } from './channelModel.js'

/** 用户可见的生图模型目录（逻辑模型 + 统一售价 + 实际可用的分辨率/比例）；模型目录接口与设计 Agent 共用。 */
export function buildImageModels() {
  const logicalRows = db.prepare(`
    SELECT id, code, name, default_params, sale_pricing
    FROM ai_logical_models
    WHERE kind = 'image' AND status = 'active' AND sale_pricing IS NOT NULL
    ORDER BY id ASC
  `).all() as any[]
  const channelRows = db.prepare(`
    SELECT m.*
    FROM ai_models m JOIN api_providers p ON p.id = m.provider_id
    WHERE m.logical_model_id = ? AND m.status = 'active' AND p.status = 'active'
      AND m.supports_image_gen = 1 AND m.cost_pricing IS NOT NULL
      AND EXISTS (SELECT 1 FROM api_provider_keys k WHERE k.provider_id = p.id AND k.status = 'active')
    ORDER BY m.id ASC
  `)

  return logicalRows.flatMap((logical) => {
    const salePricing = parseParams(logical.sale_pricing) as Record<string, number> | null
    const base = parseParams(logical.default_params)
    if (!salePricing || !base) return []
    const channels = channelRows.all(logical.id) as any[]
    const availableResolutions = (base.resolutions ?? []).filter((resolution: string) =>
      salePricing[resolution] !== undefined && channels.some((row) => {
        const costs = parseParams(row.cost_pricing) as Record<string, number> | null
        return costs?.[resolution] !== undefined && getChannelModelCapabilities(row)?.resolutions.includes(resolution)
      }))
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
      ratiosByResolution[resolution] = [...ratios]
    }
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
      pricing: Object.fromEntries(availableResolutions.map((r: string) => [r, salePricing[r]])),
      kind: 'image',
    }]
  })
}
