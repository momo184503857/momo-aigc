<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import type Konva from 'konva'
import { Layer, Line, Rect, Stage, Text, Transformer } from 'vue-konva'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import { useDesignEditStore } from '../stores/designEditStore'
import EditOverlay from './EditOverlay.vue'
import type { Bounds, CanvasElement } from '../types'
import { contains, elementBounds, uid, unionBounds } from '../utils/geometry'
import ElementNode from './ElementNode.vue'
import { measureTextHeight, measureTextWidth, normalizePoints, TEXT_FONT_FAMILY } from './measure'
import { readPalette, type CanvasPalette } from './palette'
import { CONTENT, OVERLAY } from './contentColors'
import { computeSnap, type SnapGuide } from './snap'

/**
 * 无限画布舞台：滚轮平移、Ctrl/⌘+滚轮或触控板捏合缩放、空格/中键/抓手平移、框选、
 * 多选拖动（带吸附参考线，画板连同其内元素一起移动）、Transformer 缩放旋转、绘制工具与文字编辑。
 */

const MIN_SCALE = 0.05
const MAX_SCALE = 8
const SNAP_PX = 6

const store = useDesignCanvasStore()
const edit = useDesignEditStore()

const container = ref<HTMLDivElement | null>(null)
const stageRef = ref<{ getStage(): Konva.Stage } | null>(null)
const transformerRef = ref<{ getNode(): Konva.Transformer } | null>(null)
const size = ref({ width: 800, height: 600 })
const palette = shallowRef<CanvasPalette>(readPalette(null))

useResizeObserver(container, (entries) => {
  const rect = entries[0].contentRect
  size.value = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
})

const scale = computed(() => store.viewport.scale)
const spacePressed = ref(false)

type Interaction =
  | { kind: 'pan'; startX: number; startY: number; vx: number; vy: number }
  | { kind: 'marquee'; start: { x: number; y: number }; current: { x: number; y: number }; additive: boolean }
  | { kind: 'draw'; start: { x: number; y: number }; current: { x: number; y: number }; points: number[] }
  | { kind: 'brush'; points: number[]; width: number }
const interaction = shallowRef<Interaction | null>(null)
const guides = ref<SnapGuide[]>([])

const isPanTool = computed(() => store.tool === 'hand' || spacePressed.value)
const elementsDraggable = computed(() => store.tool === 'select' && !edit.mode && !spacePressed.value && interaction.value?.kind !== 'pan')

const cursor = computed(() => {
  if (interaction.value?.kind === 'pan') return 'grabbing'
  if (isPanTool.value) return 'grab'
  if (edit.mode === 'erase' || edit.mode === 'mark') return 'crosshair'
  if (edit.mode) return 'default'
  if (store.tool === 'text') return 'text'
  if (store.tool !== 'select') return 'crosshair'
  return 'default'
})

const stageConfig = computed(() => ({
  width: size.value.width,
  height: size.value.height,
  x: store.viewport.x,
  y: store.viewport.y,
  scaleX: store.viewport.scale,
  scaleY: store.viewport.scale,
}))

/** 点阵背景跟随视口；缩得很小时加大步长避免过密 */
const gridStyle = computed(() => {
  let step = 24 * scale.value
  while (step < 12) step *= 4
  return {
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: `${store.viewport.x}px ${store.viewport.y}px`,
    cursor: cursor.value,
  }
})

function stage(): Konva.Stage | null {
  return stageRef.value?.getStage() ?? null
}

function worldPointer(): { x: number; y: number } | null {
  return stage()?.getRelativePointerPosition() ?? null
}

function screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
  const rect = container.value?.getBoundingClientRect()
  const sx = clientX - (rect?.left ?? 0)
  const sy = clientY - (rect?.top ?? 0)
  return { x: (sx - store.viewport.x) / scale.value, y: (sy - store.viewport.y) / scale.value }
}

function worldToScreen(x: number, y: number): { x: number; y: number } {
  return { x: x * scale.value + store.viewport.x, y: y * scale.value + store.viewport.y }
}

function viewportCenter(): { x: number; y: number } {
  return { x: (size.value.width / 2 - store.viewport.x) / scale.value, y: (size.value.height / 2 - store.viewport.y) / scale.value }
}

