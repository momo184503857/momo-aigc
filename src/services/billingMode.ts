import { ceilCreditValue, formatCredits } from '@/types/adapter'
import { formatRmbFromCredits } from '@/services/userFacingChannels'

/** 网页走平台积分。原先仅桌面构建会关掉积分，该客户端已取消。 */
export const pointsBilling = true

/** 官方图片渠道按人民币展示。售价本身已是「1 积分 = ¥1」。 */
const YUAN_PRICED_IMAGE_CODES = new Set(['minimax-h3'])

export function showsYuanPrice(logicalCode: string | null | undefined): boolean {
  return !!logicalCode && YUAN_PRICED_IMAGE_CODES.has(logicalCode)
}

export function formatModelPrice(logicalCode: string | null | undefined, amount: number): string {
  if (showsYuanPrice(logicalCode)) return `¥${ceilCreditValue(amount).toFixed(2)}`
  return formatGenerationPrice(amount)
}

export function formatGenerationPrice(amount: number): string {
  return pointsBilling ? formatCredits(amount) : formatRmbFromCredits(amount)
}

export function generationCostNote(unitPrice: number | null, count: number): string {
  if (!pointsBilling) return '费用由你的上游账号承担'
  return unitPrice === null ? '该模型未定价，请联系管理员' : `预计消耗：${formatCredits(unitPrice * count)}，失败自动退回`
}
