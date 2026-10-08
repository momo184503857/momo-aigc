<script setup lang="ts">
import DsThumbnail from '@/components/design-system/composites/DsThumbnail.vue'
/**
 * ResultsPage - 生图结果
 *
 * 信息层级：缩略图（主角）> 提示词（找回“是哪一张”的钥匙）> 参数与日期（辅助）。
 * 高频动作（预览 / 下载）就近放在图块上，低频与危险动作（打包、删除）收进下拉。
 * 批量模式不再改写页头，而是在内容滚动区顶部钉一条选择栏。
 */
defineOptions({ name: 'ResultsPage' })
import { ref, computed, nextTick, onMounted } from 'vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { useImagePreview } from '@/composables/useImagePreview'
import { Download, Trash2, Image as ImageIcon, Check, X, Ellipsis, RefreshCw, TriangleAlert, FileText } from '@lucide/vue'
import { DsScrollPage as PageLayout } from '@/components/design-system'
import CreationModeNav from '@/components/CreationModeNav.vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { UiEmptyState, UiImagePreview, UiPagination } from '@/components/design-system'
import { Button } from '@/components/design-system/primitives/button'
import { Badge } from '@/components/design-system/primitives/badge'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/design-system/primitives/dropdown-menu'
import { taskApi } from '@/services/taskApi'
import { downloadUrl } from '@/utils/download'
import { getFeatureLabel } from '@/configs/featureConfig'
import { cn } from '@/lib/utils'
import { toBJDate } from '@/utils/datetime'
import type { TaskItem } from '@/components/TaskList.vue'
import TaskDetailDialog from '@/components/TaskDetailDialog.vue'
import { useAuthStore } from '@/stores/auth'
import { readTaskListCache, writeTaskListCache } from '@/services/taskListCache'

const { success, info, warning, error, confirmDanger } = useUiFeedback()
const auth = useAuthStore()

const tasks = ref<TaskItem[]>([])
const loading = ref(false)
const page = ref(1)
const pageSize = ref(24)
const total = ref(0)
const taskDetailDialog = ref<InstanceType<typeof TaskDetailDialog>>()
const detailTask = ref<TaskItem | null>(null)
const detailCache = new Map<number, TaskItem>()

function showDetail(task: TaskItem) {
  detailTask.value = task
  nextTick(() => taskDetailDialog.value?.open())
}

async function loadTaskDetail(task: TaskItem): Promise<TaskItem> {
  const cached = detailCache.get(task.id)
  if (cached) return cached
  const raw = (await taskApi.get(task.id)).data.data || {}
  const detail = {
    ...task,
    ...raw,
    aspectRatio: raw.aspectRatio ?? raw.aspect_ratio ?? task.aspectRatio,
    task_no: raw.taskNo ?? raw.task_no ?? task.task_no,
    supplementaryImages: raw.supplementaryImages ?? raw.supplementary_images ?? [],
  } as TaskItem
  if (detailCache.size >= 100) {
    const oldest = detailCache.keys().next().value
    if (oldest !== undefined) detailCache.delete(oldest)
  }
  detailCache.set(task.id, detail)
  return detail
}

// 仅 UI：请求失败时把原因显性化（原来只 console.error，页面看起来像“空的”）
const loadFailed = ref(false)

// Bulk mode
const bulkMode = ref(false)
const selectedIds = ref(new Set<number>())

const modelCatalog = useModelCatalogStore()
// 仅 UI：feature_id → 功能名角标（统一取 getFeatureLabel，不显示内部 id）
const featureLabel = (id?: string) => getFeatureLabel(id)

async function loadResults() {
  loading.value = tasks.value.length === 0
  try {
    const res = await taskApi.list({ page: page.value, pageSize: pageSize.value, status: 'completed' })
    tasks.value = res.data.data?.records || []
    total.value = res.data.data?.total || 0
    if (page.value === 1 && pageSize.value === 24 && auth.user?.id) {
      writeTaskListCache('results', auth.user.id, tasks.value, total.value)
    }
    loadFailed.value = false
  } catch (e) {
    console.error('Load results error:', e)
    loadFailed.value = true
  } finally {
    loading.value = false
  }
}

