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
  const catalog = useModelCatalogStore()
  const tick = ref(0)
  const channelKey = ref(readSelectedChannelKey())
  const keyReason = computed(() => missingKeyReason(generationCallMode.value))
  const keyHint = computed(() => generationCallMode.value === 'server_relay'
    ? '打开个人设置保存服务器 Key。浏览器只访问本站。'
    : '打开个人设置的 API Key。Key 只保存在这台浏览器。')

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

  return { channels, channelKey, refresh, missingKeyReason: keyReason, keyHint }
}
