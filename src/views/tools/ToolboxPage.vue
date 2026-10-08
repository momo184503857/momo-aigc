<script setup lang="ts">
import { onActivated, ref } from 'vue'
import { Droplets, Shirt, PersonStanding, FileSpreadsheet, ScanFace, Sparkles, Image } from '@lucide/vue'
import type { Component } from 'vue'
import { useRouter } from 'vue-router'
import { DsScrollPage as PageLayout, DsToolCard, Button } from '@/components/design-system'
import { toolboxTools, imageCorrectionTool } from '@/configs/toolbox'
import { toolboxApi } from '@/services/toolboxApi'
import { useUiFeedback } from '@/composables/useUiFeedback'
const router = useRouter()
const { error } = useUiFeedback()
const images = ref<Record<string, string>>({})
const redPreviewUrl = `${import.meta.env.BASE_URL}image-tools/remove-red-preview.svg`
/** 无介绍图时的占位图标（按工具语义）。 */
const TOOL_ICONS: Record<string, Component> = { 'remove-red': Droplets, 'batch-clothes-swap': PersonStanding, 'batch-pose-swap': Shirt, 'batch-spreadsheet': FileSpreadsheet, 'batch-face-swap': ScanFace }
const tools = [{ ...imageCorrectionTool, disabled: false }, ...toolboxTools.map(tool => ({ ...tool, disabled: false })), { id: 'placeholder-1', title: '更多工具', description: '更多批量工具正在开发中，即将上线', disabled: true }]
  .map(tool => ({ ...tool, icon: TOOL_ICONS[tool.id] || Sparkles }))
onActivated(async () => {
  try { images.value = await toolboxApi.images() }
  catch { error('工具介绍图加载失败，请稍后重试') }
})
</script>

<template>
  <PageLayout show-heading>
    <template #header>
      <h1>批量工具</h1>
      <p>一组素材、一次配置，批量提交生图任务；结果会出现在右侧结果区和「我的作品」</p>
    </template>
    <template #extra>
      <Button variant="ghost" size="sm" @click="router.push('/assets/results')"><Image />查看生图记录</Button>
    </template>

    <ul class="ds-tool-grid" aria-label="批量工具">
      <li v-for="tool in tools" :key="tool.id" class="min-w-0">
        <DsToolCard :title="tool.title" :description="tool.description" :icon="tool.icon" :image-url="images[tool.id]" :disabled="tool.disabled" @enter="router.push(`/toolbox/${tool.id}`)">
          <template v-if="tool.id === 'remove-red'" #media><img :src="redPreviewUrl" alt="图片去红效果示意" /></template>
        </DsToolCard>
      </li>
    </ul>
  </PageLayout>
</template>
