// Canvas preprocessing also uses the same storage module; it must not call server-side OSS operations.
import { imageTransfer } from './imageTransfer'
import { desktopFetch } from './bridge'
import type { OpResult } from '../../src/modules/design-canvas/services/designOpsApi'

async function open(url: string) {
  const response = await desktopFetch(url)
  if (!response.ok) throw new Error('图片读取失败')
  const bitmap = await createImageBitmap(await response.blob())
  if (bitmap.width * bitmap.height > 40_000_000) { bitmap.close(); throw new Error('图片像素过大，请缩小后重试') }
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width; canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0); bitmap.close()
  return { canvas, context }
}
async function save(canvas: HTMLCanvasElement): Promise<OpResult> {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片导出失败')), 'image/png'))
  const stored = await imageTransfer.save(new File([blob], 'canvas.png', { type: 'image/png' }), 'inputs')
  return { url: stored.publicUrl, width: canvas.width, height: canvas.height }
}
function surface(width: number, height: number) {
  if (width < 1 || height < 1 || width * height > 40_000_000) throw new Error('图片尺寸无效或过大')
  const canvas = document.createElement('canvas'); canvas.width = Math.round(width); canvas.height = Math.round(height)
  return { canvas, context: canvas.getContext('2d')! }
}
export const designOpsApi = {
  async crop(url: string, box: { x: number; y: number; width: number; height: number }) {
    const source = await open(url)
    const left = Math.max(0, Math.min(source.canvas.width - 1, Math.round(box.x)))
    const top = Math.max(0, Math.min(source.canvas.height - 1, Math.round(box.y)))
    const width = Math.min(source.canvas.width - left, Math.round(box.width)), height = Math.min(source.canvas.height - top, Math.round(box.height))
    const out = surface(width, height)
    out.context.drawImage(source.canvas, left, top, width, height, 0, 0, width, height)
    return save(out.canvas)
  },
  async pad(url: string, pad: { top: number; right: number; bottom: number; left: number }) {
    const source = await open(url)
    const top = Math.max(0, Math.round(pad.top)), right = Math.max(0, Math.round(pad.right))
    const bottom = Math.max(0, Math.round(pad.bottom)), left = Math.max(0, Math.round(pad.left))
    const out = surface(source.canvas.width + left + right, source.canvas.height + top + bottom)
    out.context.fillStyle = '#fff'; out.context.fillRect(0, 0, out.canvas.width, out.canvas.height)
    out.context.drawImage(source.canvas, left, top)
    return save(out.canvas)
  },
  async markStrokes(url: string, strokes: Array<{ points: number[]; width: number }>) {
    const { canvas, context } = await open(url)
    context.strokeStyle = '#ff0000'; context.lineCap = 'round'; context.lineJoin = 'round'
    for (const stroke of strokes) {
      context.lineWidth = Math.max(1, stroke.width); context.beginPath()
      for (let i = 0; i < stroke.points.length; i += 2) {
        if (!i) context.moveTo(stroke.points[i]!, stroke.points[i + 1]!)
        else context.lineTo(stroke.points[i]!, stroke.points[i + 1]!)
      }
      context.stroke()
    }
    return save(canvas)
  },
  async markPoints(url: string, points: Array<{ x: number; y: number; label?: string }>) {
    const { canvas, context } = await open(url)
    const radius = Math.max(6, Math.min(canvas.width, canvas.height) / 80)
    for (const point of points) {
      context.beginPath(); context.arc(point.x, point.y, radius, 0, Math.PI * 2)
      context.fillStyle = '#ff0000'; context.fill(); context.strokeStyle = '#fff'; context.lineWidth = 2; context.stroke()
    }
    return save(canvas)
  },
  async alphaKey(url: string, tolerance = 48, trim = false): Promise<OpResult> {
    const { canvas, context } = await open(url)
    const W = canvas.width, H = canvas.height
    const image = context.getImageData(0, 0, W, H), data = image.data
    tolerance = Math.max(8, Math.min(120, tolerance))
    const border: number[] = []
    for (let x = 0; x < W; x += Math.max(1, Math.floor(W / 200))) border.push(x, (H - 1) * W + x)
    for (let y = 0; y < H; y += Math.max(1, Math.floor(H / 200))) border.push(y * W, y * W + W - 1)
    const key = [0, 1, 2].map(c => border.map(i => data[i * 4 + c]!).sort((a, b) => a - b)[Math.floor(border.length / 2)]!)
    const dist = (i: number) => Math.abs(data[i * 4]! - key[0]!) + Math.abs(data[i * 4 + 1]! - key[1]!) + Math.abs(data[i * 4 + 2]! - key[2]!)
    const background = new Uint8Array(W * H), stack: number[] = []
    const seed = (i: number) => { if (!background[i] && dist(i) <= tolerance) { background[i] = 1; stack.push(i) } }
    for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x) }
    for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1) }
    while (stack.length) {
      const i = stack.pop()!, x = i % W
      if (x > 0) seed(i - 1); if (x < W - 1) seed(i + 1)
      if (i >= W) seed(i - W); if (i < W * (H - 1)) seed(i + W)
    }
    let removed = 0, left = W, top = H, right = 0, bottom = 0
    for (let i = 0; i < W * H; i++) {
      if (background[i]) { data[i * 4 + 3] = 0; removed++; continue }
      const x = i % W, y = Math.floor(i / W)
      const near = (x > 0 && background[i - 1]) || (x < W - 1 && background[i + 1]) || (i >= W && background[i - W]) || (i < W * (H - 1) && background[i + W])
      if (near) data[i * 4 + 3] = Math.min(255, Math.round(dist(i) / (tolerance * 2) * 255))
      if (data[i * 4 + 3]) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y) }
    }
    if (!removed || left > right) throw new Error('没有识别到可保留的主体或可去除的纯色背景')
    context.putImageData(image, 0, 0)
    if (trim) {
      const out = surface(right - left + 1, bottom - top + 1)
      out.context.drawImage(canvas, left, top, out.canvas.width, out.canvas.height, 0, 0, out.canvas.width, out.canvas.height)
      return { ...await save(out.canvas), removedRatio: removed / (W * H), region: [left / W, top / H, out.canvas.width / W, out.canvas.height / H] }
    }
    return { ...await save(canvas), removedRatio: removed / (W * H) }
  },
}
