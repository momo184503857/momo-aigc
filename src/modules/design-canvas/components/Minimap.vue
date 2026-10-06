<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import { elementBounds, unionBounds } from '../utils/geometry'

/** 小地图：全部元素概览 + 当前视野框；点击或拖动跳转 */
const props = defineProps<{ viewWidth: number; viewHeight: number }>()
const store = useDesignCanvasStore()

const W = 180
const H = 120

const view = computed(() => {
  const { x, y, scale } = store.viewport
  return { x: -x / scale, y: -y / scale, width: props.viewWidth / scale, height: props.viewHeight / scale }
})

const items = computed(() => store.elements.filter((e) => !e.hidden).map((e) => ({ id: e.id, type: e.type, ...elementBounds(e) })))

/** 世界坐标 → 小地图坐标的映射（包含全部元素与当前视野，留 8% 边距） */
const frame = computed(() => {
  const box = unionBounds([...items.value, view.value])!
  const pad = Math.max(box.width, box.height) * 0.08
  const world = { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 }
  const k = Math.min(W / world.width, H / world.height)
  return { k, ox: world.x - (W / k - world.width) / 2, oy: world.y - (H / k - world.height) / 2 }
})

function map(b: { x: number; y: number; width: number; height: number }) {
  const { k, ox, oy } = frame.value
  return { x: (b.x - ox) * k, y: (b.y - oy) * k, width: Math.max(1, b.width * k), height: Math.max(1, b.height * k) }
}

const dragging = ref(false)

function panTo(evt: PointerEvent) {
  const svg = evt.currentTarget as SVGSVGElement
  const rect = svg.getBoundingClientRect()
  const { k, ox, oy } = frame.value
  const wx = (evt.clientX - rect.left) / k + ox
  const wy = (evt.clientY - rect.top) / k + oy
  const s = store.viewport.scale
  store.setViewport({ scale: s, x: props.viewWidth / 2 - wx * s, y: props.viewHeight / 2 - wy * s })
}

function onDown(evt: PointerEvent) {
  dragging.value = true
  ;(evt.currentTarget as Element).setPointerCapture(evt.pointerId)
  panTo(evt)
}

function onMove(evt: PointerEvent) {
  if (dragging.value) panTo(evt)
}
</script>

<template>
  <div class="design-minimap ds-panel" aria-label="小地图">
    <svg
      :width="W"
      :height="H"
      role="img"
      aria-label="画布概览，点击跳转"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="dragging = false"
    >
      <rect
        v-for="it in items"
        :key="it.id"
        v-bind="map(it)"
        :class="`design-minimap__el design-minimap__el--${it.type}`"
      />
      <rect v-bind="map(view)" class="design-minimap__view" />
    </svg>
  </div>
</template>

<style scoped>
.design-minimap {
  padding: 6px;
  border-radius: 12px;
  box-shadow: var(--ds-shadow);
  line-height: 0;
}

.design-minimap svg {
  cursor: pointer;
  touch-action: none;
}

.design-minimap__el { fill: color-mix(in srgb, var(--muted-foreground) 30%, transparent); }
.design-minimap__el--image { fill: color-mix(in srgb, var(--muted-foreground) 55%, transparent); }
.design-minimap__el--frame { fill: var(--card); stroke: var(--border); stroke-width: 1; }

.design-minimap__view {
  fill: color-mix(in srgb, var(--primary) 10%, transparent);
  stroke: var(--primary);
  stroke-width: 1.5;
}
</style>
