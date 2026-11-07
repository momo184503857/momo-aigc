import { formatCredits } from '@/types/adapter'
import { formatRmbFromCredits } from '@/services/userFacingChannels'
declare const __MOMO_DESKTOP__: boolean
export const pointsBilling = typeof __MOMO_DESKTOP__ === 'undefined' || !__MOMO_DESKTOP__
export function formatGenerationPrice(amount: number): string {
  return pointsBilling ? formatCredits(amount) : formatRmbFromCredits(amount)
}

export function generationCostNote(unitPrice: number | null, count: number): string {
  if (!pointsBilling) return '费用由你的上游账号承担'
  return unitPrice === null ? '该模型未定价，请联系管理员' : `预计消耗：${formatCredits(unitPrice * count)}，失败自动退回`
}