function visibleWorldBounds(): Bounds {
  return {
    x: -store.viewport.x / scale.value,
    y: -store.viewport.y / scale.value,
    width: size.value.width / scale.value,
    height: size.value.height / scale.value,
  }
}

// ── 缩放 ──

function zoomAt(nextScale: number, anchor = { x: size.value.width / 2, y: size.value.height / 2 }) {
  const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale))
  const world = { x: (anchor.x - store.viewport.x) / scale.value, y: (anchor.y - store.viewport.y) / scale.value }
  store.setViewport({ scale: clamped, x: anchor.x - world.x * clamped, y: anchor.y - world.y * clamped })
}

function zoomIn() { zoomAt(scale.value * 1.25) }
function zoomOut() { zoomAt(scale.value / 1.25) }
function zoomTo(value: number) { zoomAt(value) }

/** 适配到指定元素（默认全部可见元素）；最大不超过 100% */
function fitTo(ids?: string[], padding = 80) {
  const list = (ids ? ids.map((id) => store.byId.get(id)) : store.elements).filter((e): e is CanvasElement => !!e && !e.hidden)
  const box = unionBounds(list.map(elementBounds))
  if (!box) { store.setViewport({ x: size.value.width / 2, y: size.value.height / 2, scale: 1 }); return }
  const next = Math.min(1, Math.max(MIN_SCALE, Math.min(
    (size.value.width - padding * 2) / Math.max(box.width, 1),
    (size.value.height - padding * 2) / Math.max(box.height, 1),
  )))
  store.setViewport({
    scale: next,
    x: size.value.width / 2 - (box.x + box.width / 2) * next,
    y: size.value.height / 2 - (box.y + box.height / 2) * next,
  })
}

/** 元素不在视野内时平移过去（不改缩放） */
function revealBounds(box: Bounds) {
  const view = visibleWorldBounds()
  if (contains(view, box)) return
  store.setViewport({
    ...store.viewport,
    x: size.value.width / 2 - (box.x + box.width / 2) * scale.value,
    y: size.value.height / 2 - (box.y + box.height / 2) * scale.value,
  })
}

function onWheel(e: Konva.KonvaEventObject<WheelEvent>) {
  e.evt.preventDefault()
  const evt = e.evt
  if (evt.ctrlKey || evt.metaKey) {
    const pointer = stage()?.getPointerPosition() ?? undefined
    const factor = Math.exp(-evt.deltaY * (evt.deltaMode === 1 ? 0.05 : 0.0025))
    zoomAt(scale.value * factor, pointer)
    return
  }
  const dx = evt.shiftKey && !evt.deltaX ? evt.deltaY : evt.deltaX
  const dy = evt.shiftKey && !evt.deltaX ? 0 : evt.deltaY
  store.setViewport({ ...store.viewport, x: store.viewport.x - dx, y: store.viewport.y - dy })
}

// ── 指针：平移 / 框选 / 绘制 / 点选 ──

function elementIdFromTarget(target: Konva.Node): string | null {
  // 画板标题画在覆盖层上，点击它等同点击画板
  if (target.id().startsWith('label:')) return target.id().slice(6)
  const group = target.findAncestor('.element', true) as Konva.Node | undefined
  return group ? group.id() : null
}

function onPointerDown(e: Konva.KonvaEventObject<PointerEvent>) {
  const evt = e.evt
  if (store.editingTextId) commitTextEdit()
  if (evt.button === 2) return
  if (evt.button === 1 || isPanTool.value) {
    evt.preventDefault()
    interaction.value = { kind: 'pan', startX: evt.clientX, startY: evt.clientY, vx: store.viewport.x, vy: store.viewport.y }
    return
  }
  const pos = worldPointer()
  if (!pos) return

  // 编辑会话：涂抹 / 点选标记；裁剪与扩图框由 EditOverlay 自身处理拖动
  if (edit.mode) {
    const target = edit.target
    const inside = !!target && pos.x >= target.x && pos.x <= target.x + target.width && pos.y >= target.y && pos.y <= target.y + target.height
    if (edit.mode === 'erase' && inside && !edit.busy) {
      interaction.value = { kind: 'brush', points: [pos.x, pos.y], width: edit.brushSize / scale.value }
    } else if (edit.mode === 'mark' && inside && !edit.busy && edit.points.length < 20) {
      edit.points.push(pos)
    }
    return
  }

  if (store.tool === 'text') {
    createTextAt(pos)
    return
  }
  if (store.tool !== 'select') {
    interaction.value = { kind: 'draw', start: pos, current: pos, points: [pos.x, pos.y] }
    return
  }

  const id = elementIdFromTarget(e.target)
  const el = id ? store.byId.get(id) : null
  if (!el || el.locked) {
    interaction.value = { kind: 'marquee', start: pos, current: pos, additive: evt.shiftKey }
    if (!evt.shiftKey) store.clearSelection()
    return
  }
  if (evt.shiftKey) store.select([el.id], true)
  else if (!store.selectedIds.includes(el.id)) store.select([el.id])
}

