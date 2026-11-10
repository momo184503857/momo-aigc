<script setup lang="ts">
import { getUserPrompt } from '@/utils/userPrompt'
import { liveImageUrls } from '@/utils/visibleImages'
/**
 * HomePage — 用户端首页
 *
 * 面向服饰卖家运营：按「要出什么图」列出场景卡片，点一下直达对应功能；
 * 下方展示最近生成的图片，方便接着干活。不承载任何生成表单。
 */
import { computed, onActivated, ref, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Blocks, Camera, ChevronRight, Crosshair, Droplets, FileSpreadsheet, LayoutGrid, LayoutTemplate, Paintbrush,
  PersonStanding, PictureInPicture2, ScanFace, Scissors, Shirt, ShoppingBag, User, Wrench, ZoomIn,
} from '@lucide/vue'
import { DsScrollPage as PageLayout, DsToolCard, DsNavigationDock, Button } from '@/components/design-system'
import DsThumbnail from '@/components/design-system/composites/DsThumbnail.vue'
import { FEATURE_CONFIGS } from '@/configs/featureConfig'
import { HOME_DEMOS, type HomeDemo } from '@/configs/homeDemos'
import { toolboxTools, imageCorrectionTool } from '@/configs/toolbox'
import { TOOLBOX_DEMOS } from '@/configs/toolboxDemos'
import { toolboxApi } from '@/services/toolboxApi'
import { taskApi } from '@/services/taskApi'
import { useAuthStore } from '@/stores/auth'

defineOptions({ name: 'Home' })

interface Scene { title: string; description: string; icon: Component; to: string; demo?: HomeDemo }

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const toolImages = ref<Record<string, string>>({})
async function loadToolImages() {
  try { toolImages.value = await toolboxApi.images() } catch { /* 保留内置介绍图 */ }
}
function sceneDemo(scene: Scene): HomeDemo | undefined {
  const id = scene.to.startsWith('/toolbox/') ? scene.to.split('/').pop()! : ''
  return toolImages.value[id] ? { imageUrl: toolImages.value[id] } : scene.demo
}

/** 快速生图里的功能：文案统一取自 FEATURE_CONFIGS，避免两处说法不一致 */
function feature(id: string, icon: Component): Scene {
  const cfg = FEATURE_CONFIGS[id]
  return { title: cfg?.label || id, description: cfg?.description || '', icon, to: `/workspace?f=${id}`, demo: HOME_DEMOS[id] }
}

const toolIcons: Record<string, Component> = { 'batch-clothes-swap': PersonStanding, 'batch-pose-swap': Shirt, 'batch-spreadsheet': FileSpreadsheet, 'batch-face-swap': ScanFace }
function toolScene(tool: { id: string; title: string; description: string }, icon: Component): Scene {
  return { title: tool.title, description: tool.description, icon, to: `/toolbox/${tool.id}`, demo: TOOLBOX_DEMOS[tool.id] }
}

