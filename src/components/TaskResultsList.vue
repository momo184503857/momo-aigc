<script setup lang="ts">
import { ref, computed, onActivated, onDeactivated, nextTick } from 'vue'
import { Image, LoaderCircle, CircleAlert } from '@lucide/vue'
import { useInfiniteLoader } from '@/composables/useInfiniteLoader'
import { useTaskManager } from '@/composables/useTaskManager'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { downloadUrl } from '@/utils/download'
import { toBJMinute, parseUTC } from '@/utils/datetime'
import type { TaskItem } from '@/components/TaskList.vue'
import TaskDetailDialog from '@/components/TaskDetailDialog.vue'
import ImageCompareDialog from '@/components/ImageCompareDialog.vue'
import { Button, DsImageCard, DsResultGroup } from '@/components/design-system'

const emit = defineEmits<{ reuse: [task: TaskItem] }>()
const tm = useTaskManager()
const feedback = useUiFeedback()
// 两种视图共用任务管理器，筛选、批量操作与懒加载保持一致。
const loading = computed(() => tm.loading.value || tm.loadingMore.value)
const loadError = tm.historyError
const hasMore = computed(() => tm.page.value * tm.pageSize.value < tm.total.value)
const moreMarker = ref<HTMLElement>()
const active = ref(true)
useInfiniteLoader(moreMarker, () => active.value && hasMore.value && !loading.value && !loadError.value, () => tm.loadHistory(true))
const previewTaskId = ref(0)
const previewIndex = ref(0)
const previewResultIndex = ref(0)
const previewOpen = ref(false)
const detail = ref<InstanceType<typeof TaskDetailDialog>>()
const selected = ref<TaskItem | null>(null)
const tasks = computed(() => [...tm.tasks.value].sort((a, b) => parseUTC(b.created_at) - parseUTC(a.created_at)))
const rounds = computed(() => {
  const groups = new Map<string, { key: string; createdAt: string; task: TaskItem; items: { task: TaskItem; url: string; index: number; key: string }[] }>()
  tasks.value.forEach((task, taskIndex) => {
    const key = task.client_business_id || `task:${task.id || `pending-${taskIndex}`}`
    let group = groups.get(key)
    if (!group) { group = { key, createdAt: task.created_at, task, items: [] }; groups.set(key, group) }
    if (parseUTC(task.created_at) < parseUTC(group.createdAt)) group.createdAt = task.created_at
    const urls = task.result_image_urls?.length ? task.result_image_urls : ['']
    urls.forEach((url, index) => group!.items.push({ task, url, index, key: `${task.id || `pending-${taskIndex}`}:${index}` }))
  })
  return [...groups.values()].sort((a, b) => parseUTC(b.createdAt) - parseUTC(a.createdAt))
})
// 分组标题：功能名 + 时间 + 画面参数，便于在结果画布中快速定位。
const FEATURE_LABELS: Record<string, string> = { 'ai-photography': 'AI 摄影', canvas: 'AI 画布', 'design-canvas': 'AI 设计' }
function featureLabel(task: TaskItem) {
  const id = task.feature_id || 'free-gen'
  return FEATURE_LABELS[id] || tm.featureOptions.value.find(o => o.id === id)?.label || '生图'
}
/** 今年的记录省略年份，标题更短。 */
function shortTime(value: string) {
  const text = toBJMinute(value)
  return text.startsWith(String(new Date().getFullYear()) + '-') ? text.slice(5) : text
}
function groupMeta(task: TaskItem) { return [task.aspectRatio, task.resolution].filter(Boolean).join(' · ') }
const selectedTask = computed(() => tasks.value.find(t => t.id === selected.value?.id) || selected.value)
const labels: Record<string, string> = { submitted: '已提交', queued: '排队中', in_progress: '生成中', importing: '正在保存图片', failed: '生成失败', completed: '图片已就绪' }
function load(more = false) { return tm.loadHistory(more) }
onActivated(() => { active.value = true })
onDeactivated(() => { active.value = false })
async function showDetail(task: TaskItem) { selected.value = task; await nextTick(); detail.value?.open() }
async function download(task: TaskItem, url: string, index: number) {
  try { await downloadUrl(url, `${task.task_no || task.id}-${index + 1}.png`) } catch (e) { feedback.error(e) }
}
function preview(task: TaskItem, index: number) { previewTaskId.value = task.id; previewIndex.value = tasks.value.indexOf(task); previewResultIndex.value = index; previewOpen.value = true }
async function reuse(task: TaskItem) {
  try {
    emit('reuse', await tm.loadTaskDetail(task))
    detail.value?.close()
  } catch (e) {
    feedback.error(e, '任务详情加载失败')
  }
}
</script>

