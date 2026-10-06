<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { Arrow, Ellipse, Group, Image as KImage, Line, Rect, Text } from 'vue-konva'
import type { CanvasElement } from '../types'
import { canvasImageSrc } from '../utils/imageSource'
import { loadCanvasImage } from './imageCache'
import type { CanvasPalette } from './palette'
import { TEXT_FONT_FAMILY } from './measure'

/**
 * 单个画布元素。外层 Group 承载位置/旋转/拖拽（id = 元素 id，供 Transformer 与事件定位），
 * 内部图形按类型绘制，尺寸取 width/height（变换结束时由舞台把 scale 折算回尺寸）。
 */
const props = defineProps<{
  el: CanvasElement
  scale: number
  draggable: boolean
  editing: boolean
  palette: CanvasPalette
}>()

const groupConfig = computed(() => ({
  id: props.el.id,
  name: 'element',
  x: props.el.x,
  y: props.el.y,
  rotation: props.el.rotation || 0,
  opacity: props.el.opacity ?? 1,
  draggable: props.draggable && !props.el.locked,
  visible: !props.el.hidden && !props.editing,
}))

// ── 图片：按屏幕尺寸选缩略图或原图；新图加载完成前保留旧图，避免闪烁 ──
const image = shallowRef<HTMLImageElement | null>(null)
const imageFailed = shallowRef(false)
const displaySrc = computed(() => {
  if (props.el.type !== 'image' || !props.el.src || props.el.meta?.status) return ''
  const screenEdge = Math.max(props.el.width, props.el.height) * props.scale
  return canvasImageSrc(props.el.src, screenEdge < 360)
})
watch(displaySrc, (src) => {
  if (!src) { image.value = null; return }
  imageFailed.value = false
  loadCanvasImage(src)
    .then((img) => { if (displaySrc.value === src) image.value = img })
    .catch(() => { if (displaySrc.value === src) imageFailed.value = true })
}, { immediate: true })

const isPending = computed(() => props.el.meta?.status === 'pending')
const isFailed = computed(() => props.el.meta?.status === 'failed' || imageFailed.value)
const radius = computed(() => Math.min(12, props.el.width / 8, props.el.height / 8))
const labelSize = computed(() => Math.max(11, Math.min(22, 13 / props.scale)))

const statusText = computed(() => {
  if (isPending.value) return '生成中…'
  if (props.el.meta?.status === 'failed') return props.el.meta.error || '生成失败'
  return '图片加载失败'
})
</script>

<template>
  <Group :config="groupConfig">
    <template v-if="el.type === 'image'">
      <KImage
        v-if="image && !isPending && !isFailed"
        :config="{ image, width: el.width, height: el.height, cornerRadius: radius }"
      />
      <template v-else>
        <Rect
          :config="{
            width: el.width, height: el.height, cornerRadius: radius,
            fill: isFailed ? palette.destructiveSoft : palette.muted,
            stroke: isFailed ? palette.destructive : palette.border,
            strokeWidth: 1 / scale, dash: isPending ? [8 / scale, 6 / scale] : undefined,
          }"
        />
        <Text
          :config="{
            width: el.width, height: el.height, padding: 12,
            text: statusText, align: 'center', verticalAlign: 'middle',
            fontSize: labelSize, fill: isFailed ? palette.destructive : palette.mutedForeground,
            listening: false,
          }"
        />
      </template>
    </template>

    <Text
      v-else-if="el.type === 'text'"
      :config="{
        text: el.text || '', width: el.width, fontSize: el.fontSize || 32,
        fontStyle: el.fontStyle || 'normal', align: el.align || 'left',
        fill: el.fill || palette.foreground, lineHeight: 1.25,
        fontFamily: TEXT_FONT_FAMILY,
      }"
    />

    <Rect
      v-else-if="el.type === 'rect'"
      :config="{
        width: el.width, height: el.height, cornerRadius: el.cornerRadius ?? 0,
        fill: el.fill, stroke: el.stroke, strokeWidth: el.strokeWidth ?? 0,
      }"
    />

    <Ellipse
      v-else-if="el.type === 'ellipse'"
      :config="{
        x: el.width / 2, y: el.height / 2, radiusX: el.width / 2, radiusY: el.height / 2,
        fill: el.fill, stroke: el.stroke, strokeWidth: el.strokeWidth ?? 0,
      }"
    />

    <Line
      v-else-if="el.type === 'line' || el.type === 'path'"
      :config="{
        points: el.points || [], stroke: el.stroke || palette.foreground, strokeWidth: el.strokeWidth ?? 4,
        lineCap: 'round', lineJoin: 'round', tension: el.type === 'path' ? 0.4 : 0, hitStrokeWidth: 16,
      }"
    />

    <Arrow
      v-else-if="el.type === 'arrow'"
      :config="{
        points: el.points || [], stroke: el.stroke || palette.foreground, fill: el.stroke || palette.foreground,
        strokeWidth: el.strokeWidth ?? 4, pointerLength: 6 + (el.strokeWidth ?? 4) * 2,
        pointerWidth: 6 + (el.strokeWidth ?? 4) * 2, lineCap: 'round', hitStrokeWidth: 16,
      }"
    />

    <template v-else-if="el.type === 'frame'">
      <Rect
        :config="{
          width: el.width, height: el.height, fill: el.fill || palette.card,
          stroke: palette.border, strokeWidth: 1 / scale,
          shadowColor: 'black', shadowOpacity: 0.06, shadowBlur: 12, shadowOffsetY: 2,
        }"
      />
    </template>
  </Group>
</template>
