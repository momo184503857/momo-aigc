<script setup lang="ts">
import DsThumbnail from '@/components/design-system/composites/DsThumbnail.vue'
import { ref, computed, watch, onUnmounted } from 'vue'
import { Download, WandSparkles, LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/design-system'
import ResultRedCorrectionPanel from './ResultRedCorrectionPanel.vue'
import ResultRedComparison from './ResultRedComparison.vue'
import { useResultRedCorrection } from '@/composables/useResultRedCorrection'
import { downloadUrl, downloadBlob } from '@/utils/download'
import { useUiFeedback } from '@/composables/useUiFeedback'
import type { TaskItem } from './TaskList.vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { useImageRetry } from '@/composables/useImageRetry'
import { liveImageUrls } from '@/utils/visibleImages'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/design-system/primitives/dialog'

const props = defineProps<{
  tasks: TaskItem[]
  modelValue: boolean
  initialIndex?: number
  taskId?: number
  initialResultIndex?: number
  studio?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const { retryOnError } = useImageRetry()

const currentIndex = ref(0)
const activeTaskId = ref<number>(0) // tracks current task by id for keyboard nav
const activeRefIndex = ref(0)
const activeResultIndex = ref(0)

// Zoom/pan state
const refScale = ref(1)
const refTranslate = ref({ x: 0, y: 0 })
const resultScale = ref(1)
const resultTranslate = ref({ x: 0, y: 0 })
const isDragging = ref(false)
const dragStart = ref({ x: 0, y: 0, tx: 0, ty: 0 })
const currentZoomTarget = ref<'ref' | 'result'>('ref')

const currentTask = computed(() => {
  // Resolve by activeTaskId first (kept in sync during keyboard nav),
  // so we always pick up the latest task data even if the tasks array
  // was replaced (e.g. after loadHistory).
  if (activeTaskId.value) {
    const found = props.tasks.find(t => t.id === activeTaskId.value)
    if (found) return found
  }
  if (currentIndex.value >= 0 && currentIndex.value < props.tasks.length) {
    return props.tasks[currentIndex.value]
  }
  return null
})

const refImages = computed(() => liveImageUrls(currentTask.value?.input_image_urls))
const resultImages = computed(() => liveImageUrls(currentTask.value?.result_image_urls))
const sourceResultUrl = computed(() => resultImages.value[activeResultIndex.value] || '')
const correctionVisible = computed(() => props.modelValue)
const {
  panelOpen: redPanelOpen, a: redA, b: redB, busy: redBusy, error: redError,
  resultUrl: correctedUrl, resultBlob: correctedBlob, parametersChanged,
  reset: resetCorrection, process: processCorrection, open: openCorrection,
} = useResultRedCorrection(sourceResultUrl, correctionVisible)
const displayedResultUrl = computed(() => correctedUrl.value || sourceResultUrl.value)
const downloading = ref(false)
const { error: notifyError } = useUiFeedback()
async function downloadCurrentResult() {
  if (!sourceResultUrl.value || downloading.value || redBusy.value) return
  downloading.value = true
  const task = currentTask.value
  const filename = `${task?.task_no || task?.toapis_task_id || `任务${task?.id}`}-${activeResultIndex.value + 1}`
  try {
    if (correctedBlob.value) {
      const extension = correctedBlob.value.type === 'image/jpeg' ? 'jpg' : correctedBlob.value.type === 'image/webp' ? 'webp' : 'png'
      downloadBlob(correctedBlob.value, `${filename}-去红.${extension}`)
    } else await downloadUrl(sourceResultUrl.value, filename)
  } catch (cause) { notifyError(cause instanceof Error ? cause.message : '图片下载失败，请重试') }
  finally { downloading.value = false }
}
function closeCorrectionPanel() { resetCorrection(); redPanelOpen.value = false }
watch(displayedResultUrl, () => { resultScale.value = 1; resultTranslate.value = { x: 0, y: 0 } })
watch(activeTaskId, resetCorrection, { flush: 'sync' })

const modelCatalog = useModelCatalogStore()

function modelDisplayName(modelId: string): string {
  return modelCatalog.displayNameFor(modelId)
}

function open(index?: number) {
  if (index !== undefined && index >= 0 && index < props.tasks.length) {
    currentIndex.value = index
  }
  activeRefIndex.value = 0
  activeResultIndex.value = 0
  refScale.value = 1
  refTranslate.value = { x: 0, y: 0 }
  resultScale.value = 1
  resultTranslate.value = { x: 0, y: 0 }
  emit('update:modelValue', true)
}

function close() {
  emit('update:modelValue', false)
}

function navigateDetail(direction: 'prev' | 'next') {
  if (props.tasks.length === 0) return
  const step = direction === 'next' ? 1 : -1
  let newIdx = currentIndex.value + step
  if (newIdx < 0) newIdx = props.tasks.length - 1
  if (newIdx >= props.tasks.length) newIdx = 0
  currentIndex.value = newIdx
  // Sync activeTaskId so currentTask follows keyboard navigation
  const newTask = props.tasks[newIdx]
  if (newTask?.id) activeTaskId.value = newTask.id
  activeRefIndex.value = 0
  activeResultIndex.value = 0
  refScale.value = 1
  refTranslate.value = { x: 0, y: 0 }
  resultScale.value = 1
  resultTranslate.value = { x: 0, y: 0 }
}

function handleKeydown(e: KeyboardEvent) {
  // Parameter inputs and sliders own their arrow keys.
  if (e.defaultPrevented || (e.target instanceof Element && e.target.closest('input, textarea, [role="slider"], [contenteditable="true"]'))) return
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    navigateDetail('prev')
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    navigateDetail('next')
  }
}

watch(() => props.modelValue, (visible) => {
  if (visible) {
    window.addEventListener('keydown', handleKeydown)
    if (props.initialIndex !== undefined) {
      currentIndex.value = props.initialIndex
    }
    // Initialize activeTaskId from the parent-provided taskId anchor
    activeTaskId.value = props.taskId || 0
    activeRefIndex.value = 0
    activeResultIndex.value = props.initialResultIndex ?? 0
    refScale.value = resultScale.value = 1
    refTranslate.value = { x: 0, y: 0 }
    resultTranslate.value = { x: 0, y: 0 }
  } else {
    window.removeEventListener('keydown', handleKeydown)
    currentIndex.value = 0
    activeTaskId.value = 0
  }
})

// Keep currentIndex in sync when initialIndex changes while dialog is already open
watch(() => props.initialIndex, (idx) => {
  if (props.modelValue && idx !== undefined && idx >= 0 && idx < props.tasks.length) {
    currentIndex.value = idx
    activeRefIndex.value = 0
    activeResultIndex.value = 0
  }
})

// When the tasks array changes (e.g. after loadHistory replaces it during
// generation), the task at currentIndex may have been stale. Force
// reactivity by re-anchoring to the current task's actual data.
watch(() => props.tasks, (tasks) => {
  if (!props.modelValue) return
  // Clamp currentIndex in case the tasks array shrank
  if (currentIndex.value >= tasks.length) {
    currentIndex.value = Math.max(0, tasks.length - 1)
  }
}, { deep: false })

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})

