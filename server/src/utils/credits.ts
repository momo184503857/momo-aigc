/**
 * 新积分体系常量与换算。
 *
 * 1 新积分 = 1 元（人民币，2026-09-01 起汇率 1:1）。平台以「新积分」为存储与扣费主单位，
 * 「人民币（元）」为等值展示副单位。历史曾为 0.035（元/积分），存量金额与定价已由
 * migration_credits_v2（×0.035）一次性换算，账目价值不变。
 *
 * 精度规则：全链路统一 2 位小数（与人民币分位对齐）。账务写入（预扣/退款/充值）
 * 一律经 roundCredits 舍入；存量 3 位小数已由 migration_credits_dp2 一次性取整。
 */

/** 账务舍入：统一 2 位小数（余额、扣费、退款、充值写入前必经） */
export function roundCredits(credits: number): number {
  return Math.round(credits * 100) / 100
}

/** 只接受安全范围内的两位小数金额。 */
export function isCreditAmount(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  const cents = value * 100
  return Number.isSafeInteger(Math.round(cents)) && Math.abs(cents - Math.round(cents)) < 0.000001
}
