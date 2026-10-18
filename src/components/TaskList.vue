<script setup lang="ts">
import DsThumbnail from '@/components/design-system/composites/DsThumbnail.vue'
import { getUserPrompt } from '@/utils/userPrompt'
import { Input } from '@/components/design-system'
import { ref, computed, nextTick, onMounted, onUnmounted, onActivated, onDeactivated } from 'vue'
import { RefreshCw, Trash2, Eye, LoaderCircle, Image, Copy, Download, Check, Pencil } from '@lucide/vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { parseUTC, toBJMinute } from '@/utils/datetime'
import { Button } from '@/components/design-system/primitives/button'
import { Badge } from '@/components/design-system/primitives/badge'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { UiEmptyState } from '@/components/design-system'
const { success, info, warning, error } = useUiFeedback()
import type { ModelId } from '@/types/adapter'
import { useModelCatalogStore } from '@/stores/modelCatalog'

export interface TaskItem {
  /** 同一次自由生图提交的持久化批次标识 */
  client_business_id?: string | null
  id: number
  /** 系统任务号（gen-YYYYMMDDHHRRRR，展示/复制/下载命名） */
  task_no?: string
  /** 渠道侧任务号（异步渠道如 toapis 才有；同步渠道为空） */
  provider_task_id?: string | null
  logical_model_id?: number | null
  toapis_task_id?: string
  model: ModelId
  prompt: string
  /** 列表接口只返回前 500 字；完整值由详情接口按需加载。 */
  prompt_truncated?: boolean
  resolution: string
  aspectRatio: string
  status: string
  progress: number
  expired_result_count?: number
  expired_input_count?: number
  cleanup_pending_count?: number
  result_image_urls: string[]
  input_image_urls: string[]
  template_image_ids: number[]
  error_message: string
  created_at: string
  completed_at: string | null
  is_importing?: boolean
  feature_id?: string
  user_prompt?: string
  user_prompt_source?: string
  supplementaryImages?: { name: string; url: string }[]
  prompt_segments?: Record<string, string>
  negative_prompt?: string
  /** 用户任务备注（任务卡铅笔按钮编辑） */
  remark?: string
}

const modelCatalog = useModelCatalogStore()

const props = defineProps<{
  tasks: TaskItem[]
  viewMode?: 'list' | 'grid'
  loading?: boolean
  bulkMode?: boolean
  selectedIds?: Set<number>
}>()

const emit = defineEmits<{
  'regenerate': [task: TaskItem]
  'delete': [task: TaskItem]
  'viewDetail': [task: TaskItem]
  'download': [task: TaskItem]
  'copyParams': [task: TaskItem]
  'compareImages': [index: number]
  'toggleSelect': [id: number]
  'retryImport': [task: TaskItem]
  'edit': [task: TaskItem]
  'saveRemark': [task: TaskItem, remark: string]
}>()

const editingRemarkId = ref<number | null>(null)
const remarkDraft = ref('')
const remarkInput = ref<HTMLInputElement | null>(null)

function setRemarkInput(el: unknown) {
  remarkInput.value = el instanceof HTMLInputElement ? el : (el as { element?: HTMLInputElement } | null)?.element ?? null
}

async function openRemarkEditor(task: TaskItem) {
  editingRemarkId.value = task.id
  remarkDraft.value = task.remark || ''
  await nextTick()
  remarkInput.value?.focus()
  remarkInput.value?.select()
}

function saveRemark(task: TaskItem) {
  if (editingRemarkId.value !== task.id) return
  const remark = remarkDraft.value.trim()
  editingRemarkId.value = null
  if (remark === (task.remark || '')) return
  emit('saveRemark', task, remark)
}

function cancelRemarkEdit() {
  editingRemarkId.value = null
}

const statusText = computed(() => (status: string) => {
  const map: Record<string, string> = {
    submitted: '已提交', queued: '排队中', in_progress: '生成中',
    importing: '下载中', completed: '已完成', failed: '生成失败', unknown: '状态未知',
  }
  return map[status] || status
})

