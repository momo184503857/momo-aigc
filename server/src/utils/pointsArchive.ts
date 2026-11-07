/** 活跃积分账本。保留包装器名称，避免破坏统计接口调用方。 */
export function withPointsArchive<T extends Record<string, unknown>>(body: T): T {
  return body
}
