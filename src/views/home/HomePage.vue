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
  ArrowUpRight, Blocks, Camera, ChevronRight, Crosshair, LayoutGrid, LayoutTemplate, Paintbrush,
  PictureInPicture2, Scissors, ShoppingBag, User, Wrench, ZoomIn,
} from '@lucide/vue'
import { DsScrollPage as PageLayout, Button } from '@/components/design-system'
import DsThumbnail from '@/components/design-system/composites/DsThumbnail.vue'
import { FEATURE_CONFIGS } from '@/configs/featureConfig'
import { taskApi } from '@/services/taskApi'
import { useAuthStore } from '@/stores/auth'
import { formatCredits } from '@/types/adapter'

defineOptions({ name: 'Home' })

interface Scene { title: string; description: string; icon: Component; to: string; featureId?: string }

const router = useRouter()
const auth = useAuthStore()

/** 快速生图里的功能：文案统一取自 FEATURE_CONFIGS，避免两处说法不一致 */
function feature(id: string, icon: Component): Scene {
  const cfg = FEATURE_CONFIGS[id]
  return { title: cfg?.label || id, description: cfg?.description || '', icon, to: `/workspace?f=${id}`, featureId: id }
}

const groups: { name: string; scenes: Scene[] }[] = [
  {
    name: '模特换装',
    scenes: [
      feature('change-clothes', Paintbrush),
      feature('change-bg', PictureInPicture2),
      feature('change-face', Crosshair),
      { title: 'AI摄影', description: '把模特、服装、场景等素材组合成一张摄影大片', icon: Camera, to: '/photography', featureId: 'ai-photography' },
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
      { title: '买家秀', description: '上传商品主图，生成真实买家实拍风格的图片', icon: ShoppingBag, to: '/buyer-show', featureId: 'buyer-show' },
      { title: '批量工具', description: '一组素材一次配置，批量换装、换脸、去红或按表格批量生成', icon: Wrench, to: '/toolbox' },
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
interface RecentTask { id: number; prompt?: string; feature_id?: string; result_image_urls?: string[] }
const recent = ref<RecentTask[]>([])
const recentLoaded = ref(false)
async function loadRecent() {
  try {
    // 一次取近 40 条：前 8 张作「最近生成」，同时按功能取最新一张作场景卡封面。
    const res = await taskApi.list({ page: 1, pageSize: 40, status: 'completed' })
    recent.value = (res.data.data?.records || []).filter((t: RecentTask) => t.result_image_urls?.[0])
  } catch {
    recent.value = []
  } finally {
    recentLoaded.value = true
  }
}
const recentShown = computed(() => recent.value.slice(0, 8))
/** 场景卡封面：用户该功能最近一次的结果；没有则显示图标占位。 */
const covers = computed(() => {
  const map: Record<string, string> = {}
  for (const task of recent.value) {
    const id = task.feature_id || 'free-gen'
    if (!map[id] && task.result_image_urls?.[0]) map[id] = task.result_image_urls[0]
  }
  return map
})
onActivated(loadRecent)
</script>

<template>
  <PageLayout>
    <div class="ds-home content-max">
      <header class="ds-home-hero">
        <h1>今天要做什么图？</h1>
        <p>选一个场景，上传图片就能生成 · 剩余 {{ creditsLabel }}</p>
      </header>

      <section v-for="group in groups" :key="group.name" class="ds-home-group" :aria-label="group.name">
        <h2 class="ds-home-group-title">{{ group.name }}</h2>
        <ul class="ds-scene-grid">
          <li v-for="scene in group.scenes" :key="scene.to" class="min-w-0">
            <Button variant="ghost" class="ds-scene-card" @click="router.push(scene.to)">
              <span class="ds-scene-media" :data-empty="!(scene.featureId && covers[scene.featureId])">
                <DsThumbnail v-if="scene.featureId && covers[scene.featureId]" :src="covers[scene.featureId]!" alt="" loading="lazy" />
                <component :is="scene.icon" v-else aria-hidden="true" />
              </span>
              <span class="ds-scene-title">
                {{ scene.title }}
                <ArrowUpRight aria-hidden="true" />
              </span>
              <span class="ds-scene-desc">{{ scene.description }}</span>
            </Button>
          </li>
        </ul>
      </section>

      <section class="ds-home-group" aria-label="最近生成">
        <div class="ds-home-group-head">
          <h2 class="ds-home-group-title">最近生成</h2>
          <Button variant="ghost" size="sm" @click="router.push('/assets/results')">查看全部<ChevronRight aria-hidden="true" /></Button>
        </div>
        <ul v-if="recentShown.length" class="ds-home-recent">
          <li v-for="task in recentShown" :key="task.id">
            <Button variant="ghost" class="ds-home-recent-item" :aria-label="task.prompt || '生成结果'" @click="router.push('/assets/results')">
              <DsThumbnail :src="task.result_image_urls![0]" :alt="task.prompt || '生成结果'" loading="lazy" />
            </Button>
          </li>
        </ul>
        <p v-else-if="recentLoaded" class="text-muted-foreground text-sm">还没有生成过图片，从上面选一个场景开始吧。</p>
      </section>
    </div>
  </PageLayout>
</template>
