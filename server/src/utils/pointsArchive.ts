/** 积分读写的归档标记。读接口可以带上历史数字，但不能再被理解成还能发放。 */
export const POINTS_ARCHIVE_NOTICE =
  '积分已停用。以下为历史只读归档，不能充值、扣减或发放。'

export function withPointsArchive<T extends Record<string, unknown>>(body: T): T & { archived: true; notice: string } {
  return { ...body, archived: true, notice: POINTS_ARCHIVE_NOTICE }
}
