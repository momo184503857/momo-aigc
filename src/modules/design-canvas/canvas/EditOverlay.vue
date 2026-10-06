<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type Konva from 'konva'
import { Circle, Group, Line, Rect, Text, Transformer } from 'vue-konva'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import { useDesignEditStore } from '../stores/designEditStore'
import type { Bounds } from '../types'
import type { CanvasPalette } from './palette'
import { OVERLAY } from './contentColors'

/**
 * 编辑会话覆盖层（世界坐标）：
 * - crop：框外压暗，裁剪框可拖动/缩放，限制在图片内
 * - expand：扩展框必须包住原图，框与图之间以灰色预览将被补全的区域
 * - erase：红色半透明涂抹
 * - mark：编号红点
 */
const props = defineProps<{
  scale: number
  palette: CanvasPalette
  brushPreview: { points: number[]; width: number } | null
}>()

const edit = useDesignEditStore()
const canvas = useDesignCanvasStore()
const rectRef = ref<{ getNode(): Konva.Rect } | null>(null)
const trRef = ref<{ getNode(): Konva.Transformer } | null>(null)

const target = computed(() => edit.target)
const frame = computed(() => edit.rect)
const hasFrame = computed(() => edit.mode === 'crop' || edit.mode === 'expand')

/** 世界坐标包围盒 → 舞台绝对坐标（Transformer/拖动约束函数使用绝对坐标） */
function toAbsolute(b: Bounds): Bounds {
  const { x, y, scale } = canvas.viewport
  return { x: b.x * scale + x, y: b.y * scale + y, width: b.width * scale, height: b.height * scale }
}

/** 框与图之间的四条环带（扩图灰色预览 / 裁剪压暗区域） */
function ring(outer: Bounds, inner: Bounds): Bounds[] {
  const top = { x: outer.x, y: outer.y, width: outer.width, height: Math.max(0, inner.y - outer.y) }
  const bottom = { x: outer.x, y: inner.y + inner.height, width: outer.width, height: Math.max(0, outer.y + outer.height - (inner.y + inner.height)) }
  const left = { x: outer.x, y: inner.y, width: Math.max(0, inner.x - outer.x), height: inner.height }
  const right = { x: inner.x + inner.width, y: inner.y, width: Math.max(0, outer.x + outer.width - (inner.x + inner.width)), height: inner.height }
  return [top, bottom, left, right].filter((r) => r.width > 0 && r.height > 0)
}

const shades = computed(() => {
  const t = target.value
  const f = frame.value
  if (!t || !f) return []
  return edit.mode === 'crop' ? ring(t, f) : ring(f, t)
})

const frameConfig = computed(() => ({
  ...frame.value,
  stroke: props.palette.primary,
  strokeWidth: 1.5 / props.scale,
  dash: edit.mode === 'expand' ? [6 / props.scale, 4 / props.scale] : undefined,
  draggable: !edit.busy,
  fillEnabled: true,
  fill: OVERLAY.hitArea,
  dragBoundFunc: (pos: { x: number; y: number }) => clampPosition(pos),
}))

function clampPosition(pos: { x: number; y: number }) {
  const t = target.value
  const f = frame.value
  if (!t || !f) return pos
  const ta = toAbsolute(t)
  const fa = toAbsolute(f)
  if (edit.mode === 'crop') {
    return {
      x: Math.min(Math.max(pos.x, ta.x), ta.x + ta.width - fa.width),
      y: Math.min(Math.max(pos.y, ta.y), ta.y + ta.height - fa.height),
    }
  }
  return {
    x: Math.max(Math.min(pos.x, ta.x), ta.x + ta.width - fa.width),
    y: Math.max(Math.min(pos.y, ta.y), ta.y + ta.height - fa.height),
  }
}

const trConfig = computed(() => ({
  rotateEnabled: false,
  flipEnabled: false,
  keepRatio: false,
  ignoreStroke: true,
  anchorSize: 9,
  anchorCornerRadius: 2,
  anchorStroke: props.palette.primary,
  anchorFill: OVERLAY.handleFill,
  borderEnabled: false,
  boundBoxFunc: (oldBox: Bounds & { rotation: number }, newBox: Bounds & { rotation: number }) => {
    const t = target.value
    if (!t) return newBox
    const ta = toAbsolute(t)
    const eps = 0.5
    if (newBox.width < 16 || newBox.height < 16) return oldBox
    if (edit.mode === 'crop') {
      const inside = newBox.x >= ta.x - eps && newBox.y >= ta.y - eps
        && newBox.x + newBox.width <= ta.x + ta.width + eps && newBox.y + newBox.height <= ta.y + ta.height + eps
      return inside ? newBox : oldBox
    }
    const covers = newBox.x <= ta.x + eps && newBox.y <= ta.y + eps
      && newBox.x + newBox.width >= ta.x + ta.width - eps && newBox.y + newBox.height >= ta.y + ta.height - eps
    // 扩图上限：每边不超过原图尺寸的 2 倍
    const tooBig = newBox.width > ta.width * 5 || newBox.height > ta.height * 5
    return covers && !tooBig ? newBox : oldBox
  },
}))

