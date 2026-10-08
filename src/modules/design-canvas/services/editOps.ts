import { translateError } from '@/utils/errors'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import type { BrushStroke, TextBlock } from '../stores/designEditStore'
import type { ImageAnalysis } from './agentApi'
import { measureTextHeight, measureTextWidth } from '../canvas/measure'
import { PROMPT_COLORS } from '../canvas/contentColors'
import type { Bounds, CanvasElement } from '../types'
import { elementBounds, uid } from '../utils/geometry'
import { readImageSize } from '../utils/imageSource'
import { designOpsApi } from './designOpsApi'
import { startCanvasGeneration, type CanvasGenerationHandle } from './generationRunner'

/**
 * 图片 AI 编辑（Lovart 式工具条）。生图模型均为「参考图 + 指令」编辑模型、无蒙版参数，
 * 因此每种能力 = 服务端预处理输入图（扩边/标记）+ 专用指令 + 统一生图任务（正常计费）。
 * 结果放在原图右侧，原图保留，meta.sourceId 记录来源，便于对比与撤销。
 */

export interface EditContext {
  logicalModelId: number
  resolution: string
  nearestRatio(width: number, height: number): string
  /** 保持比例优先：必要时换到支持该比例的分辨率 */
  bestRatio(width: number, height: number, fixedResolution?: string): { aspectRatio: string; resolution: string }
  fallbackAnchor(): Bounds
  reveal(bounds: Bounds): void
}

export type MockupKind = 'tshirt' | 'phone' | 'box' | 'mug' | 'billboard' | 'tote'

export const MOCKUPS: Array<{ kind: MockupKind; label: string; prompt: string }> = [
  { kind: 'tshirt', label: 'T 恤', prompt: '一件平铺或模特穿着的纯色棉质 T 恤胸前印花' },
  { kind: 'phone', label: '手机屏幕', prompt: '一部放在桌面上的现代智能手机屏幕显示内容' },
  { kind: 'box', label: '包装盒', prompt: '一个立体纸质产品包装盒正面与侧面的印刷图案' },
  { kind: 'mug', label: '马克杯', prompt: '一只白色陶瓷马克杯杯身印花' },
  { kind: 'billboard', label: '户外广告牌', prompt: '城市街头大型户外广告牌画面' },
  { kind: 'tote', label: '帆布袋', prompt: '一只米色帆布托特包袋身印花' },
]

const KEEP = '除上述要求外，画面中的其他内容、主体、构图、文字与风格保持完全不变。'

/** 原图像素尺寸（旧元素可能没记录，现读一次） */
async function naturalSize(el: CanvasElement) {
  if (el.naturalWidth && el.naturalHeight) return { width: el.naturalWidth, height: el.naturalHeight }
  const size = await readImageSize(el.src!)
  useDesignCanvasStore().updateElement(el.id, { naturalWidth: size.width, naturalHeight: size.height })
  return size
}

function assertEditable(el: CanvasElement | null | undefined): asserts el is CanvasElement & { src: string } {
  if (!el?.src || el.meta?.status) throw new Error('请选择一张已生成完成的图片')
  if (Math.abs(el.rotation || 0) > 0.5) throw new Error('请先把图片旋转角度归零再编辑')
}

function generate(el: CanvasElement, ctx: EditContext, opts: {
  prompt: string
  userPrompt?: string
  refUrl: string
  op: string
  label: string
  aspectRatio?: string
  resolution?: string
  displaySize?: { width: number; height: number }
}): CanvasGenerationHandle {
  const size = opts.displaySize ?? { width: el.width, height: el.height }
  const fit = ctx.bestRatio(size.width, size.height, opts.resolution)
  const handle = startCanvasGeneration({
    prompt: opts.prompt,
    userPrompt: opts.userPrompt,
    logicalModelId: ctx.logicalModelId,
    aspectRatio: opts.aspectRatio ?? fit.aspectRatio,
    resolution: opts.aspectRatio ? (opts.resolution ?? ctx.resolution) : fit.resolution,
    count: 1,
    refUrls: [opts.refUrl],
    anchor: elementBounds(el),
    longEdge: Math.max(size.width, size.height),
    op: opts.op,
    sourceId: el.id,
    label: `${el.name} · ${opts.label}`,
  }, ctx.fallbackAnchor())
  ctx.reveal(handle.bounds)
  return handle
}

