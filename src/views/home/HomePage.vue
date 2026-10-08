<script setup lang="ts">
/**
 * HomePage — 用户端首页
 *
 * 面向服饰卖家运营：按「要出什么图」列出场景卡片，点一下直达对应功能；
 * 下方展示最近生成的图片，方便接着干活。不承载任何生成表单。
 */
import { computed, onActivated, ref, type Component } from 'vue'
import { useRouter } from 'vue-router'
import {
  Blocks, Camera, ChevronRight, Crosshair, LayoutGrid, LayoutTemplate, Paintbrush,
  PictureInPicture2, Scissors, ShoppingBag, User, Wrench, ZoomIn,
} from '@lucide/vue'
import { DsScrollPage as PageLayout, Button } from '@/components/design-system'
import DsThumbnail from '@/components/design-system/composites/DsThumbnail.vue'
import { FEATURE_CONFIGS } from '@/configs/featureConfig'
import { taskApi } from '@/services/taskApi'
import { useAuthStore } from '@/stores/auth'
import { formatCredits } from '@/types/adapter'

defineOptions({ name: 'Home' })

interface Scene { title: string; description: string; icon: Component; to: string }

const router = useRouter()
const auth = useAuthStore()

/** 快速生图里的功能：文案统一取自 FEATURE_CONFIGS，避免两处说法不一致 */
function feature(id: string, icon: Component): Scene {
  const cfg = FEATURE_CONFIGS[id]
  return { title: cfg?.label || id, description: cfg?.description || '', icon, to: `/workspace?f=${id}` }
}

const groups: { name: string; scenes: Scene[] }[] = [
  {
    name: '模特换装',
    scenes: [
      feature('change-clothes', Paintbrush),
      feature('change-bg', PictureInPicture2),
      feature('change-face', Crosshair),
      { title: 'AI摄影', description: '把模特、服装、场景等素材组合成一张摄影大片', icon: Camera, to: '/photography' },
    ],
  },
  {
    name: '商品图',
    scenes: [
      feature('detail-pic', ZoomIn),
      feature('fabric-pic', Scissors),
      feature('flat-pic', LayoutTemplate),
      feature('3d-pic', Blocks),
    ],
  },
  {
    name: '买家秀与批量',
    scenes: [
      { title: '买家秀', description: '上传商品主图，生成真实买家实拍风格的图片', icon: ShoppingBag, to: '/buyer-show' },
      { title: '批量工具', description: '一组素材一次配置，批量换装、换脸、去红或按表格出图', icon: Wrench, to: '/toolbox' },
    ],
  },
  {
    name: '模特素材',
    scenes: [
      feature('model-gen', User),
      feature('three-view', LayoutGrid),
    ],
  },
]

const creditsLabel = computed(() => formatCredits(auth.user?.points ?? 0))

// ─── 最近生成 ───
interface RecentTask { id: number; prompt?: string; result_image_urls?: string[] }
const recent = ref<RecentTask[]>([])
const recentLoaded = ref(false)
async function loadRecent() {
  try {
    const res = await taskApi.list({ page: 1, pageSize: 8, status: 'completed' })
    recent.value = (res.data.data?.records || []).filter((t: RecentTask) => t.result_image_urls?.[0])
  } catch {
    recent.value = []
  } finally {
    recentLoaded.value = true
  }
}
onActivated(loadRecent)
</script>

<template>
  <PageLayout show-heading>
    <template #header>
      <h2>今天要做什么图？</h2>
      <p class="text-muted-foreground mt-0.5 text-sm">选一个场景，上传图片就能出图 · 剩余 {{ creditsLabel }}</p>
    </template>

    <div class="content-max flex flex-col gap-8">
      <section v-for="group in groups" :key="group.name" :aria-label="group.name">
        <h3 class="text-muted-foreground mb-3 text-sm font-medium">{{ group.name }}</h3>
        <ul class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <li v-for="scene in group.scenes" :key="scene.to" class="min-w-0">
            <Button
              variant="outline"
              class="group bg-card hover:border-primary/60 h-full w-full items-start justify-start gap-3 p-4 text-left font-normal whitespace-normal"
              @click="router.push(scene.to)"
            >
              <span class="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-md">
                <component :is="scene.icon" class="size-5" aria-hidden="true" />
              </span>
              <span class="flex min-w-0 flex-1 flex-col gap-1">
                <span class="flex items-center gap-1 font-medium">
                  {{ scene.title }}
                  <ChevronRight class="text-muted-foreground size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                </span>
                <span class="text-muted-foreground text-sm leading-snug">{{ scene.description }}</span>
              </span>
            </Button>
          </li>
        </ul>
      </section>

      <section aria-label="最近生成">
        <div class="mb-3 flex items-center justify-between">
          <h3 class="text-muted-foreground text-sm font-medium">最近生成</h3>
          <Button variant="link" size="sm" @click="router.push('/assets/results')">查看全部</Button>
        </div>
        <ul v-if="recent.length" class="grid grid-cols-4 gap-3 md:grid-cols-8">
          <li v-for="task in recent" :key="task.id" class="bg-muted aspect-square overflow-hidden rounded-md border">
            <Button variant="ghost" class="size-full rounded-none p-0" :aria-label="task.prompt || '生成结果'" @click="router.push('/assets/results')">
              <DsThumbnail :src="task.result_image_urls![0]" :alt="task.prompt || '生成结果'" class="size-full object-cover" />
            </Button>
          </li>
        </ul>
        <p v-else-if="recentLoaded" class="text-muted-foreground text-sm">还没有生成过图片，从上面选一个场景开始吧。</p>
      </section>
    </div>
  </PageLayout>
</template>