function toggleBulkMode() {
  bulkMode.value = !bulkMode.value
  if (!bulkMode.value) selectedIds.value.clear()
}

function toggleSelect(id: number) {
  const s = new Set(selectedIds.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  selectedIds.value = s
}

function selectAll() {
  if (selectedIds.value.size === tasks.value.length) {
    selectedIds.value = new Set()
  } else {
    selectedIds.value = new Set(tasks.value.map((t) => t.id))
  }
}

// 仅 UI：全选按钮的文案与状态
const allSelected = computed(
  () => tasks.value.length > 0 && selectedIds.value.size === tasks.value.length,
)
const hasImageCount = computed(
  () => tasks.value.filter((t) => selectedIds.value.has(t.id) && t.result_image_urls?.[0]).length,
)
// 仅 UI：工具栏里的页码概览
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / (pageSize.value || 1))))

// ─── Download helpers ───

async function handleDownload(task: TaskItem) {
  const url = task.result_image_urls?.[0]
  if (!url) { warning('没有可下载的图片'); return }
  try {
    await downloadUrl(url, task.task_no || task.toapis_task_id || `任务${task.id}`)
    success('下载完成')
  } catch {
    error('下载失败')
  }
}

// ─── Batch operations ───

async function handleBatchDelete() {
  const count = selectedIds.value.size
  try {
    await confirmDanger({
      title: '批量删除',
      message: `确定要删除选中的 ${count} 项结果吗？此操作不可恢复。`,
      confirmText: '删除',
      cancelText: '取消',
    })
  } catch { return }

  loading.value = true
  let deleted = 0
  for (const id of selectedIds.value) {
    try { await taskApi.delete(id); deleted++ } catch { /* skip */ }
  }
  selectedIds.value.clear()
  bulkMode.value = false
  await loadResults()
  loading.value = false
  success(`已删除 ${deleted} 项`)
}

async function handleBatchDownload() {
  const selected = tasks.value.filter((t) => selectedIds.value.has(t.id) && t.result_image_urls?.[0])
  if (selected.length === 0) { warning('所选结果没有可下载的图片'); return }

  loading.value = true
  let count = 0
  for (const task of selected) {
    try {
      await downloadUrl(task.result_image_urls[0], task.task_no || task.toapis_task_id || `任务${task.id}`)
      count++
      // Small delay between downloads to avoid browser throttling
      await new Promise((r) => setTimeout(r, 300))
    } catch { /* skip */ }
  }
  loading.value = false
  success(`已下载 ${count} 张图片`)
}

// 与 handleBatchDownload 行为一致（业务层未差异化），仅收进「更多」菜单
async function handlePackDownload() {
  await handleBatchDownload()
}

// ─── Preview ───

const { visible: previewVisible, url: previewUrl, open: openPreviewRaw } = useImagePreview()
function openPreview(url: string) { if (!bulkMode.value) openPreviewRaw(url) }

// ─── Pagination ───

function handlePageChange(p: number) { page.value = p; loadResults() }
function handlePageSizeChange(s: number) { pageSize.value = s; page.value = 1; loadResults() }

onMounted(() => {
  const userId = auth.user?.id
  const cached = userId ? readTaskListCache('results', userId) : undefined
  if (cached) {
    tasks.value = cached.records as TaskItem[]
    total.value = cached.total
    loadFailed.value = false
    if (cached.freshness === 'stale') void loadResults()
    return
  }
  void loadResults()
})
</script>