/** 返回提交阶段错误（积分不足等），null 表示已开始生成 */
async function submitted(handle: CanvasGenerationHandle): Promise<string | null> {
  return handle.submitted
}

export async function upscale(el: CanvasElement, ctx: EditContext, resolution: string) {
  assertEditable(el)
  return submitted(generate(el, ctx, {
    refUrl: el.src, op: 'upscale', label: `高清 ${resolution}`, resolution,
    prompt: '对参考图进行高清修复与放大：忠实还原原图的全部内容、构图、色彩、文字与细节，提升清晰度与材质细节，去除噪点与压缩痕迹。不得增删或改变任何元素。',
  }))
}

export async function removeBackground(el: CanvasElement, ctx: EditContext) {
  assertEditable(el)
  const handle = generate(el, ctx, {
    refUrl: el.src, op: 'remove-bg', label: '去背景',
    prompt: `把参考图中的主体完整、精确地抠出来，主体的形状、颜色、细节与边缘保持完全不变；去掉所有背景、阴影和其他物体，背景替换为纯白色（${PROMPT_COLORS.pureWhite}）的均匀纯色，不要任何渐变、投影或纹理。`,
  })
  const error = await handle.submitted
  if (error) return error
  // 出图后把纯白背景转成透明（失败则保留白底结果）
  void handle.done.then(async ([result]) => {
    if (result?.status !== 'completed' || !result.url) return
    try {
      const keyed = await designOpsApi.alphaKey(result.url)
      const store = useDesignCanvasStore()
      if (store.byId.get(result.elementId)) store.updateElement(result.elementId, { src: keyed.url })
    } catch { /* 保留白底图 */ }
  })
  return null
}

export async function expand(el: CanvasElement, ctx: EditContext, frame: Bounds, hint: string) {
  assertEditable(el)
  const natural = await naturalSize(el)
  const k = natural.width / el.width
  const pad = {
    left: Math.max(0, Math.round((el.x - frame.x) * k)),
    top: Math.max(0, Math.round((el.y - frame.y) * k)),
    right: Math.max(0, Math.round((frame.x + frame.width - (el.x + el.width)) * k)),
    bottom: Math.max(0, Math.round((frame.y + frame.height - (el.y + el.height)) * k)),
  }
  const padded = await designOpsApi.pad(el.src, pad)
  return submitted(generate(el, ctx, {
    refUrl: padded.url, op: 'expand', label: '扩图',
    displaySize: { width: frame.width, height: frame.height },
    userPrompt: hint.trim(),
    prompt: `参考图中央是原始画面，四周的纯灰色（${PROMPT_COLORS.padGray}）区域是需要向外延展的空白。请无缝延展画面，补全灰色区域，使场景、透视、光线、色调与原画面自然衔接；原始画面部分保持完全不变。结果中不能残留任何灰色区域或拼接痕迹。${hint ? `延展内容要求：${hint}` : ''}`,
  }))
}

export async function erase(el: CanvasElement, ctx: EditContext, strokes: BrushStroke[]) {
  assertEditable(el)
  if (strokes.length === 0) throw new Error('请先涂抹要消除的区域')
  const natural = await naturalSize(el)
  const k = natural.width / el.width
  const marked = await designOpsApi.markStrokes(el.src, strokes.map((s) => ({
    width: Math.round(s.width * k),
    points: s.points.map((v, i) => Math.round((v - (i % 2 === 0 ? el.x : el.y)) * k)),
  })))
  return submitted(generate(el, ctx, {
    refUrl: marked.url, op: 'erase', label: '消除',
    prompt: `移除参考图中被半透明红色涂抹覆盖的物体或内容，并用周围的背景、纹理与光影自然补全该区域，看不出修补痕迹。${KEEP}输出图中不得出现任何红色涂抹标记。`,
  }))
}