function onWindowPointerMove(evt: PointerEvent) {
  const current = interaction.value
  if (!current) return
  if (current.kind === 'pan') {
    store.setViewport({ ...store.viewport, x: current.vx + evt.clientX - current.startX, y: current.vy + evt.clientY - current.startY })
    return
  }
  const pos = screenToWorld(evt.clientX, evt.clientY)
  if (current.kind === 'brush') {
    const t = edit.target
    if (!t) return
    // 笔画限制在图片范围内
    const x = Math.min(Math.max(pos.x, t.x), t.x + t.width)
    const y = Math.min(Math.max(pos.y, t.y), t.y + t.height)
    interaction.value = { ...current, points: [...current.points, x, y] }
    return
  }
  if (current.kind === 'marquee') {
    interaction.value = { ...current, current: pos }
  } else {
    const points = store.tool === 'pen' ? [...current.points, pos.x, pos.y] : current.points
    interaction.value = { ...current, current: pos, points }
  }
}

function onWindowPointerUp() {
  const current = interaction.value
  interaction.value = null
  if (!current || current.kind === 'pan') return
  if (current.kind === 'brush') { edit.strokes.push({ points: current.points, width: current.width }); return }
  if (current.kind === 'marquee') finishMarquee(current)
  else finishDraw(current)
}

const marqueeRect = computed(() => {
  const current = interaction.value
  if (current?.kind !== 'marquee') return null
  return rectFrom(current.start, current.current)
})

