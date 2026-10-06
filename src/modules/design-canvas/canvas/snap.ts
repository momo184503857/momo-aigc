import type { Bounds } from '../types'

export interface SnapGuide {
  orientation: 'v' | 'h'
  /** 世界坐标：竖线为 x，横线为 y */
  pos: number
  from: number
  to: number
}

export interface SnapResult {
  dx: number
  dy: number
  guides: SnapGuide[]
}

function edges(b: Bounds, axis: 'x' | 'y'): number[] {
  return axis === 'x'
    ? [b.x, b.x + b.width / 2, b.x + b.width]
    : [b.y, b.y + b.height / 2, b.y + b.height]
}

function bestOffset(moving: Bounds, targets: Bounds[], axis: 'x' | 'y', threshold: number) {
  let best: { offset: number; line: number } | null = null
  const mine = edges(moving, axis)
  for (const t of targets) {
    for (const line of edges(t, axis)) {
      for (const own of mine) {
        const offset = line - own
        if (Math.abs(offset) <= threshold && (!best || Math.abs(offset) < Math.abs(best.offset))) best = { offset, line }
      }
    }
  }
  return best
}

/** 拖动时把移动包围盒吸附到其他元素的边缘/中线（阈值为世界坐标） */
export function computeSnap(moving: Bounds, targets: Bounds[], threshold: number): SnapResult {
  const sx = bestOffset(moving, targets, 'x', threshold)
  const sy = bestOffset(moving, targets, 'y', threshold)
  const dx = sx?.offset ?? 0
  const dy = sy?.offset ?? 0
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy }
  const guides: SnapGuide[] = []
  if (sx) {
    const related = targets.filter((t) => edges(t, 'x').some((v) => Math.abs(v - sx.line) < 0.5))
    const ys = [snapped.y, snapped.y + snapped.height, ...related.flatMap((t) => [t.y, t.y + t.height])]
    guides.push({ orientation: 'v', pos: sx.line, from: Math.min(...ys), to: Math.max(...ys) })
  }
  if (sy) {
    const related = targets.filter((t) => edges(t, 'y').some((v) => Math.abs(v - sy.line) < 0.5))
    const xs = [snapped.x, snapped.x + snapped.width, ...related.flatMap((t) => [t.x, t.x + t.width])]
    guides.push({ orientation: 'h', pos: sy.line, from: Math.min(...xs), to: Math.max(...xs) })
  }
  return { dx, dy, guides }
}