function readFrame() {
  const node = rectRef.value?.getNode()
  if (!node) return
  const next = {
    x: node.x(), y: node.y(),
    width: Math.max(1, node.width() * node.scaleX()), height: Math.max(1, node.height() * node.scaleY()),
  }
  node.scale({ x: 1, y: 1 })
  edit.rect = next
}

function attach() {
  nextTick(() => {
    const tr = trRef.value?.getNode()
    const node = rectRef.value?.getNode()
    if (!tr) return
    tr.nodes(hasFrame.value && node ? [node] : [])
    tr.getLayer()?.batchDraw()
  })
}

watch(() => [edit.mode, edit.targetId, frame.value?.width, frame.value?.height], attach)
onMounted(attach)

const strokeColor = OVERLAY.eraseStroke
const pinRadius = computed(() => 12 / props.scale)

/** 编辑文字：识别出的文字块位置（世界坐标） */
const textBoxes = computed(() => {
  const t = target.value
  if (edit.mode !== 'text' || !t) return []
  return edit.textBlocks.map((b, i) => ({ i, b })).filter(({ b }) => b.bbox).map(({ i, b }) => {
    const [x, y, w, h] = b.bbox!
    return { i, changed: b.next.trim() !== b.text.trim(), x: t.x + x * t.width, y: t.y + y * t.height, width: w * t.width, height: h * t.height }
  })
})
</script>

<template>
  <Group :config="{ listening: true }">
    <!-- 目标图片描边，提示当前编辑对象 -->
    <Rect
      v-if="target"
      :config="{
        x: target.x, y: target.y, width: target.width, height: target.height,
        stroke: palette.primary, strokeWidth: 2 / scale, listening: false,
      }"
    />

    <Rect
      v-for="(r, i) in shades"
      :key="`shade-${i}`"
      :config="{ ...r, fill: edit.mode === 'crop' ? OVERLAY.cropShade : OVERLAY.expandShade, listening: false }"
    />

    <template v-if="hasFrame && frame">
      <Rect ref="rectRef" :config="frameConfig" @dragmove="readFrame" @dragend="readFrame" @transform="readFrame" @transformend="readFrame" />
      <Transformer ref="trRef" :config="trConfig" />
    </template>

    <template v-if="edit.mode === 'erase'">
      <Line
        v-for="(s, i) in edit.strokes"
        :key="`stroke-${i}`"
        :config="{ points: s.points, stroke: strokeColor, strokeWidth: s.width, lineCap: 'round', lineJoin: 'round', listening: false }"
      />
      <Line
        v-if="brushPreview"
        :config="{ points: brushPreview.points, stroke: strokeColor, strokeWidth: brushPreview.width, lineCap: 'round', lineJoin: 'round', listening: false }"
      />
    </template>

    <template v-if="edit.mode === 'text'">
      <Group v-for="box in textBoxes" :key="`txt-${box.i}`" :config="{ listening: false }">
        <Rect
          :config="{
            x: box.x, y: box.y, width: box.width, height: box.height,
            stroke: box.changed ? palette.primary : OVERLAY.textBox, strokeWidth: 1.5 / scale, dash: [4 / scale, 3 / scale],
            fill: box.changed ? OVERLAY.textBoxChangedFill : OVERLAY.textBoxFill,
          }"
        />
        <Text :config="{ x: box.x, y: box.y - 16 / scale, text: String(box.i + 1), fontSize: 12 / scale, fontStyle: 'bold', fill: box.changed ? palette.primary : OVERLAY.textBox }" />
      </Group>
    </template>

    <template v-if="edit.mode === 'mark'">
      <Group v-for="(p, i) in edit.points" :key="`pin-${i}`" :config="{ x: p.x, y: p.y, listening: false }">
        <Circle :config="{ radius: pinRadius, fill: OVERLAY.pin, stroke: OVERLAY.pinText, strokeWidth: 2 / scale }" />
        <Text
          :config="{
            text: String(i + 1), fontSize: 13 / scale, fontStyle: 'bold', fill: OVERLAY.pinText,
            width: pinRadius * 2, height: pinRadius * 2, offsetX: pinRadius, offsetY: pinRadius,
            align: 'center', verticalAlign: 'middle',
          }"
        />
      </Group>
    </template>
  </Group>
</template>
