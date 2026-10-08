<script setup lang="ts">
/**
 * BuyerShowPage — AI 买家秀的三块工作台共用一个页头。
 *
 * IA：这张页只有三种意图——做（选商品图 + 素材生成买家秀）、查（我之前跑的任务）、
 * 攒（可复用的素材库）。三者互斥且切换频繁，所以把它们做成页面级 tab 导航，
 * 而不是三张卡片或三段折叠内容；面板自身的工具栏/列表由各自组件负责。
 *
 * 页头只承载标题 + 一句话说明当前 tab 在做什么，不重复面板内已有的操作按钮；
 * tab 栏吸顶，因为面板很长时切换目标需要常驻可达。
 *
 * 业务口径不变：activeTab 仍是本地状态，history / library 两个面板保持 v-if 懒挂载，
 * 未激活时不挂载、不请求。
 */
import { ref, computed } from 'vue'
import { DsScrollPage as PageLayout, DsNavigationDock } from '@/components/design-system'
import MaterialLibrary from '@/components/buyer-show/MaterialLibrary.vue'
import MakeBuyerShowPanel from './MakeBuyerShowPanel.vue'
import BuyerShowHistoryPanel from './BuyerShowHistoryPanel.vue'
import { Wand2, Archive, Library } from '@lucide/vue'

defineOptions({ name: 'BuyerShow' })

type BuyerShowTab = 'make' | 'history' | 'library'
const activeTab = ref<BuyerShowTab>('make')
// 三个意图用胶囊分段导航切换：制作页为左右工作台，历史与素材库为滚动页，导航位置保持一致。
const tabItems = computed(() => ([
  { path: 'make', title: '制作买家秀', icon: Wand2 },
  { path: 'history', title: '任务历史', icon: Archive },
  { path: 'library', title: '素材库', icon: Library },
] as const).map(item => ({ ...item, active: activeTab.value === item.path })))
function selectTab(path: string) { activeTab.value = path as BuyerShowTab }

// 仅 UI：tab 说明文案，让页头那句话跟着当前视图走，避免三段说明挤在标题下
const tabHint = computed(() =>
  activeTab.value === 'make'
    ? '上传商品图、挑素材与场景，生成买家秀成图。'
    : activeTab.value === 'history'
      ? '查看已提交任务的进度与产出，可重新下载或再次生成。'
      : '维护可复用的背景、模特与服饰素材，生成时从这里挑。',
)
</script>

<template>
  <MakeBuyerShowPanel v-if="activeTab === 'make'">
    <template #nav><DsNavigationDock :items="tabItems" orientation="horizontal" label="买家秀" @navigate="selectTab" /></template>
  </MakeBuyerShowPanel>
  <PageLayout v-else show-heading>
    <template #header>
      <h2>AI 买家秀</h2>
      <p class="text-muted-foreground mt-1 max-w-3xl text-sm leading-normal">{{ tabHint }}</p>
    </template>
    <div class="mb-5"><DsNavigationDock :items="tabItems" orientation="horizontal" label="买家秀" @navigate="selectTab" /></div>
    <BuyerShowHistoryPanel v-if="activeTab === 'history'" />
    <MaterialLibrary v-else />
  </PageLayout>
</template>
