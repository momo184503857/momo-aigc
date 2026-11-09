import { pointsBilling, formatGenerationPrice } from '@/services/billingMode'
import { computed } from 'vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { toapisModelPriceDescription, toapisPriceLabels } from '@/services/userFacingChannels'
import { ceilCreditValue } from '@/types/adapter'
/** 业务目录适配层：公共 UI 只接收选项，不访问接口。有标价时带上各分辨率的人民币。 */
export function useGenerationModelOptions() {
  const catalog = useModelCatalogStore()
  return computed(() => catalog.flatImageModels.map(model => {
    const resolutions = model.capabilities?.resolutions ?? []
    const prices = pointsBilling
      ? Object.fromEntries(resolutions.filter(r => model.pricing?.[r] !== undefined).map(r => [r, formatGenerationPrice(model.pricing![r]!)]))
      : toapisPriceLabels(resolutions, model.pricing)
    const descriptionPrices = pointsBilling
      ? Object.fromEntries(resolutions.filter(r => model.pricing?.[r] !== undefined).map(r => [r, ceilCreditValue(model.pricing![r]!).toFixed(2)]))
      : prices
    const priced = toapisModelPriceDescription(resolutions, descriptionPrices)
    const description = priced || (resolutions.length ? resolutions.join(' · ') : '分辨率以后台目录为准')
    return { value: model.id, label: model.displayName, description, prices, unitPrices: pointsBilling ? model.pricing ?? undefined : undefined }
  }))
}
