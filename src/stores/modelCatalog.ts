import { pointsBilling } from '@/services/billingMode'
import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import http from '@/services/http'
import { useAuthStore } from '@/stores/auth'

/**
 * 模型目录 store（前端唯一模型真源，替代原 types/adapter.ts 的 MODELS/TEXT_MODELS
 * 硬编码常量）。生图目录只包含逻辑模型和统一售价，不暴露渠道信息。
 */

export interface ModelCapabilities {
  resolutions: string[]
  aspectRatiosByResolution?: Record<string, string[]>
  aspectRatios?: string[]
  maxReferenceImages: number
  maxPromptChars: number
}

export interface CatalogModel {
  /** 生图为逻辑模型 id；文字为渠道模型 id */
  id: number
  /** 渠道模型名（发给上游的 model 字符串，任务快照存这个） */
  modelId: string
  displayName: string
  logicalCode: string | null
  capabilities: ModelCapabilities | null
  /** 生图：网页为平台积分／张，Windows 为 ToAPIs 积分／张；文字模型不带价。 */
  pricing: Record<string, number> | null
  kind: 'image' | 'text'
  /** 浏览器直连所需的渠道壳，不含 Key */
  routes?: Array<{
    keyRef: string
    channelRef: string
    providerName: string
    baseUrl: string
    adapter: string
    upstreamModelId: string
    logicalCode: string | null
  }>
  /** 文字模型是否支持识图（ai_models.supports_vision；生图模型恒 undefined） */
  supportsVision?: boolean
  /** 所属渠道 */
  providerId: number
  providerName: string
  adapter: string
}

export interface CatalogGroup {
  providerId: number
  providerName: string
  adapter: string
  models: CatalogModel[]
}

/** 逻辑模型（跨渠道去重后的「模型」维度，供模型+渠道分体选择） */
export interface LogicalImageModel {
  /** 去重 key：logicalCode ?? modelId（无逻辑模型的自定义模型按渠道模型名独立成项） */
  key: string
  /** 展示名（取首条渠道模型的 displayName） */
  label: string
  /** 提供该模型的渠道模型（按目录顺序，价格/能力可不同） */
  channelModels: CatalogModel[]
}

interface CatalogResponse {
  models?: any[]
  platform?: Array<{ providerId: number; providerName: string; adapter: string; models: any[] }>
}

function numericPricing(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const pricing: Record<string, number> = {}
  for (const [resolution, amount] of Object.entries(value as Record<string, unknown>)) {
    if (typeof amount === 'number' && Number.isFinite(amount)) pricing[resolution] = amount
  }
  return Object.keys(pricing).length ? pricing : null
}

