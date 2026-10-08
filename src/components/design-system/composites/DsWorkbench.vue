<script setup lang="ts">
/**
 * 工作台布局：左侧创作表单（DsComposer）+ 右侧页面自带的结果区（如逐行出图的表格）。
 * 用于结果不进入全局结果画布的批量页；窄屏上下排列。
 */
defineProps<{ label?: string }>()
</script>
<template>
  <div class="ds-workbench">
    <div class="ds-workbench-composer"><slot name="composer" /></div>
    <main class="ds-workbench-canvas" :aria-label="label || '结果区'"><slot /></main>
  </div>
</template>
