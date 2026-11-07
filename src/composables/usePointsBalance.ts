import { ref, onMounted, onUnmounted } from 'vue'
import { pointsApi } from '@/services/pointsApi'
const balance = ref<number | null>(null)
const errorText = ref('')
const loading = ref(false)
let pending: Promise<void> | null = null
let ownerToken = ''
export function refreshPoints(): Promise<void> {
  const token = localStorage.getItem('auth_token') || ''
  if (ownerToken !== token) { ownerToken = token; pending = null; balance.value = null; errorText.value = '' }
  if (pending) return pending
  if (!token) { balance.value = null; return Promise.resolve() }
  const current = () => ownerToken === token && localStorage.getItem('auth_token') === token
  loading.value = true
  const request = pointsApi.getMyBalance().then(res => {
    if (!current()) return
    balance.value = res.data.data.balance
    errorText.value = ''
  }).catch(() => { if (current()) errorText.value = '积分余额加载失败，请重试' }).finally(() => {
    if (pending !== request) return
    loading.value = false
    pending = null
  })
  pending = request
  return request
}
export function usePointsBalance() {
  const refresh = () => { void refreshPoints() }
  const visible = () => { if (!document.hidden) refresh() }
  let timer: ReturnType<typeof setInterval>
  onMounted(() => {
    refresh()
    window.addEventListener('momo-points-changed', refresh)
    document.addEventListener('visibilitychange', visible)
    timer = setInterval(visible, 30000)
  })
  onUnmounted(() => {
    clearInterval(timer)
    window.removeEventListener('momo-points-changed', refresh)
    document.removeEventListener('visibilitychange', visible)
  })
  return { balance, loading, errorText, refresh: refreshPoints }
}
