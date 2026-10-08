<script setup lang="ts">
import { getUserPrompt } from '@/utils/userPrompt'
/**
 * WorkspacePage - 快速生图
 * 任务列表已移至全局 TaskPanel（MainLayout 级别）
 */
import { ref, computed, watch, onMounted, onActivated, nextTick } from 'vue'

defineOptions({ name: 'Workspace' })
import { ChevronDown } from '@lucide/vue'
import { useRoute } from 'vue-router'
import { FEATURE_CONFIGS } from '@/configs/featureConfig'
import { useUiFeedback } from '@/composables/useUiFeedback'
const { success } = useUiFeedback()
import FeatureForm from '@/components/FeatureForm.vue'
/** 快速生图功能分组：标题切换器下拉按组列出。 */
interface TabGroup { name: string; tabs: { id: string; label: string }[] }
import { useServerStatusStore } from '@/stores/serverStatus'
import { useTaskManager } from '@/composables/useTaskManager'
import type { ModelId } from '@/types/adapter'
import { cn } from '@/lib/utils'
import { Button } from '@/components/design-system/primitives/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/design-system/primitives/dropdown-menu'

const serverStatus = useServerStatusStore()
const tm = useTaskManager()
const featureForm = ref<InstanceType<typeof FeatureForm>>()

// ─── 功能导航 ───
const activeTab = ref('change-clothes')

const tabGroups: TabGroup[] = [
  {
    name: '常用功能',
    tabs: [
      { id: 'change-clothes', label: '换衣服' },
      { id: 'change-bg', label: '换背景' },
      { id: 'change-face', label: '换脸' },
    ],
  },
  {
    name: '商品素材',
    tabs: [
      { id: 'detail-pic', label: '细节图' },
      { id: 'fabric-pic', label: '面料图' },
      { id: 'flat-pic', label: '平铺图' },
      { id: '3d-pic', label: '3D图' },
    ],
  },
  {
    name: '模特资产',
    tabs: [
      { id: 'model-gen', label: '模特生成' },
      { id: 'three-view', label: '三视图' },
    ],
  },
]

// 首页场景卡片深链：/workspace?f=<featureId>。页面在 KeepAlive 内，需 watch 而非仅 onMounted。
const route = useRoute()
watch(() => route.query.f, (f) => {
  if (typeof f === 'string' && FEATURE_CONFIGS[f] && tabGroups.some(g => g.tabs.some(t => t.id === f))) activeTab.value = f
}, { immediate: true })

const activeGroup = computed(() => tabGroups.find(g => g.tabs.some(t => t.id === activeTab.value))?.name || '')
const activeLabel = computed(
  () => tabGroups.flatMap(g => g.tabs).find(t => t.id === activeTab.value)?.label || '快速生图',
)

// ─── 生成 ───

async function handleGenerate(params: {
  logicalModelId: number
  prompt: string
  resolution: string
  aspectRatio: string
  count: number
  refImages?: Array<{ url?: string; file?: File }>
  featureId?: string
  userPrompt?: string
  systemPrompt?: string
  supplementaryImages?: Array<{ name: string; url?: string; file?: File }>
}) {
  await tm.handleGenerate(params)
}

// ─── 复制参数（从任务面板跳转回来时） ───

function handleCopyParamsFromTask(params: {
  modelId: string
  prompt: string
  resolution: string
  aspectRatio: string
  input_image_urls: string[]
  feature_id?: string
  supplementaryImages?: { name: string; url: string }[]
}) {
  // 自由生图任务由独立的 FreeGenPage 处理；useTaskManager 已直接路由到 /free-gen，
  // 此处若仍收到 free-gen 数据（残留/直接访问），静默丢弃避免参数丢失。
  if (!params.feature_id || params.feature_id === 'free-gen') {
    return
  }
  const targetTab = params.feature_id
  activeTab.value = targetTab
  nextTick(() => {
    featureForm.value?.setParams({
      modelId: params.modelId,
      prompt: params.prompt,
      resolution: params.resolution,
      aspectRatio: params.aspectRatio,
      referenceImages: (params.input_image_urls || []).map((url: string) => ({
        dataUrl: url,
        sourceUrl: url,
      })),
      supplementaryImages: params.supplementaryImages,
    })
    success('参数已复制到表单')
  })
}

// ─── 监听来自任务面板的参数复制事件 ───
// 自由生图任务由独立的 FreeGenPage 处理，此处忽略 free-gen 任务

watch(() => tm.copyParamsEvent.value, (evt) => {
  if (!evt) return
  const task = evt.task
  if (!task.feature_id || task.feature_id === 'free-gen') return
  handleCopyParamsFromTask({
    modelId: task.model,
    prompt: getUserPrompt(task),
    resolution: task.resolution,
    aspectRatio: task.aspectRatio,
    input_image_urls: task.input_image_urls || [],
    feature_id: task.feature_id,
    supplementaryImages: task.supplementaryImages,
  })
})

// ─── 生命周期 ───

onMounted(async () => {
  await serverStatus.fetchStatus()

  // Check for pending regenerate from cross-page navigation
  const stored = sessionStorage.getItem('regenerate_task')
  if (stored) {
    sessionStorage.removeItem('regenerate_task')
    try {
      const params = JSON.parse(stored)
      await nextTick()
      handleCopyParamsFromTask(params)
    } catch { /* ignore parse errors */ }
  }
})

onActivated(async () => {
  await serverStatus.fetchStatus()

  // Check for pending regenerate (also on activated for KeepAlive)
  const stored = sessionStorage.getItem('regenerate_task')
  if (stored) {
    sessionStorage.removeItem('regenerate_task')
    try {
      const params = JSON.parse(stored)
      await nextTick()
      handleCopyParamsFromTask(params)
    } catch { /* ignore parse errors */ }
  }
})
</script>

<template>
  <!-- 创作表单：标题即功能切换器；宽屏时右侧为常驻结果画布（任务面板）。 -->
  <FeatureForm :key="activeTab" ref="featureForm" :feature-id="activeTab" :crumb="`快速生图 · ${activeGroup}`"
    @generate="(p) => handleGenerate({ ...p, featureId: activeTab })">
    <template #title>
      <h1 class="sr-only">快速生图 · {{ activeLabel }}</h1>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button variant="ghost" class="ds-composer-switch" :aria-label="`切换功能，当前：${activeLabel}`">
            <span>{{ activeLabel }}</span>
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-56">
          <template v-for="(group, gi) in tabGroups" :key="group.name">
            <DropdownMenuSeparator v-if="gi > 0" />
            <DropdownMenuLabel>{{ group.name }}</DropdownMenuLabel>
            <DropdownMenuItem
              v-for="tab in group.tabs"
              :key="tab.id"
              :class="cn(activeTab === tab.id && 'bg-muted font-medium')"
              @click="activeTab = tab.id"
            >
              {{ tab.label }}
            </DropdownMenuItem>
          </template>
        </DropdownMenuContent>
      </DropdownMenu>
    </template>
  </FeatureForm>
</template>