function selectRefImage(i: number) {
  activeRefIndex.value = i
  refScale.value = 1
  refTranslate.value = { x: 0, y: 0 }
}

function selectResultImage(i: number) {
  activeResultIndex.value = i
  resultScale.value = 1
  resultTranslate.value = { x: 0, y: 0 }
}

function handleWheel(e: WheelEvent, target: 'ref' | 'result') {
  e.preventDefault()
  const delta = e.deltaY > 0 ? -0.1 : 0.1
  if (target === 'ref') {
    refScale.value = Math.max(0.2, Math.min(10, refScale.value + delta))
  } else {
    resultScale.value = Math.max(0.2, Math.min(10, resultScale.value + delta))
  }
}

function handleMouseDown(e: MouseEvent, target: 'ref' | 'result') {
  isDragging.value = true
  currentZoomTarget.value = target
  const t = target === 'ref' ? refTranslate : resultTranslate
  dragStart.value = { x: e.clientX, y: e.clientY, tx: t.value.x, ty: t.value.y }
}

function handleMouseMove(e: MouseEvent) {
  if (!isDragging.value) return
  const dx = e.clientX - dragStart.value.x
  const dy = e.clientY - dragStart.value.y
  const t = currentZoomTarget.value === 'ref' ? refTranslate : resultTranslate
  t.value = { x: dragStart.value.tx + dx, y: dragStart.value.ty + dy }
}

