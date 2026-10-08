<script setup lang="ts">
/**
 * 创作表单外壳：头部（面包屑 + 标题 + 说明）、可滚动表单区、底部固定操作区。
 * 只负责结构与视觉；表单字段、校验和提交由业务页通过插槽提供。
 */
defineProps<{ title: string; description?: string; crumb?: string }>()
</script>
<template>
  <section class="ds-composer" :aria-label="title">
    <div class="ds-composer-scroll">
      <header class="ds-composer-head">
        <div v-if="$slots.crumb || crumb" class="ds-composer-crumb"><slot name="crumb">{{ crumb }}</slot></div>
        <slot name="title"><h1 class="ds-composer-title">{{ title }}</h1></slot>
        <p v-if="description" class="ds-composer-desc">{{ description }}</p>
      </header>
      <slot />
    </div>
    <div v-if="$slots.footer" class="ds-composer-foot"><slot name="footer" /></div>
  </section>
</template>
