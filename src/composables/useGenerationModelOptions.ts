import { computed } from 'vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { toapisModelPriceDescription, toapisPriceLabels } from '@/services/userFacingChannels'
/** 业务目录适配层：公共 UI 只接收选项，不访问接口。有 ToAPIs 积分时带上各分辨率价格。 */
export function useGenerationModelOptions() {
  const catalog = useModelCatalogStore()
  return computed(() => catalog.flatImageModels.map(model => {
    const resolutions = model.capabilities?.resolutions ?? []
    const prices = toapisPriceLabels(resolutions, model.pricing)
    const priced = toapisModelPriceDescription(resolutions, prices)
    const description = priced || (resolutions.length ? resolutions.join(' · ') : '分辨率以后台目录为准')
    return { value: model.id, label: model.displayName, description, prices }
  }))
}