const statusVariant = computed(() => (status: string): 'secondary' | 'warning' | 'success' | 'destructive' => {
  const map: Record<string, 'secondary' | 'warning' | 'success' | 'destructive'> = {
    submitted: 'secondary', queued: 'secondary', in_progress: 'warning',
    importing: 'warning', completed: 'success', failed: 'destructive', unknown: 'secondary',
  }
  return map[status] || 'secondary'
})

// Reactive clock for live elapsed-time updates on active tasks
const now = ref(Date.now())
let tickTimer: ReturnType<typeof setInterval> | null = null

function startTick() {
  if (tickTimer) return
  tickTimer = setInterval(() => { now.value = Date.now() }, 1000)
}

function stopTick() {
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null }
}

onMounted(() => { startTick() })
onDeactivated(() => { stopTick() })
onActivated(() => { startTick() })
onUnmounted(() => { stopTick() })

function modelDisplayName(modelId: string): string {
  return modelCatalog.displayNameFor(modelId)
}

function copyToClipboard(text: string) {
  if (!text) return
  // 优先使用 Clipboard API
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(() => success('已复制')).catch(() => {
      fallbackCopy(text)
    })
  } else {
    fallbackCopy(text)
  }
}

function fallbackCopy(text: string) {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '-9999px'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()
  try {
    const ok = document.execCommand('copy')
    if (ok) {
      success('已复制')
    } else {
      warning('复制失败，请手动复制')
    }
  } catch {
    warning('复制失败，请手动复制')
  }
  document.body.removeChild(textarea)
}

function promptSummary(text: string, maxLen = 60): string {
  return text.length > maxLen ? text.slice(0, maxLen) + '...' : text
}

function displayPrompt(task: TaskItem): string {
  return getUserPrompt(task)
}

