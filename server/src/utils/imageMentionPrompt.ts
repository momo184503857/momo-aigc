/**
 * 自由生图 @ 引用在出站前的写法。
 * 与 src/utils/imageMentionPrompt.ts 的 promptForImageAdapter 保持同一行为。
 *
 * 编辑器和任务记录里保存 @图片N（N 从 1 开始，等于本次参考图数组下标 + 1）。
 * 各生图渠道实际只收一段 prompt 加按顺序排列的参考图，不认识资产 id：
 * - toapis / openai_image / gemini_image：接口没有 图1、[图1]、<<<image_1>>> 这类机器标记，原样发送 @图片N。
 * - volcengine_image（Seedream）：官方提示词指南使用「图一 / 图二」，序号与 image 数组一致。
 * - minimax_image：官方示例用「图1 / 图2」，序号与参考图数组一致。
 * 编号超出本次图片张数时保持原文。
 */

const CHINESE_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

function chineseImageOrdinal(index: number): string {
  if (index <= 0) return String(index)
  if (index < 10) return CHINESE_DIGITS[index]
  if (index === 10) return '十'
  if (index < 20) return `十${CHINESE_DIGITS[index - 10]}`
  return String(index)
}

export function promptForImageAdapter(prompt: string, adapter: string, imageCount: number): string {
  if (imageCount < 1 || (adapter !== 'volcengine_image' && adapter !== 'minimax_image')) return prompt
  return prompt.replace(/@图片(\d+)/g, (token, raw: string) => {
    const index = Number(raw)
    if (!Number.isInteger(index) || index < 1 || index > imageCount) return token
    return adapter === 'minimax_image' ? `图${index}` : `图${chineseImageOrdinal(index)}`
  })
}
