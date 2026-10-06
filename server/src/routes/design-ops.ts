import { Router } from 'express'
import sharp from 'sharp'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { userRateLimit } from '../middleware/userRateLimit.js'
import { diagnosticFetch as fetch } from '../utils/diagnostics.js'
import { isLocalFileUrl, isStoredUrl, readLocalImage, saveImage } from '../utils/storage.js'

/**
 * AI 设计画布的图片预处理（不调用任何 AI，不计费）：
 *
 * POST /api/design/ops/crop          裁剪
 * POST /api/design/ops/pad           扩图前把画布向四周扩展（中性灰填充，供模型补全）
 * POST /api/design/ops/mark-strokes  消除：把涂抹轨迹画成半透明红色标记
 * POST /api/design/ops/mark-points   局部编辑：在指定位置画编号圆点
 * POST /api/design/ops/alpha-key     去背景后处理：从边缘泛洪，把纯色背景变透明（trim=true 时裁掉透明边并返回主体所在区域）
 *
 * 坐标均为原图像素。只处理本站已存储的图片（/api/files 或 OSS），结果另存为新文件返回 URL。
 */

export const designOpsRouter = Router()
designOpsRouter.use(authMiddleware)
designOpsRouter.use(userRateLimit('design-ops', 60))

const MAX_SOURCE_BYTES = 30 * 1024 * 1024
const MAX_PIXELS = 64_000_000
const MAX_OUTPUT_EDGE = 4096
export const PAD_COLOR = '#808080'

class OpError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

async function loadSource(url: unknown): Promise<Buffer> {
  if (typeof url !== 'string' || !url) throw new OpError('缺少图片地址')
  if (isLocalFileUrl(url)) {
    const img = await readLocalImage(url)
    if (!img) throw new OpError('图片不存在或已失效', 404)
    return img.buffer
  }
  if (!isStoredUrl(url)) throw new OpError('仅支持处理本站存储的图片')
  const resp = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!resp.ok) throw new OpError(`读取图片失败（HTTP ${resp.status}）`, 502)
  const buffer = Buffer.from(await resp.arrayBuffer())
  if (buffer.length > MAX_SOURCE_BYTES) throw new OpError('图片过大')
  return buffer
}

function open(buffer: Buffer) {
  return sharp(buffer, { limitInputPixels: MAX_PIXELS, animated: false, pages: 1 }).rotate()
}

async function save(req: AuthRequest, buffer: Buffer) {
  const meta = await sharp(buffer).metadata()
  const stored = await saveImage({ scope: 'inputs', userId: req.user!.userId, buffer, mimeType: 'image/png', ext: 'png' })
  return { url: stored.url, width: meta.width ?? 0, height: meta.height ?? 0 }
}

function int(v: unknown, fallback = 0): number {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? n : fallback
}

function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]!))
}

/** 统一错误处理：预处理失败只影响本次编辑 */
function handler(fn: (req: AuthRequest) => Promise<unknown>) {
  return async (req: AuthRequest, res: any) => {
    try {
      res.json({ success: true, data: await fn(req) })
    } catch (err: any) {
      const status = err instanceof OpError ? err.status : 500
      if (status >= 500) console.error('[design-ops]', req.path, err?.message || err)
      res.status(status).json({ success: false, error: err?.message || '图片处理失败' })
    }
  }
}

designOpsRouter.post('/crop', handler(async (req) => {
  const { url, x, y, width, height } = req.body || {}
  const img = open(await loadSource(url))
  const meta = await img.metadata()
  const W = meta.width ?? 0
  const H = meta.height ?? 0
  const left = Math.max(0, Math.min(W - 1, int(x)))
  const top = Math.max(0, Math.min(H - 1, int(y)))
  const w = Math.max(1, Math.min(W - left, int(width)))
  const h = Math.max(1, Math.min(H - top, int(height)))
  return save(req, await img.extract({ left, top, width: w, height: h }).png().toBuffer())
}))

designOpsRouter.post('/pad', handler(async (req) => {
  const { url } = req.body || {}
  const source = await open(await loadSource(url)).png().toBuffer()
  const meta = await sharp(source).metadata()
  const pad = (k: string) => Math.max(0, int(req.body?.[k]))
  let [top, right, bottom, left] = [pad('top'), pad('right'), pad('bottom'), pad('left')]
  if (top + right + bottom + left === 0) throw new OpError('请先拖动边框确定扩展范围')
  // 结果超出上限时整体等比缩小（原图与留白同比缩放）
  const totalW = (meta.width ?? 0) + left + right
  const totalH = (meta.height ?? 0) + top + bottom
  const scale = Math.min(1, MAX_OUTPUT_EDGE / Math.max(totalW, totalH))
  let base = source
  if (scale < 1) {
    base = await sharp(source).resize(Math.round((meta.width ?? 0) * scale), Math.round((meta.height ?? 0) * scale)).png().toBuffer();
    [top, right, bottom, left] = [top, right, bottom, left].map((v) => Math.round(v * scale))
  }
  const out = await sharp(base).flatten({ background: '#ffffff' })
    .extend({ top, right, bottom, left, background: PAD_COLOR }).png().toBuffer()
  return save(req, out)
}))

