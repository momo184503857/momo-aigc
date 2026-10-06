<script setup lang="ts">
import { computed } from 'vue'
import {
  ArrowUpRight, Circle, Frame, Hand, ImagePlus, Minus, MousePointer2, PenLine, Shapes, Square, Type,
} from '@lucide/vue'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/components/design-system'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import type { CanvasTool } from '../types'
import ToolButton from './ToolButton.vue'

const store = useDesignCanvasStore()
const emit = defineEmits<{ upload: [] }>()

const shapeTools = [
  { tool: 'rect' as const, label: '矩形', shortcut: 'R', icon: Square },
  { tool: 'ellipse' as const, label: '椭圆', shortcut: 'O', icon: Circle },
  { tool: 'line' as const, label: '直线', shortcut: 'L', icon: Minus },
  { tool: 'arrow' as const, label: '箭头', shortcut: 'Shift+L', icon: ArrowUpRight },
]

const activeShape = computed(() => shapeTools.find((s) => s.tool === store.tool))

function pick(tool: CanvasTool) {
  store.tool = tool
}
</script>

<template>
  <nav class="design-left-toolbar ds-panel" aria-label="画布工具">
    <ToolButton label="选择" shortcut="V" :active="store.tool === 'select'" @click="pick('select')"><MousePointer2 /></ToolButton>
    <ToolButton label="抓手" shortcut="H / 空格" :active="store.tool === 'hand'" @click="pick('hand')"><Hand /></ToolButton>
    <span class="design-left-toolbar__divider" />
    <ToolButton label="画板" shortcut="F" :active="store.tool === 'frame'" @click="pick('frame')"><Frame /></ToolButton>
    <Popover>
      <PopoverTrigger as-child>
        <span>
          <ToolButton label="形状" :active="!!activeShape">
            <component :is="activeShape?.icon ?? Shapes" />
          </ToolButton>
        </span>
      </PopoverTrigger>
      <PopoverContent side="right" align="start" class="design-left-toolbar__menu">
        <Button
          v-for="s in shapeTools"
          :key="s.tool"
          :variant="store.tool === s.tool ? 'secondary' : 'ghost'"
          class="design-left-toolbar__menu-item"
          @click="pick(s.tool)"
        >
          <component :is="s.icon" class="size-4" />
          <span>{{ s.label }}</span>
          <kbd>{{ s.shortcut }}</kbd>
        </Button>
      </PopoverContent>
    </Popover>
    <ToolButton label="画笔" shortcut="P" :active="store.tool === 'pen'" @click="pick('pen')"><PenLine /></ToolButton>
    <ToolButton label="文字" shortcut="T" :active="store.tool === 'text'" @click="pick('text')"><Type /></ToolButton>
    <span class="design-left-toolbar__divider" />
    <ToolButton label="上传图片" shortcut="可直接拖入或粘贴" @click="emit('upload')"><ImagePlus /></ToolButton>
  </nav>
</template>

<style scoped>
.design-left-toolbar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px;
  border-radius: var(--ds-card-radius, 18px);
  box-shadow: var(--ds-shadow);
}

.design-left-toolbar__divider {
  width: 20px;
  height: 1px;
  margin: 4px 0;
  background: var(--border);
}

.design-left-toolbar__menu {
  width: 180px;
  padding: 4px;
}

.design-left-toolbar__menu-item {
  width: 100%;
  justify-content: flex-start;
}

.design-left-toolbar__menu-item kbd {
  margin-left: auto;
  font-size: var(--ds-font-small, 12px);
  color: var(--muted-foreground);
  font-family: inherit;
}
</style>
