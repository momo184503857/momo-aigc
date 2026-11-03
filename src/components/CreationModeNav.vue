<script setup lang="ts">
// 「我的资产」分段导航：生图记录 / 模板图库 / 提示词库。由资产类页面放在自己的标题区筛选行中。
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
  <DsNavigationDock v-if="inAssets" :items="items" orientation="horizontal" label="我的资产" @navigate="router.push($event)" />
</template>