designOpsRouter.post('/mark-strokes', handler(async (req) => {
  const { url, strokes } = req.body || {}
  if (!Array.isArray(strokes) || strokes.length === 0) throw new OpError('请先涂抹要消除的区域')
  const source = await open(await loadSource(url)).png().toBuffer()
  const meta = await sharp(source).metadata()
  const paths = strokes.slice(0, 200).map((s: any) => {
    const pts = (Array.isArray(s?.points) ? s.points : []).slice(0, 4000).map((v: unknown) => int(v))
    if (pts.length < 2) return ''
    const d = pts.reduce((acc: string, v: number, i: number) => acc + (i % 2 === 0 ? `${i === 0 ? 'M' : ' L'}${v}` : ` ${v}`), '')
    const width = Math.max(2, Math.min(800, int(s.width, 40)))
    // 单点也要可见：加一个零长度线段配合 round cap
    return `<path d="${d}${pts.length === 2 ? ` L${pts[0] + 0.1} ${pts[1]}` : ''}" stroke-width="${width}"/>`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">
    <g fill="none" stroke="rgb(255,0,0)" stroke-opacity="0.6" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`
  return save(req, await sharp(source).composite([{ input: Buffer.from(svg) }]).png().toBuffer())
}))

designOpsRouter.post('/mark-points', handler(async (req) => {
  const { url, points } = req.body || {}
  if (!Array.isArray(points) || points.length === 0) throw new OpError('请先在图片上点选要修改的位置')
  const source = await open(await loadSource(url)).png().toBuffer()
  const meta = await sharp(source).metadata()
  const r = Math.max(14, Math.round(Math.min(meta.width ?? 0, meta.height ?? 0) * 0.028))
  const marks = points.slice(0, 20).map((p: any, i: number) => {
    const x = int(p?.x)
    const y = int(p?.y)
    const label = escapeXml(String(p?.label ?? i + 1).slice(0, 3))
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="rgb(255,0,0)" stroke="#fff" stroke-width="${Math.max(2, r / 6)}"/>`
      + `<text x="${x}" y="${y}" dy="0.35em" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${Math.round(r * 1.1)}" fill="#fff">${label}</text>`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">${marks}</svg>`
  return save(req, await sharp(source).composite([{ input: Buffer.from(svg) }]).png().toBuffer())
}))

designOpsRouter.post('/alpha-key', handler(async (req) => {
  const { url } = req.body || {}
  const tolerance = Math.max(8, Math.min(120, int(req.body?.tolerance, 48)))
  const { data, info } = await open(await loadSource(url)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width: W, height: H } = info
  const px = (i: number) => i * 4

  // 背景色取四边像素的中位数（模型给的“纯白”常有偏色）
  const border: number[][] = []
  for (let x = 0; x < W; x += Math.max(1, Math.floor(W / 200))) border.push([x, 0], [x, H - 1])
  for (let y = 0; y < H; y += Math.max(1, Math.floor(H / 200))) border.push([0, y], [W - 1, y])
  const channel = (c: number) => border.map(([x, y]) => data[px(y * W + x) + c]).sort((a, b) => a - b)[Math.floor(border.length / 2)]
  const key = [channel(0), channel(1), channel(2)]
  const dist = (i: number) => Math.abs(data[px(i)] - key[0]) + Math.abs(data[px(i) + 1] - key[1]) + Math.abs(data[px(i) + 2] - key[2])

  // 从边缘泛洪：只去掉与边缘连通的背景，主体内部同色区域保留
  const bg = new Uint8Array(W * H)
  const stack: number[] = []
  const seed = (i: number) => { if (!bg[i] && dist(i) <= tolerance) { bg[i] = 1; stack.push(i) } }
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x) }
  for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1) }
  while (stack.length) {
    const i = stack.pop()!
    const x = i % W
    if (x > 0) seed(i - 1)
    if (x < W - 1) seed(i + 1)
    if (i >= W) seed(i - W)
    if (i < W * (H - 1)) seed(i + W)
  }
  let removed = 0
  for (let i = 0; i < W * H; i++) {
    if (bg[i]) { data[px(i) + 3] = 0; removed++; continue }
    // 边缘羽化：紧邻背景且颜色接近背景的像素做半透明
    const x = i % W
    const nearBg = (x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (i >= W && bg[i - W]) || (i < W * (H - 1) && bg[i + W])
    if (nearBg) data[px(i) + 3] = Math.min(255, Math.round((dist(i) / (tolerance * 2)) * 255))
  }
  if (removed === 0) throw new OpError('没有识别到可去除的纯色背景')
  const keyed = sharp(data, { raw: { width: W, height: H, channels: 4 } }).png()
  if (req.body?.trim) {
    // 裁掉透明边，返回主体在原图中的相对区域，供前端按识图位置对齐
    const { data: trimmed, info: t } = await keyed.toBuffer({ resolveWithObject: true }).then((r) =>
      sharp(r.data).trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true }))
    const left = -(t.trimOffsetLeft ?? 0)
    const top = -(t.trimOffsetTop ?? 0)
    return {
      ...(await save(req, trimmed)), removedRatio: removed / (W * H),
      region: [left / W, top / H, t.width / W, t.height / H],
    }
  }
  return { ...(await save(req, await keyed.toBuffer())), removedRatio: removed / (W * H) }
}))
