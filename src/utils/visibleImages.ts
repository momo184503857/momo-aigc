/** 已清理或缺失的图片地址。列表和图集只渲染这里留下的 URL。 */
export function liveImageUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (typeof item !== 'string') return []
    const url = item.trim()
    return url ? [url] : []
  })
}

/** 结果图已被保留期清掉：地址已剔除，并带过期或清理中的标记。 */
export function resultWasCleared(task: {
  result_image_urls?: unknown
  expired_result_count?: number | null
  cleanup_pending_count?: number | null
}): boolean {
  if (liveImageUrls(task.result_image_urls).length > 0) return false
  return (task.expired_result_count ?? 0) > 0 || (task.cleanup_pending_count ?? 0) > 0
}
