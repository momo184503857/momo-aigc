/**
 * 用户侧暂时只开放平台 ToAPIs。
 * 自建渠道（mine:）和其他协议不进入设置、渠道选择或生图。
 * 这里不读写 Key 明文。
 */

export const CHANNEL_PREF_KEY = 'momo.byok.channel'
export const BYOK_KEYS_EVENT = 'momo-byok-keys'

/** 1000 ToAPIs 积分 = 35 元。人民币只用于展示。 */
export const RMB_PER_THOUSAND_CREDITS = 35

export function creditsToRmb(credits: number): number {
  return credits * RMB_PER_THOUSAND_CREDITS / 1000
}

export function formatCredits(credits: number): string {
  if (!Number.isFinite(credits)) return '—'
  const rounded = Math.round(credits * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

/** 积分换算到「分」再四舍五入。3×0.035 的二进制值直接 toFixed(2) 会变成 0.10，价目需要 0.11。 */
export function rmbCentsFromCredits(credits: number): number {
  const milliCredits = Math.round(credits * 1000)
  return Math.round(milliCredits * RMB_PER_THOUSAND_CREDITS / 10000)
}

export function formatCreditsRmb(credits: number): string {
  if (!Number.isFinite(credits)) return '—'
  return `${formatCredits(credits)} 积分 · ${formatRmbFromCredits(credits)}`
}

/** 界面只显示人民币，不显示积分数字。 */
export function formatRmbFromCredits(credits: number): string {
  if (!Number.isFinite(credits)) return '—'
  return `¥${(rmbCentsFromCredits(credits) / 100).toFixed(2)}`
}

/** 有积分的分辨率才返回文案。未设置的档位不出现。 */
export function toapisPriceLabels(
  resolutions: string[],
  pricing: Record<string, number> | null | undefined,
): Record<string, string> {
  const prices: Record<string, string> = {}
  if (!pricing) return prices
  for (const resolution of resolutions) {
    const credits = pricing[resolution]
    if (typeof credits !== 'number' || !Number.isFinite(credits)) continue
    prices[resolution] = formatCreditsRmb(credits)
  }
  return prices
}

export function toapisModelPriceDescription(resolutions: string[], prices: Record<string, string>): string {
  return resolutions.filter((resolution) => prices[resolution]).map((resolution) => `${resolution} ${prices[resolution]}`).join(' / ')
}

export const TOAPIS_BALANCE_HINT = '浏览器用本机 Key 向 ToAPIs 查询，按 1000 积分 = 35 元换算。Key 不会发到本服务器。'

export interface FacingRoute {
  keyRef: string
  providerName: string
  baseUrl: string
  adapter: string
}

export interface UserChannelOption {
  keyRef: string
  label: string
  baseUrl: string
}

export function isUserFacingToapisRoute(route: { adapter: string; keyRef: string }): boolean {
  return route.adapter === 'toapis' && route.keyRef.startsWith('platform:')
}

export function listKeyedToapisChannels<T extends FacingRoute>(
  routes: T[],
  hasKey: (keyRef: string) => boolean,
): UserChannelOption[] {
  const map = new Map<string, UserChannelOption>()
  for (const route of routes) {
    if (!isUserFacingToapisRoute(route) || !hasKey(route.keyRef) || map.has(route.keyRef)) continue
    map.set(route.keyRef, {
      keyRef: route.keyRef,
      label: route.providerName || 'ToAPIs',
      baseUrl: route.baseUrl,
    })
  }
  return [...map.values()]
}

export function readSelectedChannelKey(): string {
  try {
    return localStorage.getItem(CHANNEL_PREF_KEY) || ''
  } catch {
    return ''
  }
}

export function writeSelectedChannelKey(keyRef: string) {
  try {
    if (keyRef) localStorage.setItem(CHANNEL_PREF_KEY, keyRef)
    else localStorage.removeItem(CHANNEL_PREF_KEY)
  } catch { /* 隐私模式可能拒绝写入，选择仍留在内存 */ }
}

export function pickToapisRoute<T extends { keyRef: string; adapter: string; providerName?: string }>(
  routes: T[],
  hasKey: (keyRef: string) => boolean,
  channelKeyRef?: string | null,
  mode: 'client' | 'server' = 'client',
): T {
  const usable = routes.filter((route) => isUserFacingToapisRoute(route))
  const keyed = usable.filter((route) => hasKey(route.keyRef))
  if (!keyed.length) {
    if (mode === 'server') throw new Error('请先在个人设置保存服务器 Key')
    const names = [...new Set(usable.map((route) => route.providerName).filter(Boolean))].join('、') || 'ToAPIs'
    throw new Error(`还没有可用的本地 API Key。请打开「个人设置」，为${names}填写你自己的 Key。Key 只保存在这台浏览器，不会上传到服务器。生图费用由你的上游账号承担。`)
  }
  const preferred = (channelKeyRef || '').trim()
  if (preferred) {
    const hit = keyed.find((route) => route.keyRef === preferred)
    if (hit) return hit
    throw new Error(mode === 'server'
      ? '所选渠道还没有服务器 Key。请到个人设置保存，或改选已保存 Key 的渠道。'
      : '所选渠道没有可用于这个模型的 ToAPIs Key。请到个人设置填写，或改选已填写 Key 的渠道。')
  }
  return keyed[0]
}
