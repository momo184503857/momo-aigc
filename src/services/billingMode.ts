import { formatCredits } from '@/types/adapter'
import { formatRmbFromCredits } from '@/services/userFacingChannels'

/** 网页走平台积分。原先仅桌面构建会关掉积分，该客户端已取消。 */
export const pointsBilling = true
export function formatGenerationPrice(amount: number): string {
  return pointsBilling ? formatCredits(amount) : formatRmbFromCredits(amount)
}

export function generationCostNote(unitPrice: number | null, count: number): string {
  if (!pointsBilling) return '费用由你的上游账号承担'
  return unitPrice === null ? '该模型未定价，请联系管理员' : `预计消耗：${formatCredits(unitPrice * count)}，失败自动退回`
}
