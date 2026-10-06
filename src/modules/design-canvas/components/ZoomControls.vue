<script setup lang="ts">
import { computed } from 'vue'
import { Keyboard, Layers, Map as MapIcon, Minus, Plus, Redo2, Undo2 } from '@lucide/vue'
import {
  Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger,
} from '@/components/design-system'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import ToolButton from './ToolButton.vue'

defineProps<{ layersOpen: boolean; minimapOpen: boolean }>()
const emit = defineEmits<{
  zoomIn: []; zoomOut: []; zoomTo: [scale: number]; fit: []; fitSelection: []; toggleLayers: []; toggleMinimap: []; shortcuts: []
}>()
const store = useDesignCanvasStore()
const percent = computed(() => `${Math.round(store.viewport.scale * 100)}%`)
</script>

<template>
  <div class="design-zoom ds-panel" role="group" aria-label="视图控制">
    <ToolButton label="图层" side="top" :active="layersOpen" @click="emit('toggleLayers')"><Layers /></ToolButton>
    <ToolButton label="小地图" side="top" :active="minimapOpen" @click="emit('toggleMinimap')"><MapIcon /></ToolButton>
    <ToolButton label="快捷键" shortcut="?" side="top" @click="emit('shortcuts')"><Keyboard /></ToolButton>
    <span class="design-zoom__divider" />
    <ToolButton label="撤销" shortcut="Ctrl+Z" side="top" :disabled="!store.canUndo" @click="store.undo()"><Undo2 /></ToolButton>
    <ToolButton label="重做" shortcut="Ctrl+Shift+Z" side="top" :disabled="!store.canRedo" @click="store.redo()"><Redo2 /></ToolButton>
    <span class="design-zoom__divider" />
    <ToolButton label="缩小" shortcut="Ctrl+-" side="top" @click="emit('zoomOut')"><Minus /></ToolButton>
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <Button variant="ghost" class="design-zoom__value" aria-label="缩放比例">{{ percent }}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="center" class="min-w-44">
        <DropdownMenuItem @select="emit('fit')">适应画布<DropdownMenuShortcut>Shift+1</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuItem :disabled="store.selectedIds.length === 0" @select="emit('fitSelection')">
          缩放到选中<DropdownMenuShortcut>Shift+2</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem v-for="s in [0.25, 0.5, 1, 2]" :key="s" @select="emit('zoomTo', s)">
          {{ s * 100 }}%<DropdownMenuShortcut v-if="s === 1">Ctrl+0</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <ToolButton label="放大" shortcut="Ctrl++" side="top" @click="emit('zoomIn')"><Plus /></ToolButton>
  </div>
</template>

<style scoped>
.design-zoom {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border-radius: 14px;
  box-shadow: var(--ds-shadow);
}

.design-zoom__divider {
  width: 1px;
  height: 18px;
  margin: 0 4px;
  background: var(--border);
}

.design-zoom__value {
  min-width: 52px;
  font-variant-numeric: tabular-nums;
}
</style>
