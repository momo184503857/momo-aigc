<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  ArrowUpRight, Circle, Eye, EyeOff, Frame, Image as ImageIcon, Lock, LockOpen, Minus, PenLine, Square, Type, X,
} from '@lucide/vue'
import { Button, Input } from '@/components/design-system'
import { thumbnailUrl } from '@/utils/imageDisplay'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import type { CanvasElement, ElementType } from '../types'

const store = useDesignCanvasStore()
const emit = defineEmits<{ close: []; focus: [id: string] }>()

const icons: Record<ElementType, unknown> = {
  image: ImageIcon, text: Type, rect: Square, ellipse: Circle, line: Minus, arrow: ArrowUpRight, path: PenLine, frame: Frame,
}

/** 面板自上而下 = 层级自高到低 */
const rows = computed(() => [...store.elements].reverse())
const selected = computed(() => new Set(store.selectedIds))

function thumb(el: CanvasElement) {
  if (el.type !== 'image' || !el.src || el.meta?.status) return ''
  return thumbnailUrl(el.src, window.location.origin) ?? el.src
}

function onRowClick(el: CanvasElement, evt: MouseEvent) {
  if (el.hidden) return
  store.select([el.id], evt.shiftKey || evt.metaKey || evt.ctrlKey)
}

// ── 重命名 ──
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
const renameInput = ref<Array<{ select(): void }> | null>(null)

function startRename(el: CanvasElement) {
  renamingId.value = el.id
  renameDraft.value = el.name
  nextTick(() => renameInput.value?.[0]?.select())
}

function commitRename() {
  const id = renamingId.value
  renamingId.value = null
  const el = id ? store.byId.get(id) : null
  const name = renameDraft.value.trim()
  if (!el || !name || name === el.name) return
  store.checkpoint()
  store.updateElement(el.id, { name })
}

// ── 拖拽排序 ──
const dragId = ref<string | null>(null)
const dropTarget = ref<{ id: string; after: boolean } | null>(null)

function onDragOver(el: CanvasElement, evt: DragEvent) {
  if (!dragId.value || dragId.value === el.id) return
  evt.preventDefault()
  const rect = (evt.currentTarget as HTMLElement).getBoundingClientRect()
  dropTarget.value = { id: el.id, after: evt.clientY > rect.top + rect.height / 2 }
}

function onDrop() {
  const source = dragId.value
  const target = dropTarget.value
  dragId.value = null
  dropTarget.value = null
  if (!source || !target) return
  // 面板是倒序：放在某行“下方”= 数组中放在它前面
  const without = store.elements.filter((e) => e.id !== source)
  const targetIndex = without.findIndex((e) => e.id === target.id)
  if (targetIndex < 0) return
  store.moveToIndex(source, target.after ? targetIndex : targetIndex + 1)
}
</script>

<template>
  <aside class="design-layers ds-panel" aria-label="图层">
    <header class="design-layers__header">
      <span class="ds-heading">图层</span>
      <span class="ds-caption">{{ store.elements.length }}</span>
      <Button variant="ghost" size="icon-sm" class="ml-auto" aria-label="关闭图层面板" @click="emit('close')"><X /></Button>
    </header>
    <p v-if="rows.length === 0" class="design-layers__empty ds-caption">画布还是空的</p>
    <ul class="design-layers__list" @dragleave.self="dropTarget = null">
      <li
        v-for="el in rows"
        :key="el.id"
        class="design-layers__row"
        :class="{
          'is-selected': selected.has(el.id),
          'is-hidden': el.hidden,
          'drop-before': dropTarget?.id === el.id && !dropTarget.after,
          'drop-after': dropTarget?.id === el.id && dropTarget.after,
        }"
        draggable="true"
        @dragstart="dragId = el.id"
        @dragover="onDragOver(el, $event)"
        @drop.prevent="onDrop"
        @dragend="dragId = null; dropTarget = null"
        @click="onRowClick(el, $event)"
        @dblclick="emit('focus', el.id)"
      >
        <img v-if="thumb(el)" :src="thumb(el)" alt="" class="design-layers__thumb" loading="lazy">
        <component :is="icons[el.type]" v-else class="design-layers__icon" />
        <Input
          v-if="renamingId === el.id"
          ref="renameInput"
          v-model="renameDraft"
          class="design-layers__rename"
          aria-label="图层名称"
          maxlength="60"
          @click.stop
          @blur="commitRename"
          @keydown.enter.prevent="commitRename"
          @keydown.esc.prevent="renamingId = null"
          @keydown.stop
        />
        <span v-else class="design-layers__name" :title="el.name" @dblclick.stop="startRename(el)">
          {{ el.name }}<em v-if="el.meta?.status === 'pending'"> · 生成中</em><em v-else-if="el.meta?.status === 'failed'"> · 失败</em>
        </span>
        <span class="design-layers__actions">
          <Button variant="ghost" size="icon-xs" :aria-label="el.locked ? '解锁' : '锁定'" :class="{ 'is-on': el.locked }" @click.stop="store.toggleLock([el.id])">
            <Lock v-if="el.locked" /><LockOpen v-else />
          </Button>
          <Button variant="ghost" size="icon-xs" :aria-label="el.hidden ? '显示' : '隐藏'" :class="{ 'is-on': el.hidden }" @click.stop="store.toggleHidden([el.id])">
            <EyeOff v-if="el.hidden" /><Eye v-else />
          </Button>
        </span>
      </li>
    </ul>
  </aside>
</template>

<style scoped>
.design-layers {
  display: flex;
  flex-direction: column;
  width: 248px;
  max-height: 100%;
  padding: 8px;
  box-shadow: var(--ds-shadow);
}

.design-layers__header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px 6px;
}

.design-layers__empty {
  padding: 16px 8px;
  text-align: center;
}

.design-layers__list {
  min-height: 0;
  overflow-y: auto;
  margin: 0;
  padding: 0;
  list-style: none;
}

.design-layers__row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 6px;
  border-radius: 8px;
  cursor: default;
  font-size: var(--ds-font-small, 12px);
}

.design-layers__row:hover { background: var(--muted); }
.design-layers__row.is-selected { background: color-mix(in srgb, var(--primary) 12%, transparent); }
.design-layers__row.is-hidden { opacity: 0.5; }
.design-layers__row.drop-before { box-shadow: inset 0 2px 0 var(--primary); }
.design-layers__row.drop-after { box-shadow: inset 0 -2px 0 var(--primary); }

.design-layers__thumb {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  object-fit: cover;
  border-radius: 4px;
  background: var(--muted);
}

.design-layers__icon {
  width: 16px;
  height: 16px;
  margin: 0 4px;
  flex-shrink: 0;
  color: var(--muted-foreground);
}

.design-layers__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.design-layers__name em {
  font-style: normal;
  color: var(--muted-foreground);
}

.design-layers__rename {
  flex: 1;
  min-width: 0;
}

.design-layers__actions {
  display: flex;
  gap: 2px;
  opacity: 0;
}

.design-layers__row:hover .design-layers__actions,
.design-layers__actions:has(.is-on) {
  opacity: 1;
}

</style>