function handleMouseUp() {
  isDragging.value = false
}

defineExpose({ open })
</script>

<template>
  <Dialog :open="modelValue" @update:open="(v: boolean) => { if (!v) close() }">
    <DialogContent
      class="compare-dialog sm:max-w-[90vw]"
      :class="{ 'studio-compare': studio, 'with-red-panel': redPanelOpen }"
      @mouseup="handleMouseUp"
      @mousemove="handleMouseMove"
    >
      <DialogHeader :class="studio ? 'studio-compare-header' : 'sr-only'">
        <DialogTitle>图片对比</DialogTitle>
      </DialogHeader>
    <template v-if="modelValue && currentTask">
      <div class="compare-layout">
        <!-- 左：参考图 -->
        <div class="compare-side">
          <h4 class="compare-title">参考图</h4>
          <div
            class="zoom-container"
            v-if="refImages.length > 0"
            @wheel.prevent="(e: WheelEvent) => handleWheel(e, 'ref')"
            @mousedown.prevent="(e: MouseEvent) => handleMouseDown(e, 'ref')"
          >
            <img
              :src="refImages[activeRefIndex]"
              :style="{
                transform: `translate(${refTranslate.x}px,${refTranslate.y}px) scale(${refScale})`,
                cursor: isDragging ? 'grabbing' : 'grab',
              }"
              draggable="false"
            />
            <div class="zoom-info">{{ Math.round(refScale * 100) }}%</div>
            <div v-if="refImages.length > 1" class="strip-overlay">
              <DsThumbnail
                v-for="(url, i) in refImages"
                :key="i"
                :src="url"
                class="thumb-item"
                :class="{ active: activeRefIndex === i }"
                @click.stop="selectRefImage(i)"
              />
            </div>
          </div>
          <div v-else class="no-image">无参考图</div>
        </div>

        <!-- 右：结果图 -->
        <div class="compare-main">
          <h4 class="compare-title">{{ correctedUrl ? '去红结果' : '结果图' }}</h4>
          <div
            class="zoom-container"
            v-if="resultImages.length > 0"
            @wheel.prevent="(e: WheelEvent) => handleWheel(e, 'result')"
            @mousedown.prevent="(e: MouseEvent) => handleMouseDown(e, 'result')"
          >
            <ResultRedComparison v-if="correctedUrl" :source="sourceResultUrl" :corrected="correctedUrl" :scale="resultScale" :translate="resultTranslate" />
            <img v-else
              :src="displayedResultUrl"
              :alt="correctedUrl ? '当前结果图的去红结果' : '当前结果图'"
              @error="!correctedUrl && retryOnError($event, sourceResultUrl)"
              :style="{
                transform: `translate(${resultTranslate.x}px,${resultTranslate.y}px) scale(${resultScale})`,
                cursor: isDragging ? 'grabbing' : 'grab',
              }"
              draggable="false"
            />
            <div class="zoom-info">{{ Math.round(resultScale * 100) }}%</div>
            <div class="strip-overlay detail-info-overlay">
              <span>模型: {{ modelDisplayName(currentTask.model) }}</span>
              <span>参数: {{ currentTask.resolution }} / {{ currentTask.aspectRatio === 'auto' ? '自动' : currentTask.aspectRatio }}</span>
            </div>
            <div v-if="resultImages.length > 1" class="strip-overlay" style="bottom: 32px;">
              <DsThumbnail
                v-for="(url, i) in resultImages"
                :key="i"
                :src="url"
                class="thumb-item"
                :class="{ active: activeResultIndex === i }"
                @click.stop="selectResultImage(i)"
              />
            </div>
          </div>
          <div v-else class="no-image">
            <template v-if="currentTask.is_importing">
              结果转存中...
            </template>
            <template v-else-if="currentTask.status === 'in_progress' || currentTask.status === 'queued' || currentTask.status === 'submitted'">
              生成中...
            </template>
            <template v-else>暂无结果图</template>
          </div>
        </div>
        <ResultRedCorrectionPanel v-if="redPanelOpen && sourceResultUrl" v-model:a="redA" v-model:b="redB"
          :busy="redBusy" :error="redError" :corrected="!!correctedUrl" :parameters-changed="parametersChanged"
          @process="processCorrection" @reset="resetCorrection" @close="closeCorrectionPanel" />
      </div>
      <div class="compare-footer">
        <div class="compare-footer-info">
          <div class="compare-nav-hint">
            <span class="compare-nav-pos">{{ currentIndex + 1 }} / {{ tasks.length }}</span>
            <span class="compare-keyboard-hint">按 <kbd>&uarr;</kbd> <kbd>&darr;</kbd> 方向键切换任务</span>
          </div>
          <span class="compare-footer-status" role="status" aria-live="polite">{{ redBusy ? '正在处理当前结果图…' : correctedUrl ? '当前显示去红结果' : '' }}</span>
        </div>
        <Button variant="outline" :disabled="!sourceResultUrl || downloading || redBusy" @click="downloadCurrentResult">
          <LoaderCircle v-if="downloading" class="size-4 animate-spin" /><Download v-else class="size-4" />下载
        </Button>
        <Button :disabled="!sourceResultUrl || redBusy" :aria-expanded="redPanelOpen" @click="openCorrection">
          <LoaderCircle v-if="redBusy" class="size-4 animate-spin" /><WandSparkles v-else class="size-4" />一键去红
        </Button>
      </div>
    </template>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.compare-nav-hint {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--ds-space-3);
  font-size: var(--ds-font-small);
  color: var(--muted-foreground);
}
.compare-keyboard-hint kbd {
  display: inline-block;
  padding: 2px 6px;
  font-size: var(--ds-font-small);
  font-family: inherit;
  background: var(--muted);
  border: 1px solid var(--border);
  border-radius: var(--ds-radius);
  line-height: 1;
}
.compare-nav-pos {
  font-weight: 600;
  color: var(--foreground);
}
.compare-layout {
  display: flex;
  gap: 20px;
  height: 70vh;
}
.compare-side {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.compare-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.compare-title {
  margin: 0;
  font-size: var(--ds-font-body);
  font-weight: 600;
  color: var(--foreground);
}

/* Zoom container */
.zoom-container {
  flex: 1;
  overflow: hidden;
  position: relative;
  background: var(--muted);
  border-radius: var(--ds-radius);
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
}
.zoom-container img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  transition: none;
  user-select: none;
  -webkit-user-drag: none;
}
.zoom-info {
  position: absolute;
  bottom: 8px;
  right: 8px;
  background: var(--ds-overlay);
  color: var(--primary-foreground);
  padding: 2px 8px;
  border-radius: var(--ds-radius);
  font-size: var(--ds-font-small);
  pointer-events: none;
  z-index: 2;
}

