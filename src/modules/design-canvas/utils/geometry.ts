import type { Bounds, CanvasElement } from '../types'

export function uid(prefix = 'el'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

/** 元素的轴对齐包围盒（考虑旋转，绕左上角旋转与 Konva 一致） */
export function elementBounds(el: CanvasElement): Bounds {
  if (!el.rotation) return { x: el.x, y: el.y, width: el.width, height: el.height }
  const rad = (el.rotation * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const corners = [[0, 0], [el.width, 0], [el.width, el.height], [0, el.height]].map(([px, py]) => ({
    x: el.x + px * cos - py * sin,
    y: el.y + px * sin + py * cos,
  }))
  const xs = corners.map((c) => c.x)
  const ys = corners.map((c) => c.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY }
}

export function unionBounds(list: Bounds[]): Bounds | null {
  if (list.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const b of list) {
    minX = Math.min(minX, b.x)
    minY = Math.min(minY, b.y)
    maxX = Math.max(maxX, b.x + b.width)
    maxY = Math.max(maxY, b.y + b.height)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

export function intersects(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

export function contains(outer: Bounds, inner: Bounds): boolean {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
}

/** 把 'w:h' 比例换算成限定长边的尺寸 */
export function sizeFromRatio(ratio: string | undefined, longEdge = 512): { width: number; height: number } {
  const [w, h] = String(ratio || '1:1').split(':').map(Number)
  if (!w || !h) return { width: longEdge, height: longEdge }
  return w >= h
    ? { width: longEdge, height: Math.round((longEdge * h) / w) }
    : { width: Math.round((longEdge * w) / h), height: longEdge }
}

/** 图片放入画布时的展示尺寸：长边不超过 maxEdge，保持比例 */
export function fitSize(width: number, height: number, maxEdge = 640): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * 在 anchor 右侧寻找一块不与已有元素重叠的空位，放下 count 个尺寸为 size 的元素（横向一行）。
 * 生成结果、编辑派生图都用它排版。
 */
export function findFreeSlots(
  elements: CanvasElement[],
  anchor: Bounds,
  size: { width: number; height: number },
  count: number,
  gap = 32,
): Array<{ x: number; y: number }> {
  const occupied = elements.filter((e) => !e.hidden).map(elementBounds)
  const rowWidth = count * size.width + (count - 1) * gap
  let x = anchor.x + anchor.width + gap * 2
  let y = anchor.y
  for (let attempt = 0; attempt < 200; attempt++) {
    const row: Bounds = { x, y, width: rowWidth, height: size.height }
    const hit = occupied.find((b) => intersects(row, { x: b.x - gap / 2, y: b.y - gap / 2, width: b.width + gap, height: b.height + gap }))
    if (!hit) break
    // 先尝试移到障碍物右侧；行太远时换到下一行
    if (hit.x + hit.width + gap - anchor.x < 4000) x = hit.x + hit.width + gap
    else { x = anchor.x + anchor.width + gap * 2; y = Math.max(y, hit.y + hit.height) + gap }
  }
  return Array.from({ length: count }, (_, i) => ({ x: x + i * (size.width + gap), y }))
}