<template>
  <PageLayout show-heading>
    <template #header>
      <h1>我的作品</h1>
      <p>生成成功的图片都在这里，可预览、下载，或批量选择后打包</p>
    </template>
    <template #filters>
      <CreationModeNav />
      <span class="text-muted-foreground text-sm tabular-nums">共 {{ total }} 张<template v-if="pageCount > 1"> · 第 {{ page }} / {{ pageCount }} 页</template></span>
    </template>
    <template #extra>
      <Button v-if="!bulkMode" variant="ghost" size="sm" class="gap-1.5" @click="toggleBulkMode">
        <Check class="size-3.5" />批量选择
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        title="刷新"
        aria-label="刷新列表"
        :disabled="loading"
        @click="loadResults"
      >
        <RefreshCw class="size-4" :class="cn('transition-transform', loading && 'animate-spin')" />
      </Button>
    </template>

    <!-- 批量模式：选择态与批量动作浮在滚动区顶部 -->
    <div
      v-if="bulkMode"
      class="bg-card sticky top-0 z-20 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2 shadow-md"
    >
        <span class="text-sm font-medium tabular-nums">已选 {{ selectedIds.size }} 项</span>
        <Button variant="ghost"
          type="button"
          class="cursor-pointer underline decoration-border underline-offset-4 transition-colors"
          @click="selectAll"
        >
          {{ allSelected ? '取消全选本页' : '全选本页' }}
        </Button>
        <span v-if="selectedIds.size" class="text-muted-foreground text-sm tabular-nums">
          {{ hasImageCount }} 张可下载
        </span>

        <div class="ml-auto flex items-center gap-2">
          <Button size="sm" :disabled="selectedIds.size === 0" @click="handleBatchDownload">
            <Download />批量下载
          </Button>
          <Button
            size="sm"
            variant="destructive"
            :disabled="selectedIds.size === 0"
            @click="handleBatchDelete"
          >
            <Trash2 />删除
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button variant="outline" size="icon-sm" aria-label="更多批量操作">
                <Ellipsis class="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-44">
              <DropdownMenuItem :disabled="selectedIds.size === 0" @click="handlePackDownload">
                <Download />打包下载
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem @click="toggleBulkMode">
                <X />退出批量操作
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
    </div>

    <!-- 加载失败 -->
    <div
      v-if="loadFailed && !loading && tasks.length === 0"
      class="border-destructive/30 bg-destructive/5 flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-12 text-center"
    >
      <TriangleAlert class="text-destructive size-6" :stroke-width="1.5" />
      <p class="text-sm font-medium">生图结果加载失败</p>
      <p class="text-muted-foreground max-w-sm text-xs leading-5">
        网络或服务暂时不可用，已有数据未受影响，重试即可。
      </p>
      <Button size="sm" variant="outline" class="mt-1 gap-1.5" @click="loadResults">
        <RefreshCw class="size-3.5" />重试
      </Button>
    </div>

    <!-- 图集：图块本身即数据表面，只留 1px 描边不做卡片堆叠 -->
    <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-4 gap-y-6">
      <template v-if="loading && tasks.length === 0">
        <div v-for="i in 12" :key="`sk-${i}`">
          <Skeleton class="aspect-[3/4] w-full rounded-xl" />
          <div class="flex flex-col gap-1.5 pt-2.5">
            <Skeleton class="h-3 w-full" />
            <Skeleton class="h-3 w-1/2" />
          </div>
        </div>
      </template>

      <template v-else-if="tasks.length === 0">
        <div class="col-span-full">
          <UiEmptyState
            title="还没有成功的生成结果"
            description="去工作台发起一次生成，完成后会自动出现在这里。"
          />
        </div>
      </template>

      <template v-else>
        <article
          v-for="task in tasks"
          :key="task.id"
          class="group relative flex min-w-0 flex-col"
          @click="bulkMode && toggleSelect(task.id)"
        >
          <!-- 缩略图 + 悬停操作层 -->
          <div
            class="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-xl bg-muted transition-shadow"
            :class="cn(bulkMode ? 'cursor-pointer' : 'cursor-zoom-in', bulkMode && selectedIds.has(task.id) && 'ring-foreground ring-offset-background ring-2 ring-offset-2')"
            @click="!bulkMode && task.result_image_urls?.[0] && openPreview(task.result_image_urls[0])"
          >
            <DsThumbnail
              v-if="task.result_image_urls?.[0]"
              :src="task.result_image_urls[0]"
              :alt="task.prompt || '生成结果'"
              loading="lazy"
              class="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
            />
            <ImageIcon v-else class="text-muted-foreground/50 size-8" />

            <Badge
              v-if="featureLabel(task.feature_id)"
              variant="secondary"
              class="bg-card/85 absolute top-2 left-2 h-5 backdrop-blur-sm"
            >
              {{ featureLabel(task.feature_id) }}
            </Badge>

            <!-- 批量勾选 -->
            <Button variant="ghost"
              v-if="bulkMode"
              type="button"
              :aria-label="selectedIds.has(task.id) ? '取消选择' : '选择此项'"
              :aria-pressed="selectedIds.has(task.id)"
              class="absolute right-1.5 bottom-1.5 z-20 flex cursor-pointer items-center justify-center border transition-colors"
              :class="cn(
                selectedIds.has(task.id)
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-background/80 bg-foreground/35 text-transparent hover:bg-foreground/55',
              )"
              @click.stop="toggleSelect(task.id)"
            >
              <Check class="size-3.5" />
            </Button>

            <!-- 悬停/键盘聚焦时才出现的操作层 -->
            <div
              v-if="!bulkMode"
              class="bg-card/85 absolute right-2 bottom-2 left-2 z-20 flex items-center gap-1 rounded-xl p-1 opacity-0 shadow-md backdrop-blur-md transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
            >
              <Button
                variant="ghost"
                size="sm"
                class="flex-1"
                title="查看详情"
                :aria-label="`查看任务详情：${task.task_no || task.id}`"
                @click.stop="showDetail(task)"
              >
                <FileText class="size-3.5" />详情
              </Button>
              <Button
                v-if="task.result_image_urls?.[0]"
                variant="ghost"
                size="icon-sm"
                title="下载"
                aria-label="下载"

                @click.stop="handleDownload(task)"
              >
                <Download class="size-3.5" />
              </Button>
            </div>
          </div>

          <!-- 文字层：提示词优先，参数与日期压成一行 -->
          <div class="min-w-0 flex-1 pt-2.5">
            <p
              class="line-clamp-2 text-sm leading-5 break-words"
              :title="task.prompt"
            >
              {{ task.prompt || '（无提示词）' }}
            </p>
            <p class="text-muted-foreground mt-1 flex min-w-0 items-center gap-1.5 text-xs tabular-nums">
              <span class="truncate">{{ modelCatalog.displayNameFor(task.model) }}</span>
              <span aria-hidden="true">·</span>
              <span class="shrink-0">{{ task.resolution || '—' }} {{ task.aspectRatio || '' }}</span>
              <span aria-hidden="true">·</span>
              <span class="shrink-0">{{ toBJDate(task.created_at) }}</span>
            </p>
          </div>
          </article>
      </template>

      <!-- 翻页时的行内加载提示 -->
      <div
        v-if="loading && tasks.length > 0"
        class="col-span-full flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground"
      >
        <RefreshCw class="size-3.5 animate-spin" />加载中…
      </div>
    </div>

    <template #footer>
      <UiPagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :page-sizes="[24, 48, 96]"
        :total="total"
        :disabled="loading"
        @current-change="handlePageChange"
        @size-change="handlePageSizeChange"
      />
    </template>
  </PageLayout>

  <!-- Preview -->
  <UiImagePreview v-model="previewVisible" :url="previewUrl" />
  <TaskDetailDialog ref="taskDetailDialog" :task="detailTask" :load-task="loadTaskDetail" @loaded="detailTask = $event" @close="detailTask = null" />
</template>