const groups: { id: string; name: string; icon: Component; scenes: Scene[] }[] = [
  {
    id: 'dressing', icon: Shirt,
    name: '模特换装',
    scenes: [
      feature('change-clothes', Paintbrush),
      feature('change-bg', PictureInPicture2),
      feature('change-face', Crosshair),
      { title: 'AI摄影', description: '把模特、服装、场景等素材组合成一张摄影大片', icon: Camera, to: '/photography', demo: HOME_DEMOS['ai-photography'] },
    ],
  },
  {
    id: 'product', name: '商品图片', icon: ShoppingBag,
    scenes: [
      feature('detail-pic', ZoomIn),
      feature('fabric-pic', Scissors),
      feature('flat-pic', LayoutTemplate),
      feature('3d-pic', Blocks),
    ],
  },
  {
    id: 'model', name: '模特素材', icon: User,
    scenes: [feature('model-gen', User), feature('three-view', LayoutGrid)],
  },
  {
    id: 'buyer-show', name: '买家秀', icon: Camera,
    scenes: [
      { title: '买家秀', description: '上传商品主图，生成真实买家实拍风格的图片', icon: ShoppingBag, to: '/buyer-show', demo: HOME_DEMOS['buyer-show'] },
    ],
  },
  {
    id: 'batch', name: '批量处理', icon: Wrench,
    scenes: toolboxTools.map(tool => toolScene(tool, toolIcons[tool.id] || Wrench)),
  },
  {
    id: 'image', name: '图片处理', icon: Droplets,
    scenes: [toolScene(imageCorrectionTool, Droplets)],
  },
]
const imageGenGroupIds = new Set(['dressing', 'product', 'model', 'buyer-show', 'batch'])
const availableGroups = computed(() => auth.canImage ? groups : groups.filter(group => !imageGenGroupIds.has(group.id)))
const activeCategory = computed(() => availableGroups.value.some(group => group.id === route.query.category) ? String(route.query.category) : 'all')
const categoryItems = computed(() => [
  { path: '/home', title: '全部工具', icon: LayoutGrid, active: activeCategory.value === 'all' },
  ...availableGroups.value.map(group => ({ path: `/home?category=${group.id}`, title: group.name, icon: group.icon, active: activeCategory.value === group.id })),
])
const visibleGroups = computed(() => activeCategory.value === 'all' ? availableGroups.value : availableGroups.value.filter(group => group.id === activeCategory.value))

// ─── 最近生成 ───
interface RecentTask { id: number; user_prompt?: string; user_prompt_source?: string; feature_id?: string; result_image_urls?: string[] }
const recent = ref<RecentTask[]>([])
const recentLoaded = ref(false)
async function loadRecent() {
  try {
    // 用户结果只用于「最近生成」，不作为功能介绍图。
    const res = await taskApi.list({ page: 1, pageSize: 40, status: 'completed' })
    recent.value = (res.data.data?.records || []).filter((t: RecentTask) => liveImageUrls(t.result_image_urls).length > 0)
  } catch {
    recent.value = []
  } finally {
    recentLoaded.value = true
  }
}
const recentShown = computed(() => recent.value.slice(0, 8))
onActivated(() => { void loadRecent(); void loadToolImages() })
</script>

<template>
  <PageLayout content-padding="0">
    <div class="ds-home content-max">
      <header class="ds-home-hero">
        <h1>今天要做什么图？</h1>
      </header>

      <div class="ds-home-layout">
        <aside class="ds-home-categories">
          <h2 class="ds-home-group-title">工具分类</h2>
          <DsNavigationDock variant="category" :items="categoryItems" label="工具分类" @navigate="router.push($event)" />
        </aside>
        <div class="ds-home-main">
          <section v-for="group in visibleGroups" :key="group.id" class="ds-home-group" :aria-label="group.name">
            <h2 class="ds-home-group-title">{{ group.name }}</h2>
            <ul class="ds-tool-grid">
              <li v-for="scene in group.scenes" :key="scene.to" class="min-w-0">
                <DsToolCard v-bind="sceneDemo(scene)" :title="scene.title" :description="scene.description" :icon="scene.icon" @enter="router.push(scene.to)" />
              </li>
            </ul>
          </section>

          <section v-if="activeCategory === 'all'" class="ds-home-group" aria-label="最近生成">
            <div class="ds-home-group-head">
              <h2 class="ds-home-group-title">最近生成</h2>
              <Button variant="ghost" size="sm" @click="router.push('/assets/results')">查看全部<ChevronRight aria-hidden="true" /></Button>
            </div>
            <ul v-if="recentShown.length" class="ds-home-recent">
              <li v-for="task in recentShown" :key="task.id">
                <Button variant="ghost" class="ds-home-recent-item" :aria-label="getUserPrompt(task) || '生成结果'" @click="router.push('/assets/results')">
                  <DsThumbnail :src="task.result_image_urls![0]" :alt="getUserPrompt(task) || '生成结果'" loading="lazy" />
                </Button>
              </li>
            </ul>
            <p v-else-if="recentLoaded" class="text-muted-foreground text-sm">还没有生成过图片，从上面选一个场景开始吧。</p>
          </section>
        </div>
      </div>
    </div>
  </PageLayout>
</template>
