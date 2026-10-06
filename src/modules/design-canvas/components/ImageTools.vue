<script setup lang="ts">
import { Crop, Eraser, Expand, ImageUpscale, Layers2, MapPin, ScanText, Scissors, Shirt } from '@lucide/vue'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/components/design-system'
import { MOCKUPS, type MockupKind } from '../services/editOps'
import type { EditMode } from '../stores/designEditStore'
import ToolButton from './ToolButton.vue'

/** 选中单张图片时的 AI 编辑工具（Lovart 顶部工具条） */
defineProps<{ resolutions: string[] }>()
const emit = defineEmits<{
  upscale: [resolution: string]
  removeBg: []
  mockup: [kind: MockupKind]
  splitLayers: []
  session: [mode: EditMode]
}>()

const UPSCALE = ['2K', '4K']
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <span><ToolButton label="高清放大" side="bottom"><ImageUpscale /></ToolButton></span>
    </PopoverTrigger>
    <PopoverContent side="bottom" class="image-tools__menu">
      <p class="ds-caption">按所选分辨率重新高清生成</p>
      <Button
        v-for="r in UPSCALE"
        :key="r"
        variant="ghost"
        class="image-tools__item"
        :disabled="!resolutions.includes(r)"
        @click="emit('upscale', r)"
      >
        {{ r }}<span v-if="!resolutions.includes(r)" class="ds-caption">当前模型不支持</span>
      </Button>
    </PopoverContent>
  </Popover>
  <ToolButton label="去背景" side="bottom" @click="emit('removeBg')"><Scissors /></ToolButton>
  <ToolButton label="扩图" side="bottom" @click="emit('session', 'expand')"><Expand /></ToolButton>
  <ToolButton label="消除" side="bottom" @click="emit('session', 'erase')"><Eraser /></ToolButton>
  <ToolButton label="局部修改" side="bottom" @click="emit('session', 'mark')"><MapPin /></ToolButton>
  <ToolButton label="编辑文字" side="bottom" @click="emit('session', 'text')"><ScanText /></ToolButton>
  <ToolButton label="拆分图层" side="bottom" @click="emit('splitLayers')"><Layers2 /></ToolButton>
  <ToolButton label="裁剪" side="bottom" @click="emit('session', 'crop')"><Crop /></ToolButton>
  <Popover>
    <PopoverTrigger as-child>
      <span><ToolButton label="样机" side="bottom"><Shirt /></ToolButton></span>
    </PopoverTrigger>
    <PopoverContent side="bottom" class="image-tools__menu">
      <p class="ds-caption">把设计应用到实物上</p>
      <Button v-for="m in MOCKUPS" :key="m.kind" variant="ghost" class="image-tools__item" @click="emit('mockup', m.kind)">{{ m.label }}</Button>
    </PopoverContent>
  </Popover>
  <span class="image-tools__divider" />
</template>

<style scoped>
.image-tools__menu {
  display: flex;
  width: 180px;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
}

.image-tools__menu .ds-caption:first-child { padding: 2px 6px 4px; }

.image-tools__item {
  justify-content: space-between;
}

.image-tools__divider {
  width: 1px;
  height: 20px;
  margin: 0 4px;
  background: var(--border);
}
</style>