export async function markEdit(el: CanvasElement, ctx: EditContext, points: Array<{ x: number; y: number }>, instruction: string) {
  assertEditable(el)
  if (points.length === 0) throw new Error('请先在图片上点选要修改的位置')
  if (!instruction.trim()) throw new Error('请描述要如何修改')
  const natural = await naturalSize(el)
  const k = natural.width / el.width
  const marked = await designOpsApi.markPoints(el.src, points.map((p, i) => ({
    x: Math.round((p.x - el.x) * k), y: Math.round((p.y - el.y) * k), label: String(i + 1),
  })))
  return submitted(generate(el, ctx, {
    refUrl: marked.url, op: 'mark-edit', label: '局部修改',
    userPrompt: instruction.trim(),
    prompt: `参考图中带白色数字的红色圆点标记了需要修改的位置（共 ${points.length} 处）。请按以下要求只修改标记处的内容：${instruction.trim()}。${KEEP}输出图中不得保留任何红色圆点或数字标记。`,
  }))
}

export async function mockup(el: CanvasElement, ctx: EditContext, kind: MockupKind) {
  assertEditable(el)
  const m = MOCKUPS.find((x) => x.kind === kind)!
  return submitted(generate(el, ctx, {
    refUrl: el.src, op: 'mockup', label: `${m.label}样机`,
    displaySize: { width: Math.max(el.width, el.height) * 1.2, height: Math.max(el.width, el.height) * 0.9 },
    prompt: `把参考图中的设计原样应用到${m.prompt}上，生成逼真的商业产品样机照片：设计图案完整、比例正确、贴合材质曲面与透视，带自然的光影与质感，背景简洁干净、摄影棚布光。设计内容本身不得改动。`,
  }))
}

/** 裁剪：原地替换图片（可撤销），不调用 AI */
export async function crop(el: CanvasElement, box: Bounds) {
  assertEditable(el)
  const store = useDesignCanvasStore()
  const natural = await naturalSize(el)
  const k = natural.width / el.width
  const x = Math.max(el.x, box.x)
  const y = Math.max(el.y, box.y)
  const right = Math.min(el.x + el.width, box.x + box.width)
  const bottom = Math.min(el.y + el.height, box.y + box.height)
  if (right - x < 2 || bottom - y < 2) throw new Error('裁剪区域太小')
  const result = await designOpsApi.crop(el.src, {
    x: Math.round((x - el.x) * k), y: Math.round((y - el.y) * k),
    width: Math.round((right - x) * k), height: Math.round((bottom - y) * k),
  })
  store.checkpoint()
  store.updateElement(el.id, {
    src: result.url, naturalWidth: result.width, naturalHeight: result.height,
    x, y, width: right - x, height: bottom - y,
    meta: { ...el.meta, op: 'crop', sourceId: el.meta?.sourceId ?? el.id },
  })
}

export function editErrorMessage(err: unknown): string {
  return err instanceof Error && !('response' in err) ? err.message : translateError(err) || '操作失败'
}

/** 编辑文字：按“原文 → 新文”逐条替换，保持字体风格与排版 */
export async function editText(el: CanvasElement, ctx: EditContext, blocks: TextBlock[]) {
  assertEditable(el)
  const changes = blocks.filter((b) => b.text.trim() && b.next.trim() !== b.text.trim())
  if (changes.length === 0) throw new Error('请至少修改一处文字')
  const list = changes.map((b, i) => `${i + 1}. 「${b.text.trim()}」改为「${b.next.trim()}」`).join('\n')
  return submitted(generate(el, ctx, {
    refUrl: el.src, op: 'edit-text', label: '改文字',
    userPrompt: changes.map(b => b.next.trim()).join('\n'),
    prompt: `只修改参考图中的以下文字：\n${list}\n新文字与原文字保持相同的字体风格、字重、颜色、大小、位置与排版对齐方式，字形清晰无错别字。${KEEP}`,
  }))
}

/**
 * 拆分图层：识图得到文字块与主体后，生成「纯背景」与「透明主体」两张图，
 * 文字转为可编辑文字元素，三者按原图位置叠放成一组，放在原图右侧。
 */
