<script setup lang="ts">
import { Droplets, Shirt, PersonStanding, FileSpreadsheet, ScanFace, Sparkles, Image } from '@lucide/vue'
import type { Component } from 'vue'
import { useRouter } from 'vue-router'
import { DsScrollPage as PageLayout, DsToolCard, Button } from '@/components/design-system'
import { toolboxTools, imageCorrectionTool } from '@/configs/toolbox'
import { TOOLBOX_DEMOS } from '@/configs/toolboxDemos'
const router = useRouter()
/** 无介绍图时的占位图标（按工具语义）。 */
const TOOL_ICONS: Record<string, Component> = { 'remove-red': Droplets, 'batch-clothes-swap': PersonStanding, 'batch-pose-swap': Shirt, 'batch-spreadsheet': FileSpreadsheet, 'batch-face-swap': ScanFace }
const tools = [{ ...imageCorrectionTool, disabled: false }, ...toolboxTools.map(tool => ({ ...tool, disabled: false })), { id: 'placeholder-1', title: '更多工具', description: '更多批量工具正在开发中，即将上线', disabled: true }]
  .map(tool => ({ ...tool, icon: TOOL_ICONS[tool.id] || Sparkles }))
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
        <DsToolCard v-bind="TOOLBOX_DEMOS[tool.id]" :title="tool.title" :description="tool.description" :icon="tool.icon" :disabled="tool.disabled" @enter="router.push(`/toolbox/${tool.id}`)" />
      </li>
    </ul>
  </PageLayout>
</template>
