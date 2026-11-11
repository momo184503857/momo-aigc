/**
 * 自由生图 @ 引用。
 *
 * 界面上的芯片绑的是某一张已上传参考图，不是序号。序号只在读出文字时按当前
 * 附件顺序现算，所以拖拽排序、删除图片之后，提示词里的编号仍和即将提交的
 * 图片数组一致。资产 id 只留在编辑器里，不会写进发给模型的 prompt。
 */

export interface MentionImage {
  id: string
}

export interface MentionTextBlock {
  type: 'text'
  text: string
}

export interface MentionChipBlock {
  type: 'mention'
  imageId: string
}

export type MentionBlock = MentionTextBlock | MentionChipBlock

export function mentionLabel(index: number): string {
  return `@图片${index + 1}`
}

const MENTION_PATTERN = /@图片(\d+)/g

export function promptToBlocks(prompt: string, images: MentionImage[]): MentionBlock[] {
  const blocks: MentionBlock[] = []
  const pattern = new RegExp(MENTION_PATTERN.source, 'g')
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(prompt))) {
    if (match.index > last) blocks.push({ type: 'text', text: prompt.slice(last, match.index) })
    const image = images[Number(match[1]) - 1]
    blocks.push(image ? { type: 'mention', imageId: image.id } : { type: 'text', text: match[0] })
    last = pattern.lastIndex
  }
  if (last < prompt.length) blocks.push({ type: 'text', text: prompt.slice(last) })
  return mergeText(blocks)
}

export function blocksToPrompt(blocks: MentionBlock[], images: MentionImage[]): string {
  const indexById = new Map(images.map((image, index) => [image.id, index]))
  return blocks.map((block) => {
    if (block.type === 'text') return block.text
    const index = indexById.get(block.imageId)
    return index === undefined ? '' : mentionLabel(index)
  }).join('')
}

/** 参考图被删掉后丢掉对应芯片，并把两侧文字接上。 */
export function retargetMentions(blocks: MentionBlock[], images: MentionImage[]): MentionBlock[] {
  const ids = new Set(images.map((image) => image.id))
  return mergeText(blocks.filter((block) => block.type === 'text' || ids.has(block.imageId)))
}

function mergeText(blocks: MentionBlock[]): MentionBlock[] {
  const merged: MentionBlock[] = []
  for (const block of blocks) {
    const prev = merged[merged.length - 1]
    if (block.type === 'text' && prev?.type === 'text') prev.text += block.text
    else merged.push(block.type === 'text' ? { type: 'text', text: block.text } : block)
  }
  return merged
}

export function normalizeMentionPrompt(text: string): string {
  if (text.replace(/[\s\u00A0\u200B]/g, '') === '') return ''
  return text
}

const CHINESE_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

export function chineseImageOrdinal(index: number): string {
  if (index <= 0) return String(index)
  if (index < 10) return CHINESE_DIGITS[index]
  if (index === 10) return '十'
  if (index < 20) return `十${CHINESE_DIGITS[index - 10]}`
  return String(index)
}

/**
 * 把编辑器里的 @图片N 换成当前渠道真正认的写法。N 是 1 起的附件序号。
 *
 * 这几条生图链路都是「一段 prompt + 按顺序的参考图」，没有资产 id 这种标记：
 * - toapis：gpt-image 用 reference_images，gemini 系用 image_urls。文档没有单独的
 *   机器标记，OpenAI 提示词指南只要求用序号指代（Image 1）。保留 @图片N。
 * - openai_image：/v1/images/edits 的 multipart 文件按数组顺序。同样保留 @图片N。
 * - gemini_image：官方是先按顺序放参考图，再跟文字（「第一张图片」）。适配器已经
 *   按这个顺序组 parts，文字里继续用 @图片N，不把图片插进句子中间。
 * - volcengine_image（Seedream）：官方提示词指南写「图一 / 图二」，序号与 image 数组一致。
 * - minimax_image：官方示例写「图1 / 图2」，序号与参考图数组一致。
 *
 * 编号超出本次图片张数时保持原文，避免指到一张不存在的图。
 * 与 server/src/utils/imageMentionPrompt.ts 保持同一行为。
 */
export function promptForImageAdapter(prompt: string, adapter: string, imageCount: number): string {
  if (imageCount < 1 || (adapter !== 'volcengine_image' && adapter !== 'minimax_image')) return prompt
  return prompt.replace(/@图片(\d+)/g, (token, raw: string) => {
    const index = Number(raw)
    if (!Number.isInteger(index) || index < 1 || index > imageCount) return token
    return adapter === 'minimax_image' ? `图${index}` : `图${chineseImageOrdinal(index)}`
  })
}
