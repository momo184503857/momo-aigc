<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MoveHorizontal } from '@lucide/vue'
import { Button } from '@/components/design-system'

const props = defineProps<{ source: string; corrected: string; scale: number; translate: { x: number; y: number } }>()
const stage = ref<HTMLDivElement>()
const position = ref(50)
const imageStyle = computed(() => ({ transform: `translate(${props.translate.x}px, ${props.translate.y}px) scale(${props.scale})` }))
watch([() => props.source, () => props.corrected], () => { position.value = 50 })
function setPosition(value: number) { position.value = Math.max(0, Math.min(100, value)) }
function movePointer(event: PointerEvent) {
  const bounds = stage.value?.getBoundingClientRect()
  if (bounds?.width) setPosition((event.clientX - bounds.left) / bounds.width * 100)
}
function startDrag(event: PointerEvent) {
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  movePointer(event)
}
function drag(event: PointerEvent) {
  if ((event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) movePointer(event)
}
function keydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 10 : 2
  if (event.key === 'ArrowLeft') setPosition(position.value - step)
  else if (event.key === 'ArrowRight') setPosition(position.value + step)
  else if (event.key === 'Home') setPosition(0)
  else if (event.key === 'End') setPosition(100)
  else return
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div ref="stage" class="red-comparison" role="group" aria-label="去红前后对比">
    <img :src="corrected" alt="去红后的结果图" :style="imageStyle" draggable="false" />
    <div class="red-comparison-before" :style="{ clipPath: `inset(0 ${100 - position}% 0 0)` }">
      <img :src="source" alt="去红前的原始结果图" :style="imageStyle" draggable="false" />
    </div>
    <span class="red-comparison-label before">原图</span>
    <span class="red-comparison-label after">去红结果</span>
    <div class="red-comparison-divider" :style="{ left: `${position}%` }">
      <Button variant="outline" size="icon" class="red-comparison-handle" role="slider" aria-label="拖动去红对比线"
        :aria-valuemin="0" :aria-valuemax="100" :aria-valuenow="Math.round(position)" :aria-valuetext="`原图 ${Math.round(position)}%，去红结果 ${100 - Math.round(position)}%`"
        @pointerdown.stop.prevent="startDrag" @pointermove.stop.prevent="drag" @mousedown.stop @click.stop @keydown="keydown">
        <MoveHorizontal class="size-4" />
      </Button>
    </div>
  </div>
</template>

<style scoped>
.red-comparison,.red-comparison-before { position:absolute; inset:0; overflow:hidden; }
.red-comparison img { position:absolute; inset:0; width:100%; height:100%; max-width:none; max-height:none; object-fit:contain; user-select:none; -webkit-user-drag:none; }
.red-comparison-label { position:absolute; top:var(--ds-space-3); z-index:3; padding:var(--ds-space-1) var(--ds-space-2); background:var(--ds-overlay); color:var(--primary-foreground); border-radius:var(--ds-radius); font-size:var(--ds-font-small); pointer-events:none; }
.red-comparison-label.before { left:var(--ds-space-3); }
.red-comparison-label.after { right:var(--ds-space-3); }
.red-comparison-divider { position:absolute; top:0; bottom:0; z-index:3; width:2px; background:var(--card); box-shadow:0 0 0 1px var(--border); transform:translateX(-1px); pointer-events:none; }
.red-comparison-handle { position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); border-radius:var(--ds-radius-full); background:var(--card); color:var(--foreground); cursor:ew-resize; touch-action:none; pointer-events:auto; }
</style>
