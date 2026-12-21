/**
 * 参数区展示文案：把技术参数翻译成卖家熟悉的用途说法。
 * 只影响下拉里显示的文字，提交给后端的仍是原始比例 / 分辨率值。
 */
const ASPECT_USAGE: Record<string, string> = {
  'auto': '自动',
  '1:1': '商品主图',
  '3:4': '详情页 / 小红书',
  '4:5': '小红书 / 竖版主图',
  '2:3': '竖版海报',
  '9:16': '抖音 / 竖版封面',
  '4:3': '横版详情',
  '3:2': '横版海报',
  '5:4': '横版主图',
  '16:9': '横版 Banner',
  '21:9': '店铺首页长 Banner',
}

const RESOLUTION_LABEL: Record<string, string> = {
  '1K': '标准',
  '2K': '高清',
  '4K': '超清',
  '8K': '极清',
}

/** 比例的用途名；不在映射里的返回空串，调用方只显示原始比例 */
export function aspectUsage(ratio: string): string {
  return ASPECT_USAGE[ratio] ?? ''
}

/** 列表/详情中的简短比例文案：auto 显示为「自动」，其余原样返回 */
export function aspectDisplayLabel(ratio: string | null | undefined): string {
  if (!ratio) return ''
  return ratio === 'auto' ? '自动' : ratio
}

/** 分辨率的清晰度名；不在映射里的返回空串 */
export function resolutionLabel(resolution: string): string {
  return RESOLUTION_LABEL[resolution.toUpperCase()] ?? ''
}
