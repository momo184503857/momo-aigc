import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { authApi } from '@/services/authApi'
import { fetchToapisBalance, type ToapisBalance } from '@/services/directUpstream'
import { generationCallMode, hasServerKey, providerIdFromKeyRef, serverKeyRefs } from '@/services/generationCallModeState'
import { getLocalKey } from '@/services/localChannelKeys'
import { BYOK_KEYS_EVENT } from '@/services/userFacingChannels'

export interface KeyBalanceChannel {
  keyRef: string
  baseUrl: string
}

export interface KeyBalanceState {
  status: 'empty' | 'loading' | 'ready' | 'error'
  balance: ToapisBalance | null
}

/** 每行按自己的 Key 查询；替换 Key、切换调用方式或离开页面后忽略旧请求。 */
export function useToapisKeyBalances(channels: Readonly<Ref<KeyBalanceChannel[]>>) {
  const balances = ref<Record<string, KeyBalanceState>>({})
  const keysVersion = ref(0)
  const requestIds = new Map<string, number>()
  let generation = 0

  async function refresh(keyRef: string) {
    const channel = channels.value.find(item => item.keyRef === keyRef)
    if (!channel) return
    const currentGeneration = generation
    const requestId = (requestIds.get(keyRef) || 0) + 1
    requestIds.set(keyRef, requestId)
    const serverRelay = generationCallMode.value === 'server_relay'
    const providerId = providerIdFromKeyRef(keyRef)
    const apiKey = serverRelay ? '' : getLocalKey(keyRef)
    const available = serverRelay ? providerId !== null && hasServerKey(keyRef) : !!apiKey
    if (!available) {
      balances.value[keyRef] = { status: 'empty', balance: null }
      return
    }
    balances.value[keyRef] = { status: 'loading', balance: null }
    try {
      const balance = serverRelay
        ? (await authApi.relayBalance(providerId!)).data.data
        : await fetchToapisBalance(channel.baseUrl, apiKey!)
      if (currentGeneration !== generation || requestId !== requestIds.get(keyRef)) return
      balances.value[keyRef] = { status: 'ready', balance }
    } catch {
      if (currentGeneration !== generation || requestId !== requestIds.get(keyRef)) return
      balances.value[keyRef] = { status: 'error', balance: null }
    }
  }

  function refreshAll() {
    generation++
    const currentRefs = new Set(channels.value.map(channel => channel.keyRef))
    for (const keyRef of Object.keys(balances.value)) {
      if (!currentRefs.has(keyRef)) {
        delete balances.value[keyRef]
        requestIds.delete(keyRef)
      }
    }
    for (const channel of channels.value) void refresh(channel.keyRef)
  }

  const onKeysChanged = () => { keysVersion.value++ }
  window.addEventListener(BYOK_KEYS_EVENT, onKeysChanged)
  watch([channels, generationCallMode, serverKeyRefs, keysVersion], refreshAll, { immediate: true })
  onScopeDispose(() => {
    generation++
    window.removeEventListener(BYOK_KEYS_EVENT, onKeysChanged)
  })

  return { balances, refresh }
}
