import { pointsBilling } from '@/services/billingMode'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { hasLocalKey } from '@/services/localChannelKeys'
import { generationCallMode, hasServerKey, missingKeyReason } from '@/services/generationCallModeState'
import {
  BYOK_KEYS_EVENT,
  listKeyedToapisChannels,
  readSelectedChannelKey,
  writeSelectedChannelKey,
} from '@/services/userFacingChannels'
import { useModelCatalogStore } from '@/stores/modelCatalog'

/** 生图表单共用的渠道选择。本地直连看本机 Key，服务器中转看已保存的服务器 Key。 */
export function useGenerationChannel() {
  if (pointsBilling) {
    const catalog = useModelCatalogStore()
    onMounted(() => { void catalog.ensureLoaded() })
    return { channels: computed(() => catalog.hasImageModels ? [{ value: 'platform', label: '平台自动调度' }] : []),
      channelKey: ref('platform'), refresh() {}, missingKeyReason: computed(() => '暂无可用模型，请联系管理员') }
  }
  const catalog = useModelCatalogStore()
  const tick = ref(0)
  const channelKey = ref(readSelectedChannelKey())
  const keyReason = computed(() => missingKeyReason(generationCallMode.value))

  const channels = computed(() => {
    void tick.value
    const routes = catalog.flatImageModels.flatMap((model) => model.routes || [])
    const ready = generationCallMode.value === 'server_relay' ? hasServerKey : hasLocalKey
    return listKeyedToapisChannels(routes, ready).map((channel) => ({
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

  return { channels, channelKey, refresh, missingKeyReason: keyReason }
}
