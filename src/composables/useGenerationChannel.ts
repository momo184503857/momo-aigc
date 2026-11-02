import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { hasLocalKey } from '@/services/localChannelKeys'
import {
  BYOK_KEYS_EVENT,
  listKeyedToapisChannels,
  readSelectedChannelKey,
  writeSelectedChannelKey,
} from '@/services/userFacingChannels'
import { useModelCatalogStore } from '@/stores/modelCatalog'

/** 生图表单共用的渠道选择：只列出已填写本地 Key 的平台 ToAPIs。 */
export function useGenerationChannel() {
  const catalog = useModelCatalogStore()
  const tick = ref(0)
  const channelKey = ref(readSelectedChannelKey())

  const channels = computed(() => {
    void tick.value
    const routes = catalog.flatImageModels.flatMap((model) => model.routes || [])
    return listKeyedToapisChannels(routes, hasLocalKey).map((channel) => ({
      value: channel.keyRef,
      label: channel.label,
      baseUrl: channel.baseUrl,
    }))
  })

  watch(channels, (list) => {
    if (!catalog.loaded) return
    if (list.some((channel) => channel.value === channelKey.value)) return
    channelKey.value = list[0]?.value || ''
  }, { immediate: true })

  watch(channelKey, (value) => {
    if (!catalog.loaded && !value) return
    writeSelectedChannelKey(value)
  })

  function refresh() {
    tick.value += 1
  }

  onMounted(() => {
    window.addEventListener(BYOK_KEYS_EVENT, refresh)
    void catalog.ensureLoaded()
  })
  onUnmounted(() => window.removeEventListener(BYOK_KEYS_EVENT, refresh))

  return { channels, channelKey, refresh }
}