function rectFrom(a: { x: number; y: number }, b: { x: number; y: number }): Bounds {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

function finishMarquee(current: Extract<Interaction, { kind: 'marquee' }>) {
  const box = rectFrom(current.start, current.current)
  if (box.width * scale.value < 3 && box.height * scale.value < 3) return
  // 完全框住才选中画板，避免在画板内框选时把画板也带上
  const hits = store.elements.filter((el) => {
    if (el.hidden || el.locked) return false
    const b = elementBounds(el)
    if (el.type === 'frame') return contains(box, b)
    return b.x < box.x + box.width && b.x + b.width > box.x && b.y < box.y + box.height && b.y + b.height > box.y
  }).map((el) => el.id)
  store.select(hits, current.additive)
}

// ── 绘制 ──

const SHAPE_FILL = CONTENT.shapeFill

const drawPreview = computed(() => {
  const current = interaction.value
  if (current?.kind !== 'draw') return null
  if (store.tool === 'pen') return { kind: 'line' as const, points: current.points }
  if (store.tool === 'line' || store.tool === 'arrow') {
    return { kind: 'line' as const, points: [current.start.x, current.start.y, current.current.x, current.current.y] }
  }
  return { kind: 'rect' as const, rect: rectFrom(current.start, current.current) }
})

function finishDraw(current: Extract<Interaction, { kind: 'draw' }>) {
  const tool = store.tool
  const dragged = Math.hypot(current.current.x - current.start.x, current.current.y - current.start.y) * scale.value > 4
  const base = { id: uid(), rotation: 0 }
  const fg = palette.value.foreground
  let el: CanvasElement | null = null

  if (tool === 'rect' || tool === 'ellipse' || tool === 'frame') {
    const defaults = tool === 'frame' ? { width: 1080, height: 1080 } : { width: 200, height: 150 }
    const box = dragged ? rectFrom(current.start, current.current) : { x: current.start.x, y: current.start.y, ...defaults }
    el = {
      ...base, type: tool, x: box.x, y: box.y, width: Math.max(4, box.width), height: Math.max(4, box.height),
      name: tool === 'frame' ? nextName('画板') : tool === 'rect' ? '矩形' : '椭圆',
      fill: tool === 'frame' ? CONTENT.frameFill : SHAPE_FILL,
    }
  } else if (tool === 'line' || tool === 'arrow') {
    const end = dragged ? current.current : { x: current.start.x + 200, y: current.start.y }
    const norm = normalizePoints([current.start.x, current.start.y, end.x, end.y])
    el = {
      ...base, type: tool, name: tool === 'line' ? '直线' : '箭头',
      x: norm.offsetX, y: norm.offsetY, width: norm.width, height: norm.height,
      points: norm.points, stroke: fg, strokeWidth: 4,
    }
  } else if (tool === 'pen') {
    if (current.points.length < 4) return
    const norm = normalizePoints(current.points)
    el = {
      ...base, type: 'path', name: '画笔', x: norm.offsetX, y: norm.offsetY,
      width: norm.width, height: norm.height, points: norm.points, stroke: fg, strokeWidth: 4,
    }
  }
  if (!el) return
  if (tool === 'frame') {
    store.checkpoint()
    store.elements.unshift(el)
    store.select([el.id])
    store.markDirty()
  } else {
    store.addElements([el])
  }
  if (tool !== 'pen') store.tool = 'select'
}

function nextName(prefix: string): string {
  const count = store.elements.filter((e) => e.name.startsWith(prefix)).length
  return `${prefix} ${count + 1}`
}

// ── 画板标题（不放在元素 Group 内，避免撑大选框） ──

const frameLabels = computed(() => {
  const fontSize = 12 / scale.value
  return store.elements
    .filter((el) => el.type === 'frame' && !el.hidden)
    .map((el) => ({
      id: `label:${el.id}`, x: el.x, y: el.y, rotation: el.rotation || 0, offsetY: fontSize + 6 / scale.value,
      text: el.name, fontSize, fill: store.selectedIds.includes(el.id) ? palette.value.primary : palette.value.mutedForeground,
    }))
})

// ── 拖动（多选联动 + 画板带子元素 + 吸附） ──

let dragState: {
  nodeId: string
  nodeStart: { x: number; y: number }
  starts: Map<string, { x: number; y: number }>
  box: Bounds
  targets: Bounds[]
} | null = null

function onDragStart(e: Konva.KonvaEventObject<DragEvent>) {
  const node = e.target
  if (!node.hasName('element')) return
  const id = node.id()
  if (!store.selectedIds.includes(id)) store.select([id], e.evt?.shiftKey)
  store.checkpoint()
  const moving = new Set(store.selectedElements.filter((el) => !el.locked).map((el) => el.id))
  moving.add(id)
  // 画板：其范围内、层级在其上的元素随之移动
  for (const frameId of [...moving]) {
    const frame = store.byId.get(frameId)
    if (frame?.type !== 'frame') continue
    const frameIndex = store.elements.indexOf(frame)
    const fb = elementBounds(frame)
    store.elements.forEach((el, index) => {
      if (index > frameIndex && !el.locked && contains(fb, elementBounds(el))) moving.add(el.id)
    })
  }
  const starts = new Map<string, { x: number; y: number }>()
  const movingEls: CanvasElement[] = []
  for (const mid of moving) {
    const el = store.byId.get(mid)
    if (!el) continue
    starts.set(mid, { x: el.x, y: el.y })
    movingEls.push(el)
  }
  const view = visibleWorldBounds()
  dragState = {
    nodeId: id,
    nodeStart: { x: node.x(), y: node.y() },
    starts,
    box: unionBounds(movingEls.map(elementBounds))!,
    targets: store.elements
      .filter((el) => !moving.has(el.id) && !el.hidden)
      .map(elementBounds)
      .filter((b) => b.x < view.x + view.width && b.x + b.width > view.x && b.y < view.y + view.height && b.y + b.height > view.y),
  }
}

function onDragMove(e: Konva.KonvaEventObject<DragEvent>) {
  const node = e.target
  if (!dragState || node.id() !== dragState.nodeId) return
  let dx = node.x() - dragState.nodeStart.x
  let dy = node.y() - dragState.nodeStart.y
  if (!e.evt?.altKey) {
    const snap = computeSnap({ ...dragState.box, x: dragState.box.x + dx, y: dragState.box.y + dy }, dragState.targets, SNAP_PX / scale.value)
    dx += snap.dx
    dy += snap.dy
    guides.value = snap.guides
    node.position({ x: dragState.nodeStart.x + dx, y: dragState.nodeStart.y + dy })
  }
  for (const [mid, start] of dragState.starts) {
    const el = store.byId.get(mid)
    if (el) { el.x = start.x + dx; el.y = start.y + dy }
  }
}

function onDragEnd(e: Konva.KonvaEventObject<DragEvent>) {
  if (!dragState || e.target.id() !== dragState.nodeId) return
  dragState = null
  guides.value = []
  store.markDirty()
}

// ── Transformer ──

const transformerConfig = computed(() => {
  const list = store.selectedElements.filter((el) => !el.locked)
  const allImages = list.length > 0 && list.every((el) => el.type === 'image' || el.type === 'text')
  const p = palette.value
  return {
    rotateEnabled: true,
    keepRatio: allImages,
    enabledAnchors: allImages
      ? ['top-left', 'top-right', 'bottom-left', 'bottom-right', ...(list.length === 1 && list[0].type === 'text' ? ['middle-left', 'middle-right'] : [])]
      : ['top-left', 'top-center', 'top-right', 'middle-right', 'middle-left', 'bottom-left', 'bottom-center', 'bottom-right'],
    anchorSize: 9,
    anchorCornerRadius: 2,
    anchorStroke: p.primary,
    anchorFill: OVERLAY.handleFill,
    borderStroke: p.primary,
    borderStrokeWidth: 1.5,
    rotateAnchorOffset: 24,
    rotationSnaps: [0, 45, 90, 135, 180, 225, 270, 315],
    rotationSnapTolerance: 4,
    ignoreStroke: true,
    flipEnabled: false,
    boundBoxFunc: (oldBox: { width: number; height: number }, newBox: { width: number; height: number }) =>
      Math.abs(newBox.width) < 8 || Math.abs(newBox.height) < 8 ? oldBox : newBox,
  }
})

function syncTransformer() {
  const tr = transformerRef.value?.getNode()
  const st = stage()
  if (!tr || !st) return
  const ids = new Set(edit.mode ? [] : store.selectedElements.filter((el) => !el.locked && !el.hidden && el.id !== store.editingTextId).map((el) => el.id))
  const nodes = st.find('.element').filter((n) => ids.has(n.id()))
  tr.nodes(nodes)
  tr.forceUpdate()
  tr.getLayer()?.batchDraw()
}

watch(
  () => [store.selectedIds, store.editingTextId, edit.mode, store.selectedElements.map((el) => `${el.x},${el.y},${el.width},${el.height},${el.rotation},${el.locked},${el.fontSize}`)],
  () => nextTick(syncTransformer),
  { deep: true },
)

function onTransformStart() {
  store.checkpoint()
}

function onTransformEnd() {
  const tr = transformerRef.value?.getNode()
  if (!tr) return
  for (const node of tr.nodes()) {
    const el = store.byId.get(node.id())
    if (!el) continue
    const sx = node.scaleX()
    const sy = node.scaleY()
    const patch: Partial<CanvasElement> = { x: node.x(), y: node.y(), rotation: node.rotation() }
    if (el.type === 'text') {
      const cornerScale = Math.abs(sx - sy) < 0.001
      patch.width = Math.max(20, el.width * sx)
      if (cornerScale) patch.fontSize = Math.max(6, Math.round((el.fontSize || 32) * sy * 10) / 10)
      patch.height = measureTextHeight({ ...el, ...patch })
    } else {
      patch.width = Math.max(1, el.width * sx)
      patch.height = Math.max(1, el.height * sy)
      if (el.points) patch.points = el.points.map((v, i) => (i % 2 === 0 ? v * sx : v * sy))
    }
    node.scale({ x: 1, y: 1 })
    Object.assign(el, patch)
  }
  store.markDirty()
  nextTick(syncTransformer)
}

// ── 文字 ──

const textDraft = ref('')
/** 画布内联文字编辑用 contenteditable（与画布文字同位同字号，所见即所得） */
const editorRef = ref<HTMLElement | null>(null)

const editingText = computed(() => (store.editingTextId ? store.byId.get(store.editingTextId) ?? null : null))

const textareaStyle = computed(() => {
  const el = editingText.value
  if (!el) return {}
  const pos = worldToScreen(el.x, el.y)
  const fontSize = (el.fontSize || 32) * scale.value
  return {
    left: `${pos.x}px`,
    top: `${pos.y}px`,
    width: `${Math.max(el.width, measureTextWidth(textDraft.value, el.fontSize || 32, el.fontStyle) + 4) * scale.value}px`,
    minHeight: `${fontSize * 1.25}px`,
    fontSize: `${fontSize}px`,
    lineHeight: 1.25,
    fontWeight: el.fontStyle === 'bold' ? 700 : 400,
    textAlign: el.align || 'left',
    color: el.fill || palette.value.foreground,
    fontFamily: TEXT_FONT_FAMILY,
    transform: `rotate(${el.rotation || 0}deg)`,
  }
})

function createTextAt(pos: { x: number; y: number }) {
  const fontSize = Math.round(32 / Math.max(scale.value, 0.25))
  const el: CanvasElement = {
    id: uid(), type: 'text', name: '文字', x: pos.x, y: pos.y - fontSize * 0.6,
    width: fontSize * 4, height: fontSize * 1.25, rotation: 0, text: '', fontSize, fill: palette.value.foreground,
  }
  store.addElements([el])
  store.tool = 'select'
  startTextEdit(el.id)
}

function startTextEdit(id: string) {
  const el = store.byId.get(id)
  if (!el || el.type !== 'text' || el.locked) return
  textDraft.value = el.text || ''
  store.editingTextId = id
  // 等 mousedown 的默认焦点行为结束后再聚焦，否则文本框刚获得焦点就被夺走而触发提交
  setTimeout(() => {
    const node = editorRef.value
    if (!node) return
    node.textContent = textDraft.value
    node.focus()
    const range = document.createRange()
    range.selectNodeContents(node)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }, 0)
}

function commitTextEdit() {
  const el = editingText.value
  store.editingTextId = null
  if (!el) return
  const text = textDraft.value
  if (!text.trim()) {
    store.removeElements([el.id])
    return
  }
  if (text !== el.text) {
    store.checkpoint()
    const fontSize = el.fontSize || 32
    const width = el.text ? el.width : Math.max(el.width, measureTextWidth(text, fontSize, el.fontStyle) + 4)
    store.updateElement(el.id, { text, width, height: measureTextHeight({ ...el, text, width }) })
  }
}

function onEditorInput(evt: Event) {
  // contenteditable 的 innerText 末尾常带一个换行，去掉以免文字高度多一行
  textDraft.value = (evt.target as HTMLElement).innerText.replace(/\n$/, '')
}

function onTextareaKeydown(evt: KeyboardEvent) {
  if (evt.key === 'Escape' || (evt.key === 'Enter' && (evt.metaKey || evt.ctrlKey))) {
    evt.preventDefault()
    commitTextEdit()
  }
}

function onDblClick(e: Konva.KonvaEventObject<MouseEvent>) {
  const id = elementIdFromTarget(e.target)
  const el = id ? store.byId.get(id) : null
  if (el?.type === 'text') startTextEdit(el.id)
}

/** 右键先确定选中对象；菜单本身由外层 ContextMenu 打开（不能 preventDefault，否则 Reka 不响应） */
function onContextMenu(e: Konva.KonvaEventObject<PointerEvent>) {
  const id = elementIdFromTarget(e.target)
  const el = id ? store.byId.get(id) : null
  if (el && !el.locked && !store.selectedIds.includes(el.id)) store.select([el.id])
  if (!el || el.locked) store.clearSelection()
}

// ── 键盘：空格临时抓手 ──

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

function onKeyDown(evt: KeyboardEvent) {
  if (evt.code === 'Space' && !isTyping(evt.target)) {
    evt.preventDefault()
    spacePressed.value = true
  }
}

function onKeyUp(evt: KeyboardEvent) {
  if (evt.code === 'Space') spacePressed.value = false
}

function refreshPalette() {
  palette.value = readPalette(container.value)
}

let themeObserver: MutationObserver | null = null

onMounted(() => {
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', () => { spacePressed.value = false })
  refreshPalette()
  // 主题切换（class / data-theme 变化）后重新读取颜色
  themeObserver = new MutationObserver(refreshPalette)
  themeObserver.observe(document.documentElement, { attributes: true, subtree: false })
  const themeRoot = container.value?.closest('[data-theme], .dark, [class*="theme"]')
  if (themeRoot) themeObserver.observe(themeRoot, { attributes: true })
  nextTick(syncTransformer)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  themeObserver?.disconnect()
})

defineExpose({
  zoomIn, zoomOut, zoomTo, fitTo, revealBounds, screenToWorld, worldToScreen, viewportCenter,
  visibleWorldBounds, startTextEdit, commitTextEdit, getStage: stage, palette,
})
</script>

<template>
  <div ref="container" class="design-stage" :style="gridStyle">
    <Stage
      ref="stageRef"
      :config="stageConfig"
      @pointerdown="onPointerDown"
      @wheel="onWheel"
      @dragstart="onDragStart"
      @dragmove="onDragMove"
      @dragend="onDragEnd"
      @dblclick="onDblClick"
      @dbltap="onDblClick"
      @contextmenu="onContextMenu"
    >
      <Layer>
        <ElementNode
          v-for="el in store.elements"
          :key="el.id"
          :el="el"
          :scale="scale"
          :draggable="elementsDraggable"
          :editing="el.id === store.editingTextId"
          :palette="palette"
        />
      </Layer>
      <Layer>
        <Text v-for="label in frameLabels" :key="label.id" :config="label" />
        <EditOverlay
          v-if="edit.mode"
          :scale="scale"
          :palette="palette"
          :brush-preview="interaction?.kind === 'brush' ? interaction : null"
        />
        <Transformer
          ref="transformerRef"
          :config="transformerConfig"
          @transformstart="onTransformStart"
          @transformend="onTransformEnd"
        />
        <Line
          v-for="(g, i) in guides"
          :key="`guide-${i}`"
          :config="{
            points: g.orientation === 'v' ? [g.pos, g.from, g.pos, g.to] : [g.from, g.pos, g.to, g.pos],
            stroke: OVERLAY.guide, strokeWidth: 1 / scale, dash: [4 / scale, 3 / scale], listening: false,
          }"
        />
        <Rect
          v-if="marqueeRect"
          :config="{
            ...marqueeRect, fill: palette.primary, opacity: 0.08, listening: false,
          }"
        />
        <Rect
          v-if="marqueeRect"
          :config="{ ...marqueeRect, stroke: palette.primary, strokeWidth: 1 / scale, listening: false }"
        />
        <template v-if="drawPreview">
          <Line
            v-if="drawPreview.kind === 'line'"
            :config="{
              points: drawPreview.points, stroke: palette.foreground, strokeWidth: 4,
              lineCap: 'round', lineJoin: 'round', tension: store.tool === 'pen' ? 0.4 : 0, listening: false,
            }"
          />
          <Rect
            v-else
            :config="{
              ...drawPreview.rect, stroke: palette.primary, strokeWidth: 1 / scale,
              fill: store.tool === 'frame' ? CONTENT.frameFill : SHAPE_FILL,
              cornerRadius: store.tool === 'ellipse' ? Math.min(drawPreview.rect.width, drawPreview.rect.height) / 2 : 0,
              listening: false,
            }"
          />
        </template>
      </Layer>
    </Stage>

    <div
      v-if="editingText"
      ref="editorRef"
      class="design-stage__text-editor"
      :style="textareaStyle"
      contenteditable="plaintext-only"
      role="textbox"
      aria-multiline="true"
      aria-label="编辑文字"
      spellcheck="false"
      @input="onEditorInput"
      @blur="commitTextEdit"
      @keydown.stop="onTextareaKeydown"
    />
  </div>
</template>

<style scoped>
.design-stage {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: var(--background);
  background-image: radial-gradient(circle, color-mix(in srgb, var(--muted-foreground) 28%, transparent) 1px, transparent 1px);
  touch-action: none;
  user-select: none;
}

.design-stage__text-editor {
  position: absolute;
  z-index: 2;
  margin: 0;
  padding: 0;
  border: none;
  outline: 1px dashed var(--primary);
  background: transparent;
  overflow: hidden;
  white-space: pre;
  transform-origin: left top;
  cursor: text;
  user-select: text;
}
</style>
