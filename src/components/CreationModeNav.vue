<script setup lang="ts">
// 「我的作品」分段导航：生图记录 / 模板图库。创作模式已平铺在侧栏，这里只服务作品类页面。
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { DsNavigationDock } from '@/components/design-system'
import { assetTabs, isAssetPath } from '@/configs/navigation'
const route = useRoute()
const router = useRouter()
const inAssets = computed(() => isAssetPath(route.path))
const items = computed(() => assetTabs.map(item => ({ ...item, active: route.path === item.path || route.path === item.legacyPath })))
</script>
<template>
  <div v-if="inAssets" class="ds-section-nav">
    <DsNavigationDock :items="items" orientation="horizontal" label="我的作品" @navigate="router.push($event)" />
  </div>
</template>