export const useModelCatalogStore = defineStore('modelCatalog', () => {
  const auth = useAuthStore()
  const imageGroups = ref<CatalogGroup[]>([])
  const textGroups = ref<CatalogGroup[]>([])
  const loaded = ref(false)
  const loading = ref(false)
  let loadedAt = 0
  let catalogRequest: Promise<void> | undefined
  let accountRevision = 0

  watch(() => auth.token, () => {
    accountRevision += 1
    imageGroups.value = []
    textGroups.value = []
    loaded.value = false
    loading.value = false
    loadedAt = 0
    catalogRequest = undefined
  }, { flush: 'sync' })

  function normalize(res: CatalogResponse, kind: 'image' | 'text'): CatalogGroup[] {
    const source = kind === 'image' && res.models
      ? [{ providerId: 0, providerName: '', adapter: '', models: res.models }]
      : (res.platform || [])
    return source
      .map((g) => ({
        providerId: g.providerId,
        providerName: g.providerName,
        adapter: g.adapter,
        models: (g.models || []).map((m) => ({
          id: m.id,
          modelId: m.modelId,
          displayName: m.displayName,
          logicalCode: m.logicalCode ?? null,
          capabilities: m.capabilities ?? null,
          pricing: kind === 'image' ? numericPricing(m.pricing) : (m.pricing ?? null),
          routes: m.routes ?? [],
          kind: m.kind ?? kind,
          supportsVision: m.supportsVision ?? undefined,
          providerId: g.providerId,
          providerName: g.providerName,
          adapter: g.adapter,
        })) as CatalogModel[],
      }))
      .filter((g) => g.models.length > 0)
  }

  async function loadCatalog(): Promise<void> {
    const requestRevision = accountRevision
    loading.value = true
    try {
      const [imgRes, txtRes] = await Promise.all([
        http.get('/models/catalog', { params: { kind: 'image', ...(pointsBilling ? { billing: 'points' } : {}) } }),
        http.get('/models/catalog', { params: { kind: 'text' } }),
      ])
      if (requestRevision !== accountRevision) return
      imageGroups.value = normalize(imgRes.data.data, 'image')
      textGroups.value = normalize(txtRes.data.data, 'text')
      loaded.value = true
      loadedAt = Date.now()
    } catch (e) {
      console.error('[modelCatalog] 拉取模型目录失败:', e)
    } finally {
      if (requestRevision === accountRevision) {
        loading.value = false
        catalogRequest = undefined
      }
    }
  }

  async function fetchCatalog(force = false): Promise<void> {
    if (catalogRequest) return catalogRequest
    if (!force && loaded.value && Date.now() - loadedAt < 60_000) return
    return (catalogRequest = loadCatalog())
  }

  async function ensureLoaded(): Promise<void> {
    if (!loaded.value) await fetchCatalog()
  }

  /** 供下拉等场景直接调用（未加载时触发一次拉取） */
  function refresh(): Promise<void> {
    return fetchCatalog(true)
  }

  const flatImageModels = computed<CatalogModel[]>(() => imageGroups.value.flatMap((g) => g.models))
  const flatTextModels = computed<CatalogModel[]>(() => textGroups.value.flatMap((g) => g.models))
  const allModels = computed<CatalogModel[]>(() => [...flatImageModels.value, ...flatTextModels.value])

  const hasImageModels = computed(() => flatImageModels.value.length > 0)
  /** 默认模型：目录第一个可用模型 */
  const defaultImageModel = computed<CatalogModel | null>(() => flatImageModels.value[0] ?? null)
  const defaultTextModel = computed<CatalogModel | null>(() => flatTextModels.value[0] ?? null)
  /** 支持识图的文字模型（画布质检/识图审计节点用） */
  const visionTextModels = computed<CatalogModel[]>(() =>
    flatTextModels.value.filter((m) => m.supportsVision)
  )

  /** 生图目录本身已按逻辑模型去重。 */
  const imageLogicalModels = computed<LogicalImageModel[]>(() => {
    const map = new Map<string, LogicalImageModel>()
    for (const m of flatImageModels.value) {
      const key = m.logicalCode ?? m.modelId
      const existing = map.get(key)
      if (existing) existing.channelModels.push(m)
      else map.set(key, { key, label: m.displayName, channelModels: [m] })
    }
    return [...map.values()]
  })

  function getModel(channelModelId: number | null | undefined): CatalogModel | undefined {
    if (channelModelId === null || channelModelId === undefined) return undefined
    return allModels.value.find((m) => m.id === Number(channelModelId))
  }

  /** channelModelId 反查所属逻辑模型（模型+渠道分体选择时派生两级选中态） */
  function logicalModelFor(channelModelId: number | null | undefined): LogicalImageModel | undefined {
    if (channelModelId === null || channelModelId === undefined) return undefined
    const id = Number(channelModelId)
    return imageLogicalModels.value.find((lm) => lm.channelModels.some((m) => m.id === id))
  }

  /** 一组渠道模型的最低单价（积分，各分辨率取最小）；全部无定价返回 null */
  function minPriceOf(models: CatalogModel[]): number | null {
    let min: number | null = null
    for (const m of models) {
      if (!m.pricing) continue
      for (const v of Object.values(m.pricing)) {
        if (typeof v === 'number' && Number.isFinite(v) && (min === null || v < min)) min = v
      }
    }
    return min
  }

  /** 按模型名/逻辑模型 code 反查（旧任务展示名、旧画布节点兼容） */
  function getModelByName(modelName: string): CatalogModel | undefined {
    if (!modelName) return undefined
    return allModels.value.find((m) => m.modelId === modelName || m.logicalCode === modelName)
  }

  /** 展示名兜底：目录查不到（已删/已停用/历史任务）时返回原始字符串 */
  function displayNameFor(modelName: string | null | undefined): string {
    if (!modelName) return ''
    return getModelByName(modelName)?.displayName ?? modelName
  }

  /** 生图模型在指定分辨率下的可用宽高比 */
  function aspectRatiosFor(model: CatalogModel, resolution?: string): string[] {
    const caps = model.capabilities
    if (!caps) return []
    if (resolution && caps.aspectRatiosByResolution?.[resolution]) {
      return caps.aspectRatiosByResolution[resolution]
    }
    return caps.aspectRatios ?? []
  }

  /** 当前构建目录中的每张价格。这一档没标价就返回 null，不借用其他档。 */
  function priceFor(model: CatalogModel | undefined, resolution: string): number | null {
    const price = model?.pricing?.[resolution]
    return typeof price === 'number' && Number.isFinite(price) ? price : null
  }

  return {
    imageGroups,
    textGroups,
    loaded,
    loading,
    fetchCatalog,
    ensureLoaded,
    refresh,
    flatImageModels,
    flatTextModels,
    allModels,
    hasImageModels,
    defaultImageModel,
    defaultTextModel,
    visionTextModels,
    imageLogicalModels,
    getModel,
    getModelByName,
    logicalModelFor,
    minPriceOf,
    displayNameFor,
    aspectRatiosFor,
    priceFor,
  }
})
