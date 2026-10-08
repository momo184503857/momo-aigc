<script setup lang="ts">
defineProps<{ label: string; title?: string; meta?: string; compact?: boolean }>()
</script>
<template>
  <article class="ds-result-group">
    <header class="ds-result-group-head">
      <strong v-if="title">{{ title }}</strong>
      <time>{{ label }}</time>
      <span v-if="meta">{{ meta }}</span>
    </header>
    <div class="ds-result-strip" :class="{ 'ds-result-strip-compact': compact }" tabindex="0" :aria-label="`${title ? title + ' ' : ''}${label} 提交的图片`"><slot /></div>
  </article>
</template>
