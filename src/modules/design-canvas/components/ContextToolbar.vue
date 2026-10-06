<script setup lang="ts">
import { computed, ref } from 'vue'
import { useElementSize } from '@vueuse/core'
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, AlignCenter, AlignLeft, AlignRight, Bold,
  Download, Ellipsis, Group, Lock, LockOpen, MessageSquarePlus, RotateCcw, Trash2, Ungroup,
} from '@lucide/vue'
import {
  DropdownMenu, DropdownMenuContent, Input, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger,
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/design-system'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import type { Bounds, CanvasElement } from '../types'
import { measureTextHeight } from '../canvas/measure'
import ColorField from './ColorField.vue'
import ToolButton from './ToolButton.vue'

/** 选中内容上方的浮动工具条：按选中类型给出样式与操作；图片编辑类 AI 能力通过 image-tools 插槽注入。 */
const props = defineProps<{ anchor: Bounds; containerWidth: number }>()
const emit = defineEmits<{ download: []; exportPng: []; retry: [id: string]; sendToChat: [] }>()
const store = useDesignCanvasStore()

const list = computed(() => store.selectedElements)
const single = computed<CanvasElement | null>(() => (list.value.length === 1 ? list.value[0] : null))
const locked = computed(() => list.value.length > 0 && list.value.every((e) => e.locked))
const hasGroup = computed(() => list.value.some((e) => e.groupId))
const doneImage = computed(() => (single.value?.type === 'image' && single.value.src && !single.value.meta?.status ? single.value : null))
const failedImage = computed(() => (single.value?.type === 'image' && single.value.meta?.status === 'failed' ? single.value : null))
const textEl = computed(() => (single.value?.type === 'text' ? single.value : null))
const fillable = computed(() => (single.value && ['rect', 'ellipse', 'frame'].includes(single.value.type) ? single.value : null))
const strokable = computed(() => (single.value && ['line', 'arrow', 'path', 'rect', 'ellipse'].includes(single.value.type) ? single.value : null))
const imagesSelected = computed(() => list.value.some((e) => e.type === 'image' && e.src && !e.meta?.status))

const TOOLBAR_HEIGHT = 44

const root = ref<HTMLElement | null>(null)
const { width: toolbarWidth } = useElementSize(root)

/** 居中于选中内容上方；空间不够放下方；左右按实际宽度夹在画布内 */
const style = computed(() => {
  const above = props.anchor.y - TOOLBAR_HEIGHT - 12
  const top = above > 8 ? above : props.anchor.y + props.anchor.height + 12
  const half = (toolbarWidth.value || 320) / 2 + 8
  const center = props.anchor.x + props.anchor.width / 2
  const left = props.containerWidth > half * 2 ? Math.min(Math.max(center, half), props.containerWidth - half) : props.containerWidth / 2
  return { top: `${top}px`, left: `${left}px` }
})

function patch(p: Partial<CanvasElement>) {
  const el = single.value
  if (!el) return
  store.checkpoint()
  const next = { ...p }
  if (el.type === 'text' && ('fontSize' in p || 'fontStyle' in p)) next.height = measureTextHeight({ ...el, ...p })
  store.updateElement(el.id, next)
}

function setFontSize(evt: Event) {
  const value = Number((evt.target as HTMLInputElement).value)
  if (Number.isFinite(value) && value >= 6 && value <= 999) patch({ fontSize: value })
}

const alignItems = [
  { mode: 'left' as const, label: '左对齐', icon: AlignStartVertical },
  { mode: 'hcenter' as const, label: '水平居中', icon: AlignCenterVertical },
  { mode: 'right' as const, label: '右对齐', icon: AlignEndVertical },
  { mode: 'top' as const, label: '顶对齐', icon: AlignStartHorizontal },
  { mode: 'vcenter' as const, label: '垂直居中', icon: AlignCenterHorizontal },
  { mode: 'bottom' as const, label: '底对齐', icon: AlignEndHorizontal },
]
</script>

<template>
  <div ref="root" class="design-context-toolbar ds-panel" :style="style" role="toolbar" aria-label="选中内容操作" @pointerdown.stop>
    <!-- 失败的生成卡 -->
    <template v-if="failedImage">
      <span class="design-context-toolbar__error" :title="failedImage.meta?.error">{{ failedImage.meta?.error || '生成失败' }}</span>
      <ToolButton label="重新生成" side="bottom" @click="emit('retry', failedImage.id)"><RotateCcw /></ToolButton>
      <span class="design-context-toolbar__divider" />
    </template>

    <!-- 图片：AI 编辑工具（P3 注入）与下载 -->
    <template v-if="doneImage">
      <slot name="image-tools" :element="doneImage" />
      <ToolButton label="下载原图" side="bottom" @click="emit('download')"><Download /></ToolButton>
      <span class="design-context-toolbar__divider" />
    </template>

    <!-- 文字样式 -->
    <template v-if="textEl">
      <Input
        class="design-context-toolbar__number" type="number" min="6" max="999" aria-label="字号" title="字号"
        :model-value="Math.round(textEl.fontSize || 32)" @change="setFontSize" @keydown.stop
      />
      <ToolButton label="加粗" side="bottom" :active="textEl.fontStyle === 'bold'" @click="patch({ fontStyle: textEl.fontStyle === 'bold' ? 'normal' : 'bold' })"><Bold /></ToolButton>
      <ToolButton
        label="对齐方式"
        side="bottom"
        @click="patch({ align: textEl.align === 'center' ? 'right' : textEl.align === 'right' ? 'left' : 'center' })"
      >
        <AlignCenter v-if="textEl.align === 'center'" /><AlignRight v-else-if="textEl.align === 'right'" /><AlignLeft v-else />
      </ToolButton>
      <ColorField label="文字颜色" :value="textEl.fill" @change="patch({ fill: $event })" />
      <span class="design-context-toolbar__divider" />
    </template>

    <!-- 形状样式 -->
    <template v-if="fillable || strokable">
      <ColorField v-if="fillable" label="填充" :value="fillable.fill" allow-none @change="patch({ fill: $event || undefined })" />
      <ColorField v-if="strokable" label="描边" :value="strokable.stroke" :allow-none="!!fillable" @change="patch({ stroke: $event || undefined, strokeWidth: strokable.strokeWidth || 2 })" />
      <Input
        v-if="strokable" class="design-context-toolbar__number" type="number" min="0" max="200" aria-label="描边粗细" title="描边粗细"
        :model-value="strokable.strokeWidth ?? 0"
        @change="patch({ strokeWidth: Math.max(0, Number(($event.target as HTMLInputElement).value) || 0) })" @keydown.stop
      />
      <span class="design-context-toolbar__divider" />
    </template>

    <!-- 多选：对齐与编组 -->
    <template v-if="list.length > 1">
      <Popover>
        <PopoverTrigger as-child>
          <span><ToolButton label="对齐与分布" side="bottom"><AlignStartVertical /></ToolButton></span>
        </PopoverTrigger>
        <PopoverContent side="bottom" class="design-context-toolbar__align">
          <ToolButton v-for="a in alignItems" :key="a.mode" :label="a.label" side="bottom" @click="store.align(a.mode)">
            <component :is="a.icon" />
          </ToolButton>
          <ToolButton label="水平等距分布" side="bottom" :disabled="list.length < 3" @click="store.distribute('x')"><AlignHorizontalSpaceAround /></ToolButton>
          <ToolButton label="垂直等距分布" side="bottom" :disabled="list.length < 3" @click="store.distribute('y')"><AlignVerticalSpaceAround /></ToolButton>
        </PopoverContent>
      </Popover>
      <ToolButton v-if="!hasGroup" label="编组" shortcut="Ctrl+G" side="bottom" @click="store.group()"><Group /></ToolButton>
      <ToolButton v-else label="取消编组" shortcut="Ctrl+Shift+G" side="bottom" @click="store.ungroup()"><Ungroup /></ToolButton>
      <span class="design-context-toolbar__divider" />
    </template>

    <ToolButton v-if="imagesSelected" label="添加到对话" side="bottom" @click="emit('sendToChat')"><MessageSquarePlus /></ToolButton>
    <ToolButton :label="locked ? '解锁' : '锁定'" shortcut="Ctrl+Shift+L" side="bottom" @click="store.toggleLock()">
      <Lock v-if="locked" /><LockOpen v-else />
    </ToolButton>
    <ToolButton label="删除" shortcut="Delete" side="bottom" :disabled="locked" @click="store.removeSelected()"><Trash2 /></ToolButton>
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <span><ToolButton label="更多" side="bottom"><Ellipsis /></ToolButton></span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="end" class="min-w-48">
        <DropdownMenuItem @select="store.duplicateSelected()">创建副本<DropdownMenuShortcut>Ctrl+D</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuItem @select="emit('exportPng')">导出 PNG<DropdownMenuShortcut>Ctrl+Shift+E</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem @select="store.reorder('front')">置于顶层<DropdownMenuShortcut>Ctrl+Shift+]</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuItem @select="store.reorder('forward')">上移一层<DropdownMenuShortcut>Ctrl+]</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuItem @select="store.reorder('backward')">下移一层<DropdownMenuShortcut>Ctrl+[</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuItem @select="store.reorder('back')">置于底层<DropdownMenuShortcut>Ctrl+Shift+[</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem @select="store.toggleHidden()">隐藏<DropdownMenuShortcut>Ctrl+Shift+H</DropdownMenuShortcut></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
</template>

<style scoped>
.design-context-toolbar {
  position: absolute;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 44px;
  padding: 4px 6px;
  border-radius: 14px;
  box-shadow: var(--ds-shadow);
  transform: translateX(-50%);
  white-space: nowrap;
}

.design-context-toolbar__divider {
  width: 1px;
  height: 20px;
  margin: 0 4px;
  background: var(--border);
}

.design-context-toolbar__divider:last-child { display: none; }

.design-context-toolbar__error {
  max-width: 220px;
  overflow: hidden;
  padding: 0 6px;
  color: var(--destructive);
  font-size: var(--ds-font-small, 12px);
  text-overflow: ellipsis;
}

.design-context-toolbar__number {
  width: 64px;
}

.design-context-toolbar__align {
  display: grid;
  grid-template-columns: repeat(4, auto);
  gap: 2px;
  width: auto;
  padding: 6px;
}
</style>
