<script setup lang="ts">
import { BRAND_NAME } from '@/configs/branding'
withDefaults(defineProps<{ markOnly?: boolean }>(), { markOnly: false })
</script>

<template>
  <span class="ds-brand-logo" :aria-label="BRAND_NAME">
    <svg class="ds-brand-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <circle cx="14" cy="22" r="8" stroke="currentColor" stroke-width="4.5" />
      <path d="M22 14v16M32 19v11" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" />
      <circle class="ds-brand-accent" cx="32" cy="10" r="3" fill="currentColor" />
    </svg>
    <span v-if="!markOnly" class="ds-brand-wordmark" aria-hidden="true">{{ BRAND_NAME }}</span>
  </span>
</template>
