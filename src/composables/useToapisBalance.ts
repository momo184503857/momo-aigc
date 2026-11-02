import { computed, effectScope, ref, watch, type ComputedRef } from 'vue'
import { fetchToapisBalance, type ToapisBalance } from '@/services/directUpstream'
import { getLocalKey } from '@/services/localChannelKeys'
import { BYOK_KEYS_EVENT, listKeyedToapisChannels, readSelectedChannelKey, type UserChannelOption } from '@/services/userFacingChannels'
import { useModelCatalogStore } from '@/stores/modelCatalog'

const balance = ref<ToapisBalance | null>(null)
const loading = ref(false)
const errorText = ref('')
const tick = ref(0)
let requestId = 0
let started = false
let targetRef: ComputedRef<UserChannelOption | null> | null = null
let loadedRef: ComputedRef<boolean> | null = null
let refreshImpl: () => Promise<void> = async () => {}

function ensure() {
  if (started) return
  started = true
  effectScope(true).run(() => {
    const catalog = useModelCatalogStore()
    loadedRef = computed(() => catalog.loaded)
    targetRef = computed(() => {
      void tick.value
      const routes = catalog.flatImageModels.flatMap((model) => model.routes || [])
      const keyed = listKeyedToapisChannels(routes, (keyRef) => !!getLocalKey(keyRef))
      const selected = readSelectedChannelKey()
      return keyed.find((channel) => channel.keyRef === selected) || keyed[0] || null
    })
    refreshImpl = async () => {
      const current = targetRef?.value
      const id = ++requestId
      if (!current) {
        balance.value = null
        errorText.value = ''
        loading.value = false
        return
      }
      const apiKey = getLocalKey(current.keyRef)
      if (!apiKey) {
        balance.value = null
        errorText.value = ''
        loading.value = false
        return
      }
      loading.value = true
      errorText.value = ''
      try {
        const next = await fetchToapisBalance(current.baseUrl, apiKey)
        if (id !== requestId) return
        balance.value = next
      } catch (error) {
        if (id !== requestId) return
        balance.value = null
        errorText.value = error instanceof Error ? error.message : '查询余额失败'
      } finally {
        if (id === requestId) loading.value = false
      }
    }
    watch(targetRef, () => { void refreshImpl() }, { immediate: true })
    window.addEventListener(BYOK_KEYS_EVENT, () => {
      tick.value += 1
      void refreshImpl()
    })
    void catalog.ensureLoaded()
  })
}

export function useToapisBalance() {
  ensure()
  return {
    target: targetRef!,
    catalogLoaded: loadedRef!,
    balance,
    loading,
    errorText,
    refresh: () => refreshImpl(),
  }
}
