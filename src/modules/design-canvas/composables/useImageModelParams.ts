import { computed, watch } from 'vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { useGenerationModelOptions } from '@/composables/useGenerationModelOptions'
import { useDesignCanvasStore } from '../stores/designCanvasStore'

/** 画布生图参数（模型/分辨率/比例），记在项目 settings 里，下次打开沿用 */
export function useImageModelParams() {
  const catalog = useModelCatalogStore()
  const store = useDesignCanvasStore()
  const modelOptions = useGenerationModelOptions()

  void catalog.ensureLoaded()

  const model = computed(() =>
    catalog.flatImageModels.find((m) => m.id === store.settings.logicalModelId) ?? catalog.defaultImageModel)

  const resolutions = computed(() => {
    const m = model.value
    if (!m) return []
    return (m.capabilities?.resolutions ?? []).filter((r) => m.pricing?.[r] !== undefined)
  })

  const resolution = computed(() =>
    resolutions.value.includes(store.settings.resolution || '') ? store.settings.resolution! : resolutions.value.includes('2K') ? '2K' : resolutions.value[0] || '')

  const aspectRatios = computed(() => (model.value ? catalog.aspectRatiosFor(model.value, resolution.value) : []))

  const aspectRatio = computed(() =>
    aspectRatios.value.includes(store.settings.aspectRatio || '') ? store.settings.aspectRatio! : aspectRatios.value.includes('1:1') ? '1:1' : aspectRatios.value[0] || '1:1')

  const unitPrice = computed(() => (model.value ? catalog.priceFor(model.value, resolution.value) : null))

  function setModel(id: number) { void store.saveSettings({ logicalModelId: id }) }
  function setResolution(value: string) { void store.saveSettings({ resolution: value }) }
  function setAspectRatio(value: string) { void store.saveSettings({ aspectRatio: value }) }

  /** 在模型支持的比例中找与目标宽高最接近的一个（扩图/编辑保持原图比例时用） */
  function nearestRatio(width: number, height: number, candidates = aspectRatios.value): string {
    const target = width / Math.max(1, height)
    let best = candidates[0] || '1:1'
    let bestDiff = Infinity
    for (const ratio of candidates) {
      const [w, h] = ratio.split(':').map(Number)
      if (!w || !h) continue
      const diff = Math.abs(Math.log(w / h) - Math.log(target))
      if (diff < bestDiff) { bestDiff = diff; best = ratio }
    }
    return best
  }

  /**
   * 编辑类操作需要尽量保持原图比例：当前分辨率没有足够接近的比例时，
   * 改用该模型其他分辨率下更接近的比例（如 image2 的 1K 不支持 16:9，而 2K 支持）。
   */
  function bestRatio(width: number, height: number, fixedResolution?: string): { aspectRatio: string; resolution: string } {
    const m = model.value
    // 指定了分辨率（如高清放大）：只在该分辨率支持的比例里取最接近的
    if (m && fixedResolution) return { aspectRatio: nearestRatio(width, height, catalog.aspectRatiosFor(m, fixedResolution)), resolution: fixedResolution }
    const diffOf = (ratio: string) => {
      const [w, h] = ratio.split(':').map(Number)
      return w && h ? Math.abs(Math.log(w / h) - Math.log(width / Math.max(1, height))) : Infinity
    }
    const current = nearestRatio(width, height)
    if (!m || diffOf(current) < 0.05) return { aspectRatio: current, resolution: resolution.value }
    let best = { aspectRatio: current, resolution: resolution.value, diff: diffOf(current) }
    for (const r of resolutions.value) {
      const ratio = nearestRatio(width, height, catalog.aspectRatiosFor(m, r))
      const diff = diffOf(ratio)
      if (diff < best.diff - 0.01) best = { aspectRatio: ratio, resolution: r, diff }
    }
    return { aspectRatio: best.aspectRatio, resolution: best.resolution }
  }

  // 目录加载后若项目未设置模型，固定为默认模型，避免后续目录顺序变化导致悄悄换模型
  watch(model, (m) => {
    if (m && !store.settings.logicalModelId && store.projectId) void store.saveSettings({ logicalModelId: m.id })
  })

  return {
    catalog, modelOptions, model, resolutions, resolution, aspectRatios, aspectRatio, unitPrice,
    setModel, setResolution, setAspectRatio, nearestRatio, bestRatio,
  }
}
