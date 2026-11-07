import { ref } from 'vue'

export type GenerationCallMode = 'client_direct' | 'server_relay'

export const CLIENT_MODE_HINT = '建议使用。Key 留在本地。目前主要兼容 Chrome / Edge（部分浏览器如搜狗可能因跨域失败）。'
export const SERVER_MODE_HINT = 'Key 留在服务器。兼容大多数浏览器（含搜狗）。'
export const MISSING_LOCAL_KEY = '请先在个人设置填写本地 Key'
export const MISSING_SERVER_KEY = '请先在个人设置保存服务器 Key'

export const generationCallMode = ref<GenerationCallMode>('client_direct')
export const serverKeyRefs = ref<string[]>([])
export const serverKeyHints = ref<Record<string, string>>({})
/** 已切到本地直连，但仍有这么多个中转任务占着服务器 Key。 */
export const relayTasksHoldingKey = ref(0)

export interface GenerationPrefs {
  generation_call_mode?: string | null
  server_key_refs?: string[] | null
  server_key_hints?: Record<string, string> | null
  relay_tasks_holding_key?: number | null
}

export function isServerRelayMode(mode: string | null | undefined = generationCallMode.value): boolean {
  return mode === 'server_relay'
}

export function setGenerationPrefs(prefs: GenerationPrefs | null | undefined) {
  generationCallMode.value = prefs?.generation_call_mode === 'server_relay' ? 'server_relay' : 'client_direct'
  serverKeyRefs.value = Array.isArray(prefs?.server_key_refs) ? [...prefs.server_key_refs] : []
  serverKeyHints.value = prefs?.server_key_hints && typeof prefs.server_key_hints === 'object' ? { ...prefs.server_key_hints } : {}
  const holding = Number(prefs?.relay_tasks_holding_key)
  relayTasksHoldingKey.value = Number.isFinite(holding) && holding > 0 ? holding : 0
}

export function clearGenerationPrefs() {
  setGenerationPrefs(null)
}

export function hasServerKey(keyRef: string): boolean {
  return serverKeyRefs.value.includes(keyRef)
}

export function providerIdFromKeyRef(keyRef: string): number | null {
  const match = /^platform:(\d+)$/.exec(keyRef)
  if (!match) return null
  const id = Number(match[1])
  return Number.isInteger(id) && id > 0 ? id : null
}

export function missingKeyReason(mode: string | null | undefined = generationCallMode.value): string {
  return isServerRelayMode(mode) ? MISSING_SERVER_KEY : MISSING_LOCAL_KEY
}

/** 只有明确的服务器中转 Key 接口可以带上 apiKey。其它请求一律剥掉。 */
export function allowsApiKeyBody(url: string, method: string): boolean {
  const path = url.split('?')[0]
  const verb = method.toLowerCase()
  if ((verb === 'post' || verb === 'patch') && /\/admin\/ai-config\/keys(?:\/\d+)?$/.test(path)) return true
  if (verb !== 'put' && verb !== 'post') return false
  return /\/me\/relay-keys\/\d+(\/test)?$/.test(path)
}
