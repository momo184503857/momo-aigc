import Konva from 'konva'
import type { CanvasElement } from '../types'

export const TEXT_FONT_FAMILY = 'system-ui, -apple-system, PingFang SC, Microsoft YaHei, sans-serif'

let probe: Konva.Text | null = null

/** 文字元素的实际高度（Konva.Text 按宽度自动换行） */
export function measureTextHeight(el: Pick<CanvasElement, 'text' | 'width' | 'fontSize' | 'fontStyle'>): number {
  probe ??= new Konva.Text({ fontFamily: TEXT_FONT_FAMILY, lineHeight: 1.25 })
  probe.setAttrs({ text: el.text || ' ', width: el.width, fontSize: el.fontSize || 32, fontStyle: el.fontStyle || 'normal' })
  return Math.ceil(probe.height())
}

/** 单行文字自然宽度（新建文字时用） */
let ctx: CanvasRenderingContext2D | null = null

export function measureTextWidth(text: string, fontSize: number, fontStyle = 'normal'): number {
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return fontSize * Math.max(1, text.length)
  ctx.font = `${fontStyle === 'bold' ? 'bold ' : ''}${fontSize}px ${TEXT_FONT_FAMILY}`
  const lines = (text || ' ').split('\n')
  return Math.ceil(Math.max(...lines.map((line) => ctx!.measureText(line || ' ').width)))
}

/** 点序列包围盒，返回归一化到 (0,0) 的点与偏移 */
export function normalizePoints(points: number[]) {
  const xs = points.filter((_, i) => i % 2 === 0)
  const ys = points.filter((_, i) => i % 2 === 1)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  return {
    offsetX: minX,
    offsetY: minY,
    width: Math.max(1, Math.max(...xs) - minX),
    height: Math.max(1, Math.max(...ys) - minY),
    points: points.map((v, i) => (i % 2 === 0 ? v - minX : v - minY)),
  }
}