export async function splitLayers(el: CanvasElement, ctx: EditContext, analysis: ImageAnalysis, at: { x: number; y: number }) {
  assertEditable(el)
  const store = useDesignCanvasStore()
  const size = { width: el.width, height: el.height }
  const fit = ctx.bestRatio(el.naturalWidth || el.width, el.naturalHeight || el.height)
  const base = {
    logicalModelId: ctx.logicalModelId,
    aspectRatio: fit.aspectRatio,
    resolution: fit.resolution,
    count: 1,
    refUrls: [el.src],
    at,
    longEdge: Math.max(size.width, size.height),
    sourceId: el.id,
  }
  const textList = analysis.texts.map((t) => `「${t.text}」`).join('、')
  const background = startCanvasGeneration({
    ...base, op: 'layer-bg', label: `${el.name} · 背景`,
    prompt: `去掉参考图中的所有文字${textList ? `（${textList}）` : ''}${analysis.subject ? `以及画面主体（${analysis.subject.name}）` : ''}，只保留背景，并用周围的场景自然补全被移除的区域。构图、视角、光线与色调与原图保持一致，画面中不得出现任何文字。`,
  }, ctx.fallbackAnchor())
  const subject = analysis.subject ? startCanvasGeneration({
    ...base, op: 'layer-subject', label: `${el.name} · ${analysis.subject.name}`,
    prompt: `只保留参考图中的画面主体（${analysis.subject.name}），主体的形状、大小、位置、颜色与细节保持完全不变；去掉所有文字与其他内容，背景替换为纯白色（${PROMPT_COLORS.pureWhite}）均匀纯色，不要阴影与渐变。`,
  }, ctx.fallbackAnchor()) : null

  // 文字转为可编辑元素（按包围盒高度估算字号）
  const texts: CanvasElement[] = analysis.texts.map((t) => {
    const [bx, by, bw, bh] = t.bbox
    // 字号同时受包围盒高度与宽度约束（单行放下），避免竖排/弧形文字被逐字换行
    const boxWidth = Math.max(bw * size.width, 40)
    const textLines = t.text.split('\n')
    const longestLine = textLines.reduce((a, b) => (b.length > a.length ? b : a), '')
    const lines = Math.max(1, textLines.length)
    const byHeight = (bh * size.height * 0.78) / lines
    const byWidth = (boxWidth / Math.max(1, measureTextWidth(longestLine, 100, t.bold ? 'bold' : 'normal'))) * 100
    const fontSize = Math.max(8, Math.round(Math.min(byHeight, byWidth)))
    const text: CanvasElement = {
      id: uid('txt'), type: 'text', name: t.text.slice(0, 12), rotation: 0,
      x: at.x + bx * size.width, y: at.y + by * size.height, width: boxWidth + fontSize * 0.5, height: 0,
      text: t.text, fontSize, fontStyle: t.bold ? 'bold' : 'normal', align: 'center', fill: t.color,
      meta: { op: 'layer-text', sourceId: el.id },
    }
    text.height = measureTextHeight(text)
    return text
  })
  store.addElements(texts, { select: false, record: false })

  const groupId = uid('grp')
  for (const id of [...background.elementIds, ...(subject?.elementIds ?? []), ...texts.map((t) => t.id)]) {
    const item = store.byId.get(id)
    if (item) item.groupId = groupId
  }
  store.markDirty()
  ctx.reveal({ x: at.x, y: at.y, width: size.width, height: size.height })

  const error = (await background.submitted) || (subject ? await subject.submitted : null)
  if (subject) {
    void subject.done.then(async ([result]) => {
      if (result?.status !== 'completed' || !result.url) return
      try {
        const keyed = await designOpsApi.alphaKey(result.url, undefined, true)
        if (!store.byId.get(result.elementId)) return
        // 模型可能改变主体的大小/位置：按识图得到的主体区域放置裁切后的透明主体（等比放入并居中）
        const [sx, sy, sw, sh] = analysis.subject!.bbox
        const box = { x: at.x + sx * size.width, y: at.y + sy * size.height, width: sw * size.width, height: sh * size.height }
        const k = Math.min(box.width / keyed.width, box.height / keyed.height)
        const width = keyed.width * k
        const height = keyed.height * k
        store.updateElement(result.elementId, {
          src: keyed.url, naturalWidth: keyed.width, naturalHeight: keyed.height,
          x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height,
        })
      } catch { /* 保留白底主体 */ }
    })
  }
  return error
}