function formatDuration(seconds: number): string {
  if (seconds < 0) return ''
  if (seconds < 60) return `${seconds}秒`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}分${seconds % 60}秒`
  return `${Math.floor(seconds / 3600)}时${Math.floor((seconds % 3600) / 60)}分`
}

function statusDuration(task: TaskItem): string {
  if (task.status === 'completed' || task.status === 'failed') {
    if (!task.completed_at) return ''
    const start = parseUTC(task.created_at)
    const end = parseUTC(task.completed_at)
    return formatDuration(Math.floor((end - start) / 1000))
  }
  // Active task: show elapsed (now is reactive, updates every second)
  const start = parseUTC(task.created_at)
  return formatDuration(Math.floor((now.value - start) / 1000))
}

function statusLabel(task: TaskItem): string {
  if (task.status === 'completed') {
    const dur = statusDuration(task)
    return dur ? `耗时 ${dur}` : ''
  }
  if (task.status === 'failed') {
    return task.error_message || '生成失败'
  }
  return statusDuration(task)
}

function isActive(status: string): boolean {
  return ['submitted', 'queued', 'in_progress'].includes(status)
}

function aspectLabel(task: TaskItem): string {
  const parts = [task.resolution, task.aspectRatio].filter(Boolean)
  return parts.join(' / ') || '-'
}

function isSelected(id: number): boolean {
  return props.selectedIds?.has(id) ?? false
}

function handleImageDragStart(e: DragEvent, url: string) {
  if (!e.dataTransfer) return
  e.dataTransfer.setData('text/plain', url)
  e.dataTransfer.effectAllowed = 'copy'
}
</script>

<template>
  <div class="task-list">
    <!-- Loading skeleton -->
    <div v-if="loading" class="flex flex-col gap-2.5">
      <div v-for="i in 3" :key="i" class="flex gap-3 rounded-md p-3">
        <Skeleton class="size-35 shrink-0 rounded-sm" />
        <div class="flex flex-1 flex-col gap-2 py-1">
          <Skeleton class="h-5 w-28" />
          <Skeleton class="h-4 w-full" />
          <Skeleton class="h-4 w-2/3" />
        </div>
      </div>
    </div>

    <UiEmptyState v-else-if="tasks.length === 0" title="暂无任务" />

    <!-- List View -->
    <div v-if="!loading && viewMode !== 'grid'" class="task-cards">
      <div
          v-for="(task, idx) in tasks"
          :key="task.id"
          class="task-card"
          :class="{ 'bulk-selected': bulkMode && isSelected(task.id) }"
          @click="bulkMode && emit('toggleSelect', task.id)"
        >
        <!-- Selection circle -->
        <div v-if="bulkMode" class="task-select-circle" :class="{ checked: isSelected(task.id) }" @click.stop="emit('toggleSelect', task.id)">
          <Check v-if="isSelected(task.id)" class="size-3.5" />
        </div>
        <div class="task-thumb" @click="!bulkMode && emit('compareImages', idx)">
          <DsThumbnail loading="lazy" v-if="task.result_image_urls?.[0]" :src="task.result_image_urls[0]" alt=""
            draggable="true"
            @dragstart="handleImageDragStart($event, task.result_image_urls[0])" />
          <div v-else-if="task.is_importing" class="thumb-status">
            <LoaderCircle class="size-7 animate-spin" />
            <span class="thumb-status-text">正在下载图片...</span>
          </div>
          <div v-else-if="isActive(task.status)" class="thumb-status">
            <LoaderCircle class="size-7 animate-spin" />
          </div>
          <div v-else class="thumb-status">
            <Image class="size-7" />
            <span v-if="task.expired_result_count" class="thumb-status-text">图片已过期并清理</span>
            <span v-else-if="task.cleanup_pending_count" class="thumb-status-text">图片清理处理中</span>
            <Button
              v-if="(task.task_no || task.toapis_task_id) && !task.expired_result_count && !task.cleanup_pending_count"
              variant="outline"
              size="icon-sm"
              class="mt-0.5"
              @click.stop="emit('retryImport', task)"
              title="重新加载图片"
            >
              <RefreshCw />
            </Button>
          </div>
        </div>
        <div class="task-body">
          <p v-if="task.expired_input_count" class="text-muted-foreground text-xs" role="status">参考图已过期，复用时请重新上传</p>
          <!-- Status + duration + time -->
          <div class="task-header">
            <span class="task-status-group">
              <Badge :variant="statusVariant(task.status)">{{ statusText(task.status) }}</Badge>
              <span v-if="task.status === 'failed'" class="task-duration task-error-msg" :title="task.error_message">{{ task.error_message || '生成失败' }}</span>
              <span v-else class="task-duration">{{ statusLabel(task) }}</span>
            </span>
            <span class="task-time">{{ toBJMinute(task.created_at) }}</span>
          </div>
          <!-- Prompt -->
          <div class="task-prompt">
            <span class="task-prompt-text" :title="displayPrompt(task)">{{ promptSummary(displayPrompt(task)) }}</span>
            <Button v-if="displayPrompt(task).trim()" variant="ghost" size="icon-xs" class="task-prompt-copy" title="复制提示词" aria-label="复制提示词" @click="copyToClipboard(displayPrompt(task))">
              <Copy />
            </Button>
          </div>
          <div class="task-content-row">
            <!-- Input image thumbs -->
            <div v-if="task.input_image_urls?.length" class="task-input-thumbs" aria-label="参考图">
              <DsThumbnail loading="lazy" v-for="(url, i) in task.input_image_urls" :key="i" :src="url" class="input-thumb-img" />
            </div>
            <div class="task-meta">
              <span class="task-chip">{{ aspectLabel(task) }}</span>
              <span class="task-chip">{{ modelDisplayName(task.model) }}</span>
              <div class="task-remark-row">
                <Input
                  v-if="editingRemarkId === task.id"
                  :ref="setRemarkInput"
                  v-model="remarkDraft"
                  class="task-remark-input"
                  maxlength="200"
                  aria-label="任务备注"
                  placeholder="添加备注"
                  @blur="saveRemark(task)"
                  @keydown.esc.stop.prevent="cancelRemarkEdit"
                />
                <template v-else>
                  <span v-if="task.remark" class="task-remark" :title="task.remark">{{ task.remark }}</span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    :title="task.remark ? '编辑备注' : '添加备注'"
                    :aria-label="task.remark ? '编辑备注' : '添加备注'"
                    @click="openRemarkEditor(task)"
                  >
                    <Pencil />
                  </Button>
                </template>
              </div>
            </div>
          </div>
          <div v-if="!bulkMode" class="task-actions">
            <Button size="sm" variant="secondary" @click="emit('copyParams', task)"><Copy />复用参数</Button>
            <Button size="sm" variant="ghost" :disabled="!task.result_image_urls?.[0]" @click="emit('download', task)"><Download />下载</Button>
            <Button size="sm" variant="ghost" @click="emit('viewDetail', task)"><Eye />详情</Button>
            <Button size="icon-sm" variant="ghost" class="task-delete" title="删除" aria-label="删除任务" @click="emit('delete', task)"><Trash2 /></Button>
          </div>
        </div>
      </div>
    </div>

    <!-- Grid View -->
    <div v-else-if="!loading" class="task-grid">
      <div
          v-for="(task, idx) in tasks"
          :key="task.id"
          class="task-grid-item"
          :class="{ 'bulk-selected': bulkMode && isSelected(task.id) }"
          @click="bulkMode && emit('toggleSelect', task.id)"
        >
        <!-- Selection circle -->
        <div v-if="bulkMode" class="task-select-circle" :class="{ checked: isSelected(task.id) }" @click.stop="emit('toggleSelect', task.id)">
          <Check v-if="isSelected(task.id)" class="size-3.5" />
        </div>
        <div class="grid-thumb" @click="!bulkMode && emit('compareImages', idx)">
          <DsThumbnail loading="lazy" v-if="task.result_image_urls?.[0]" :src="task.result_image_urls[0]" alt=""
            draggable="true"
            @dragstart="handleImageDragStart($event, task.result_image_urls[0])" />
          <div v-else-if="task.is_importing" class="thumb-status grid-thumb-status">
            <LoaderCircle class="size-9 animate-spin" />
            <span class="thumb-status-text">正在下载图片...</span>
          </div>
          <div v-else-if="isActive(task.status)" class="thumb-status grid-thumb-status">
            <LoaderCircle class="size-9 animate-spin" />
          </div>
          <div v-else class="thumb-status grid-thumb-status">
            <Image class="size-9" />
            <span v-if="task.expired_result_count" class="thumb-status-text">图片已过期并清理</span>
            <span v-else-if="task.cleanup_pending_count" class="thumb-status-text">图片清理处理中</span>
            <Button
              v-if="(task.task_no || task.toapis_task_id) && !task.expired_result_count && !task.cleanup_pending_count"
              variant="outline"
              size="icon-sm"
              class="mt-0.5"
              @click.stop="emit('retryImport', task)"
              title="重新加载图片"
            >
              <RefreshCw />
            </Button>
          </div>
          <div v-if="isActive(task.status)" class="grid-progress-bar" :style="{ width: task.progress + '%' }" />
        </div>

        <!-- Info area -->
        <div class="grid-card-info">
          <!-- Input image thumbs -->
          <div v-if="task.input_image_urls?.length" class="grid-input-thumbs">
            <DsThumbnail loading="lazy" v-for="(url, i) in task.input_image_urls" :key="i" :src="url" class="input-thumb-img" />
          </div>
          <div v-if="displayPrompt(task).trim()" class="grid-info-row prompt-row">
            <span class="gi-value prompt-text" :title="displayPrompt(task)">{{ promptSummary(displayPrompt(task), 40) }}</span>
            <Button v-if="displayPrompt(task)" variant="ghost" size="icon-xs" title="复制提示词" @click="copyToClipboard(displayPrompt(task))">
              <Copy />
            </Button>
          </div>
          <div class="grid-info-row">
            <span class="gi-value">
              <Badge :variant="statusVariant(task.status)">{{ statusText(task.status) }}</Badge>
              <span v-if="task.status === 'failed'" class="grid-error-msg">{{ task.error_message || '生成失败' }}</span>
              <span v-else class="grid-duration">{{ statusLabel(task) }}</span>
            </span>
          </div>
          <div class="grid-info-row">
            <span class="gi-value">{{ modelDisplayName(task.model) }} · {{ aspectLabel(task) }}</span>
          </div>
          <div class="grid-info-row">
            <span class="gi-value time">{{ toBJMinute(task.created_at) }}</span>
          </div>
        </div>

        <!-- Actions -->
        <div v-if="!bulkMode" class="grid-card-actions">
          <Button size="sm" variant="default" @click="emit('copyParams', task)"><Copy />复用参数</Button>
          <Button size="sm" variant="outline" :disabled="!task.result_image_urls?.[0]" @click="emit('download', task)"><Download />下载</Button>
          <Button size="sm" variant="outline" @click="emit('viewDetail', task)"><Eye />详情</Button>
          <Button size="sm" variant="destructive"  @click="emit('delete', task)"><Trash2 />删除</Button>
        </div>
      </div>
    </div>

  </div>
</template>

<style scoped>
.task-list { min-height: 200px; }

/* ─── Bulk selection ─── */
.task-select-circle {
  position: absolute; top: 18px; left: 18px; z-index: 3;
  width: 22px; height: 22px; border-radius: 50%;
  border: 2px solid var(--ds-white);
  background: var(--ds-overlay);
  display: flex; align-items: center; justify-content: center;
  transition: all 0.15s ease;
  cursor: pointer;
  flex-shrink: 0;
}
.task-select-circle.checked { background: var(--primary); border-color: var(--primary); }
.task-select-circle.checked > svg { color: var(--primary-foreground); }
.task-card.bulk-selected,
.task-grid-item.bulk-selected { box-shadow: 0 0 0 2px var(--background), 0 0 0 4px var(--foreground); }

/* ─── 任务列表视图：白底行卡，图片在左，信息与操作在右 ─── */
.task-cards { display: flex; flex-direction: column; gap: var(--ds-space-3); }

.task-card {
  display: flex; gap: var(--ds-space-4); padding: var(--ds-space-3);
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--ds-card-radius);
  transition: box-shadow 0.2s, border-color 0.2s;
  position: relative;
}
.task-card:hover { border-color: transparent; box-shadow: var(--ds-shadow); }

.task-thumb {
  width: 148px; height: 148px; flex-shrink: 0;
  border-radius: var(--ds-image-radius); overflow: hidden;
  background: var(--muted);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
}
.task-thumb img { width: 100%; height: 100%; object-fit: contain; }

/* Thumb status placeholder (loading / empty / retry) */
.thumb-status {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 6px; width: 100%; height: 100%; color: var(--muted-foreground);
}
.thumb-status-text { font-size: var(--ds-font-small); color: var(--muted-foreground); }
.grid-thumb-status { position: absolute; inset: 0; }

.task-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--ds-space-2); padding-block: 2px; }

/* Header row */
.task-header { display: flex; align-items: center; flex-wrap: wrap; gap: 2px var(--ds-space-2); min-height: 22px; flex-shrink: 0; }
.task-status-group { display: flex; align-items: center; gap: var(--ds-space-2); min-width: 0; max-width: 100%; white-space: nowrap; }
.task-duration { font-size: var(--ds-font-small); color: var(--muted-foreground); }
.task-time { font-size: var(--ds-font-small); color: var(--muted-foreground); margin-left: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
.task-error-msg { color: var(--destructive); min-width: 0; overflow: hidden; text-overflow: ellipsis; }

/* Prompt：两行，正文色，便于快速辨认 */
.task-prompt { display: flex; align-items: flex-start; gap: var(--ds-space-1); flex-shrink: 0; min-height: var(--ds-space-6); }
.task-prompt-text {
  flex: 1; min-width: 0;
  font-size: 13px; line-height: 1.55; color: var(--foreground);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  overflow-wrap: anywhere;
}
.task-prompt-copy { opacity: 0; transition: opacity .15s; }
.task-card:hover .task-prompt-copy, .task-prompt-copy:focus-visible { opacity: 1; }
@media (hover: none) { .task-prompt-copy { opacity: 1; } }

.task-content-row { display: flex; align-items: center; gap: var(--ds-space-3); flex-wrap: wrap; min-width: 0; }
.task-meta { display: flex; align-items: center; flex-wrap: wrap; gap: var(--ds-space-1); min-width: 0; }
.task-chip {
  display: inline-flex; align-items: center; height: 22px; padding-inline: var(--ds-space-2);
  border-radius: var(--ds-radius-full); background: var(--ds-field);
  font-size: var(--ds-font-small); color: var(--muted-foreground); white-space: nowrap;
}
.task-remark-row { display: flex; align-items: center; gap: 2px; min-width: 0; max-width: 220px; }
.task-remark { font-size: var(--ds-font-small); color: var(--muted-foreground); min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.task-remark-input { width: 100%; min-width: 0; }

/* Actions：一行横排，主操作为浅填充，删除为独立图标 */
.task-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--ds-space-1); margin-top: auto; }
.task-actions .task-delete { margin-left: auto; color: var(--muted-foreground); }
.task-actions .task-delete:hover { color: var(--destructive); background: var(--ds-danger-surface); }

/* ─── Grid View ─── */
.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--ds-space-3);
}
.task-grid-item {
  border-radius: var(--ds-card-radius); overflow: hidden;
  background: var(--card);
  border: 1px solid var(--border);
  transition: box-shadow 0.2s;
  display: flex; flex-direction: column;
  position: relative;
}
.task-grid-item:hover { box-shadow: var(--ds-shadow); }

.grid-thumb {
  aspect-ratio: 1; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  background: var(--muted);
  position: relative; overflow: hidden;
}
.grid-thumb img { width: 100%; height: 100%; object-fit: contain; }
.grid-progress-bar {
  position: absolute; bottom: 0; left: 0; height: 3px;
  background: var(--primary);
  transition: width 0.3s ease;
}

.grid-card-info {
  padding: var(--ds-space-2) var(--ds-space-3); display: flex; flex-direction: column; gap: var(--ds-space-1);
  flex: 1; overflow: hidden;
}
.grid-info-row { display: flex; align-items: center; }
.grid-info-row.prompt-row { align-items: flex-start; }
.gi-value { font-size: var(--ds-font-small); color: var(--muted-foreground); }
.gi-value.prompt-text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--foreground); }
.gi-value.time { color: var(--muted-foreground); }
.grid-duration { margin-left: 6px; font-size: var(--ds-font-small); color: var(--muted-foreground); }
.grid-error-msg {
  font-size: var(--ds-font-small); color: var(--destructive); margin-left: 6px;
  max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

.grid-card-actions {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--ds-space-1); padding: var(--ds-space-2) var(--ds-space-3);
  border-top: 1px solid var(--border);
}
.grid-card-actions > :is(button, a) { width: 100%; }

/* Input image thumbnails */
.task-input-thumbs,
.grid-input-thumbs {
  display: flex; gap: var(--ds-space-1);
  overflow-x: auto; scrollbar-width: none; -ms-overflow-style: none;
}
.task-input-thumbs { max-width: 100%; }
.grid-input-thumbs { margin-bottom: var(--ds-space-1); }
.task-input-thumbs::-webkit-scrollbar,
.grid-input-thumbs::-webkit-scrollbar { display: none; }

.input-thumb-img {
  width: 44px; height: 44px; object-fit: cover; flex-shrink: 0;
  border-radius: calc(var(--ds-radius) - 2px);
  background: var(--muted);
}
</style>
