import type { HomeDemo } from './homeDemos'

/** Fixed local examples; historical route IDs are intentionally preserved.
 * batch-clothes-swap: one garment + many pose images.
 * batch-pose-swap: one model + many garment images.
 */
export const TOOLBOX_DEMOS: Record<string, HomeDemo> = {
  'placeholder-1': {
    imageUrl: '/home-demos/more-tools-static.webp',
  },
  'remove-red': {
    imageUrl: '/home-demos/remove-red-before.webp',
    hoverImageUrl: '/home-demos/remove-red-after.webp',
    beforeLabel: '偏色原图', afterLabel: '校正效果',
  },
  'batch-clothes-swap': {
    imageUrl: '/home-demos/batch-clothes-swap-before.webp',
    hoverImageUrl: '/home-demos/batch-clothes-swap-after.webp',
    beforeLabel: '衣服与姿势', afterLabel: '批量穿搭',
  },
  'batch-pose-swap': {
    imageUrl: '/home-demos/batch-pose-swap-before.webp',
    hoverImageUrl: '/home-demos/batch-pose-swap-after.webp',
    beforeLabel: '模特与衣服', afterLabel: '批量换装',
  },
  'batch-face-swap': {
    imageUrl: '/home-demos/batch-face-swap-before.webp',
    hoverImageUrl: '/home-demos/batch-face-swap-after.webp',
    beforeLabel: '人脸与照片', afterLabel: '批量换脸',
  },
  'batch-spreadsheet': {
    imageUrl: '/home-demos/batch-spreadsheet-before.webp',
    hoverImageUrl: '/home-demos/batch-spreadsheet-after.webp',
    beforeLabel: '表格输入', afterLabel: '逐行生成',
  },
}