/* Thumbnail strip */
.strip-overlay {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  gap: 4px;
  padding: 6px 8px;
  background: linear-gradient(transparent, var(--ds-overlay));
  pointer-events: auto;
  flex-wrap: wrap;
}
.thumb-item {
  width: 40px;
  height: 40px;
  object-fit: cover;
  border-radius: var(--ds-radius);
  border: 2px solid transparent;
  cursor: pointer;
}
.thumb-item.active {
  border-color: var(--primary);
}

/* Detail info overlay */
.detail-info-overlay {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  padding: 6px 10px;
  font-size: var(--ds-font-small);
  color: var(--primary-foreground);
  background: linear-gradient(transparent, var(--ds-overlay));
  pointer-events: none;
}

.no-image {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted-foreground);
  font-size: var(--ds-font-small);
}
/* Free-gen uses the studio skin without changing other preview entry points. */
.studio-compare{padding:var(--ds-space-6);border-radius:var(--ds-space-5);background:var(--background);border-color:var(--border);gap:var(--ds-space-4)}
.studio-compare-header{color:var(--foreground);padding-right:var(--ds-space-6)}
.studio-compare .compare-nav-hint{border:0;margin:0;padding:0;gap:var(--ds-space-3)}
.studio-compare .compare-layout{gap:var(--ds-space-5);min-height:0}
.studio-compare .compare-side,.studio-compare .compare-main{padding:var(--ds-space-4);border:1px solid var(--border);border-radius:var(--ds-space-4);background:var(--card);gap:var(--ds-space-3)}
.studio-compare .zoom-container{min-height:0;border-radius:var(--ds-card-radius);background:var(--muted)}
.studio-compare .strip-overlay{background:var(--card);color:var(--muted-foreground);padding:var(--ds-space-2);gap:var(--ds-space-2);border-top:1px solid var(--border)}
.studio-compare .zoom-info{background:var(--accent);color:var(--primary);border-radius:var(--ds-radius-full)}
.studio-compare .thumb-item{border-radius:var(--ds-radius)}
@media(max-width:640px){.studio-compare{padding:var(--ds-space-3)}.studio-compare .compare-layout{flex-direction:column;height:72vh;gap:var(--ds-space-3)}.studio-compare .compare-side,.studio-compare .compare-main{min-height:0;padding:var(--ds-space-2)}}
.compare-dialog .compare-layout { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); flex:1; height:auto; min-height:0; }
.compare-dialog.with-red-panel .compare-layout { grid-template-columns:minmax(0,1fr) minmax(0,1fr) 240px; }
.compare-dialog .compare-side,.compare-dialog .compare-main,.compare-dialog .zoom-container { min-height:0; }
.compare-footer { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:var(--ds-space-3); flex-shrink:0; padding-top:var(--ds-space-3); border-top:1px solid var(--border); }
.compare-footer-info { display:flex; flex-direction:column; gap:var(--ds-space-1); margin-right:auto; }
.compare-keyboard-hint, .compare-footer-status { font-size:var(--ds-font-small); color:var(--muted-foreground); }
.compare-footer-status:empty { display:none; }
@media(max-width:900px),(max-height:740px) {
  .compare-dialog.with-red-panel .compare-layout { grid-template-columns:minmax(0,1fr) minmax(0,1fr); grid-template-rows:minmax(0,1fr) auto; }
  .with-red-panel .red-correction-panel { grid-column:1 / -1; }
}
@media(max-width:640px) {
  .compare-dialog .compare-layout { gap:var(--ds-space-2); }
  .compare-dialog .compare-footer { gap:var(--ds-space-2); }
  .compare-dialog .compare-footer-status { width:100%; }
}
</style>

<style>
/* DialogContent teleports its root, so this override cannot use a scoped selector. */
.ds-theme .compare-dialog[data-slot='dialog-content'] {
  top:50%;
  display:flex;
  flex-direction:column;
  height:min(860px,calc(100dvh - 32px));
  max-height:calc(100dvh - 32px);
  gap:var(--ds-space-4);
  overflow:visible;
}
@media(max-width:640px) {
  .ds-theme .compare-dialog[data-slot='dialog-content'] { padding:var(--ds-space-3); gap:var(--ds-space-2); }
}
</style>