<template>
  <section class="ds-results-panel task-results-list" aria-label="简洁版">
    <div class="ds-results-scroll">
      <div v-if="loading && !tasks.length" class="ds-results-empty" role="status"><LoaderCircle class="animate-spin" />正在加载任务</div>
      <div v-else-if="loadError && !tasks.length" class="ds-results-empty" role="alert"><CircleAlert />任务加载失败<Button variant="outline" @click="load()">重新加载</Button></div>
      <div v-else-if="!tasks.length" class="ds-results-empty"><Image :size="40" /><h3>暂无任务</h3><p>开始生成后，任务结果会显示在这里。</p></div>
      <div v-else class="ds-result-list">
        <DsResultGroup v-for="round in rounds" :key="round.key" :title="featureLabel(round.task)" :label="shortTime(round.createdAt)" :meta="groupMeta(round.task)" compact>
          <DsImageCard v-for="{ task, url, index, key } in round.items" :key="key" :src="url" :title="`图片 ${task.task_no || task.id}-${index + 1}`" external-preview :loading="!url && task.status !== 'failed'" :status-label="labels[task.status] || '等待结果'" :progress="task.progress" :selectable="tm.bulkMode.value && !!task.id" :selected="tm.selectedIds.value.has(task.id)" @update:selected="tm.handleToggleSelect(task.id)" @preview="preview(task,index)" @download="download(task,url,index)" @edit="reuse(task)" @detail="showDetail(task)" />
        </DsResultGroup>
      </div>
      <div ref="moreMarker" class="ds-infinite-status" role="status">
        <Button v-if="loadError && tasks.length" variant="outline" @click="load(hasMore)">加载失败，点击重试</Button>
        <span v-else-if="loading && tasks.length">正在加载更多…</span>
        <span v-else-if="!hasMore && tasks.length">已加载全部任务</span>
      </div>
    </div>
    <ImageCompareDialog v-model="previewOpen" :tasks="tasks" :task-id="previewTaskId" :initial-index="previewIndex" :initial-result-index="previewResultIndex" studio />
    <TaskDetailDialog ref="detail" :task="selectedTask" :load-task="tm.loadTaskDetail" @loaded="selected = $event">
      <template #actions>
        <template v-if="selectedTask">
          <Button variant="outline" @click="reuse(selectedTask)">重新编辑</Button>
          <Button v-if="selectedTask.status === 'failed'" variant="outline" @click="tm.handleRegenerate(selectedTask)">重试生成</Button>
          <Button v-if="selectedTask.status === 'completed' && selectedTask.error_message" variant="outline" @click="tm.retryImportTask(selectedTask)">重新导入</Button>
          <Button v-if="selectedTask.result_image_urls?.[0]" variant="outline" @click="reuse({ ...selectedTask, input_image_urls: [selectedTask.result_image_urls[0]] })">用作参考</Button>
        </template>
      </template>
    </TaskDetailDialog>
  </section>
</template>

<style scoped>
.task-results-list { height: 100%; border: 0; border-radius: 0; background: transparent; }
</style>
