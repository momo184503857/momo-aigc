import { computed } from 'vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
/** 业务目录适配层：公共 UI 只接收选项，不访问接口。费用由用户的上游账号承担。 */
export function useGenerationModelOptions() {
  const catalog = useModelCatalogStore()
  return computed(() => catalog.flatImageModels.map(model => {
    const resolutions = model.capabilities?.resolutions ?? []
    const description = resolutions.length ? resolutions.join(' · ') : '分辨率以后台目录为准'
    return { value: model.id, label: model.displayName, description }
  }))
}
