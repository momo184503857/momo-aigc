<script setup lang="ts">
import { provide, ref, useId } from 'vue'
import { designSystemKey, type ThemeAccent, type ThemeMode } from './context'
// 字体随主题加载：Inter 负责西文与数字；思源黑体按 unicode-range 分片，只下载页面用到的字。
import '@fontsource-variable/inter/wght.css'
import '@fontsource/noto-sans-sc/400.css'
import '@fontsource/noto-sans-sc/500.css'
import '@fontsource/noto-sans-sc/600.css'
import './theme.css'
import { Toaster } from './primitives/sonner'
const props = withDefaults(defineProps<{ mode?: ThemeMode; accent?: ThemeAccent; density?: 'comfortable' | 'compact'; toastId?: string }>(), { mode: 'light', accent: 'orange', density: 'comfortable' })
const portalTarget = ref<HTMLElement>()
const toastId = props.toastId || useId()
provide(designSystemKey, { portalTarget, toastId })
</script>
<template>
  <div class="ds-theme" :class="{ dark: mode === 'dark' }" :data-theme="mode" :data-accent="accent" :data-density="density">
    <slot />
    <Toaster :id="toastId" :theme="mode" position="bottom-right" :close-button="true" />
    <div ref="portalTarget" data-ds-portals />
  </div>
</template>
