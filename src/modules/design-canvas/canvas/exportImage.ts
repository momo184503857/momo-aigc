import Konva from 'konva'
import type { Bounds, CanvasElement } from '../types'
import { elementBounds, intersects, unionBounds } from '../utils/geometry'
import { canvasImageSrc } from '../utils/imageSource'
import { loadCanvasImage } from './imageCache'
import { TEXT_FONT_FAMILY } from './measure'
import { CONTENT } from './contentColors'

/**
 * 离屏导出：用原图（非缩略图）重新绘制指定区域，返回 PNG Blob。
 * 与屏幕渲染（ElementNode）保持同样的几何约定：Group 承载位置/旋转，内部按 width/height 绘制。
 */

async function buildNode(el: CanvasElement): Promise<Konva.Group | null> {
  const group = new Konva.Group({ x: el.x, y: el.y, rotation: el.rotation || 0, opacity: el.opacity ?? 1 })
  switch (el.type) {
    case 'image': {
      if (!el.src || el.meta?.status) return null
      const image = await loadCanvasImage(canvasImageSrc(el.src)).catch(() => null)
      if (!image) return null
      group.add(new Konva.Image({ image, width: el.width, height: el.height }))
      break
    }
    case 'text':
      group.add(new Konva.Text({
        text: el.text || '', width: el.width, fontSize: el.fontSize || 32, fontStyle: el.fontStyle || 'normal',
        align: el.align || 'left', fill: el.fill || CONTENT.ink, lineHeight: 1.25, fontFamily: TEXT_FONT_FAMILY,
      }))
      break
    case 'rect':
      group.add(new Konva.Rect({
        width: el.width, height: el.height, cornerRadius: el.cornerRadius ?? 0,
        fill: el.fill, stroke: el.stroke, strokeWidth: el.strokeWidth ?? 0,
      }))
      break
    case 'ellipse':
      group.add(new Konva.Ellipse({
        x: el.width / 2, y: el.height / 2, radiusX: el.width / 2, radiusY: el.height / 2,
        fill: el.fill, stroke: el.stroke, strokeWidth: el.strokeWidth ?? 0,
      }))
      break
    case 'line':
    case 'path':
      group.add(new Konva.Line({
        points: el.points || [], stroke: el.stroke || CONTENT.ink, strokeWidth: el.strokeWidth ?? 4,
        lineCap: 'round', lineJoin: 'round', tension: el.type === 'path' ? 0.4 : 0,
      }))
      break
    case 'arrow': {
      const w = el.strokeWidth ?? 4
      group.add(new Konva.Arrow({
        points: el.points || [], stroke: el.stroke || CONTENT.ink, fill: el.stroke || CONTENT.ink,
        strokeWidth: w, pointerLength: 6 + w * 2, pointerWidth: 6 + w * 2, lineCap: 'round',
      }))
      break
    }
    case 'frame':
      group.add(new Konva.Rect({ width: el.width, height: el.height, fill: el.fill || CONTENT.frameFill }))
      break
  }
  return group
}

export async function renderRegion(
  elements: CanvasElement[],
  region: Bounds,
  options: { pixelRatio?: number; background?: string } = {},
): Promise<Blob> {
  const pixelRatio = options.pixelRatio ?? 2
  const holder = document.createElement('div')
  const stage = new Konva.Stage({ container: holder, width: Math.ceil(region.width), height: Math.ceil(region.height) })
  const layer = new Konva.Layer({ x: -region.x, y: -region.y })
  stage.add(layer)
  try {
    if (options.background) {
      layer.add(new Konva.Rect({ ...region, fill: options.background }))
    }
    const visible = elements.filter((el) => !el.hidden && intersects(elementBounds(el), region))
    const nodes = await Promise.all(visible.map(buildNode))
    nodes.forEach((node) => { if (node) layer.add(node) })
    layer.draw()
    const blob = await stage.toBlob({ pixelRatio, mimeType: 'image/png' }) as Blob | null
    if (!blob) throw new Error('导出失败')
    return blob
  } finally {
    stage.destroy()
  }
}

/** 导出选中元素：选中单个画板时导出画板范围（含其上元素），否则导出选中元素的包围盒 */
export async function exportSelection(all: CanvasElement[], selected: CanvasElement[], pixelRatio = 2): Promise<Blob> {
  if (selected.length === 1 && selected[0].type === 'frame') {
    return renderRegion(all.slice(all.indexOf(selected[0])), elementBounds(selected[0]), { pixelRatio })
  }
  const region = unionBounds(selected.map(elementBounds))
  if (!region) throw new Error('没有可导出的内容')
  return renderRegion(selected, region, { pixelRatio })
}

/** 单张图片直接下载原文件（不经重绘，保持原画质） */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function fetchImageBlob(src: string): Promise<Blob> {
  const resp = await fetch(canvasImageSrc(src))
  if (!resp.ok) throw new Error(`下载失败（HTTP ${resp.status}）`)
  return resp.blob()
}
