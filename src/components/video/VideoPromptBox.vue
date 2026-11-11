<script setup lang="ts">
import { ref, watch } from 'vue'
import { Button } from '@/components/design-system/primitives/button'
import type { PromptPart } from './promptParts'

export interface MentionAsset {
  id: string
  kind: 'image' | 'video' | 'audio'
  label: string
  preview: string
}

const props = defineProps<{ assets: MentionAsset[] }>()
const editor = ref<HTMLDivElement>()
const picker = ref<{ query: string; top: number; left: number } | null>(null)
const pickerItems = ref<MentionAsset[]>([])
const mention = ref<{ node: Text; at: number; end: number } | null>(null)

function isChip(node: Node | null): node is HTMLElement {
  return !!node && node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).dataset.assetId != null
}

function syncLabels() {
  const root = editor.value
  if (!root) return
  const known = new Map(props.assets.map((asset) => [asset.id, asset]))
  for (const chip of [...root.querySelectorAll<HTMLElement>('[data-asset-id]')]) {
    const asset = known.get(chip.dataset.assetId || '')
    if (!asset) {
      chip.remove()
      continue
    }
    const label = chip.querySelector('[data-chip-label]')
    if (label) label.textContent = asset.label
    const img = chip.querySelector('img')
    if (img && asset.preview) img.src = asset.preview
  }
}

watch(() => props.assets.map((asset) => `${asset.id}:${asset.label}:${asset.preview}`).join('|'), syncLabels)

function refreshPicker() {
  const root = editor.value
  const selection = window.getSelection()
  if (!root || !selection?.rangeCount || !selection.isCollapsed || !root.contains(selection.anchorNode)) {
    picker.value = null
    return
  }
  const range = selection.getRangeAt(0)
  if (range.startContainer.nodeType !== Node.TEXT_NODE) {
    picker.value = null
    return
  }
  const upto = (range.startContainer.textContent || '').slice(0, range.startOffset)
  const at = upto.lastIndexOf('@')
  if (at < 0 || /\s/.test(upto.slice(at + 1))) {
    picker.value = null
    mention.value = null
    return
  }
  const query = upto.slice(at + 1)
  const caret = range.getBoundingClientRect()
  const host = root.getBoundingClientRect()
  mention.value = { node: range.startContainer as Text, at, end: range.startOffset }
  picker.value = { query, top: caret.bottom - host.top + 4, left: Math.max(0, caret.left - host.left) }
  pickerItems.value = props.assets.filter((asset) => !query || asset.label.includes(query))
}

function placeCaretAfter(node: Node) {
  const range = document.createRange()
  range.setStartAfter(node)
  range.collapse(true)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function insertChip(asset: MentionAsset) {
  const root = editor.value
  const mark = mention.value
  if (!root || !mark?.node.parentNode) return
  const text = mark.node.textContent || ''
  const before = text.slice(0, mark.at)
  const rest = text.slice(mark.end)
  mark.node.textContent = before
  const chip = document.createElement('span')
  chip.contentEditable = 'false'
  chip.dataset.assetId = asset.id
  chip.dataset.kind = asset.kind
  chip.setAttribute('role', 'img')
  chip.setAttribute('aria-label', asset.label)
  Object.assign(chip.style, {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem',
    marginInline: '0.125rem',
    padding: '0 0.25rem',
    border: '1px solid var(--border)',
    borderRadius: 'var(--ds-card-radius)',
    background: 'var(--muted)',
    verticalAlign: 'middle',
    userSelect: 'none',
  })
  if (asset.preview) {
    const img = document.createElement('img')
    img.src = asset.preview
    img.alt = ''
    Object.assign(img.style, { width: '1rem', height: '1rem', objectFit: 'cover' })
    chip.append(img)
  }
  const label = document.createElement('span')
  label.dataset.chipLabel = ''
  label.textContent = asset.label
  chip.append(label)
  const after = document.createTextNode(rest.startsWith(' ') ? rest : ` ${rest}`)
  mark.node.parentNode.insertBefore(chip, mark.node.nextSibling)
  mark.node.parentNode.insertBefore(after, chip.nextSibling)
  picker.value = null
  mention.value = null
  placeCaretAfter(chip)
  root.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && picker.value) {
    picker.value = null
    return
  }
  if (event.key !== 'Backspace') return
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed || !editor.value) return
  const range = selection.getRangeAt(0)
  const node = range.startContainer
  const chip = node.nodeType === Node.TEXT_NODE && range.startOffset === 0
    ? node.previousSibling
    : node === editor.value && range.startOffset > 0
      ? editor.value.childNodes[range.startOffset - 1]
      : null
  if (!isChip(chip)) return
  event.preventDefault()
  chip.remove()
}

function parts(): PromptPart[] {
  const root = editor.value
  if (!root) return []
  const order = new Map<string, number>()
  const counts = { image: 0, video: 0, audio: 0 }
  for (const asset of props.assets) {
    counts[asset.kind] += 1
    order.set(asset.id, counts[asset.kind])
  }
  const result: PromptPart[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent) result.push({ type: 'text', text: node.textContent })
      return
    }
    if (isChip(node)) {
      const index = order.get(node.dataset.assetId || '')
      const kind = node.dataset.kind === 'video' ? 'video' : node.dataset.kind === 'audio' ? 'audio' : 'image'
      if (index) result.push({ type: kind, index })
      return
    }
    node.childNodes.forEach(walk)
  }
  root.childNodes.forEach(walk)
  return result
}

defineExpose({ parts })
</script>

<template>
  <div class="relative">
    <div
      ref="editor"
      class="video-prompt bg-background min-h-24 border px-2 py-1.5 text-sm outline-none"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      aria-label="提示词"
      data-placeholder="输入 @ 引用素材"
      @input="refreshPicker"
      @keyup="refreshPicker"
      @click="refreshPicker"
      @keydown="onKeydown"
    />
    <div
      v-if="picker"
      class="bg-popover absolute z-20 min-w-40 border p-1"
      :style="{ top: `${picker.top}px`, left: `${picker.left}px`, borderRadius: 'var(--ds-card-radius)' }"
      role="listbox"
      aria-label="引用素材"
    >
      <p v-if="!assets.length" class="text-muted-foreground px-2 py-1 text-xs">还没有参考素材</p>
      <p v-else-if="!pickerItems.length" class="text-muted-foreground px-2 py-1 text-xs">没有匹配</p>
      <Button
        v-for="asset in pickerItems"
        :key="asset.id"
        type="button"
        variant="ghost"
        class="h-auto w-full justify-start gap-2 px-2 py-1"
        role="option"
        @mousedown.prevent="insertChip(asset)"
      >
        <img v-if="asset.preview" :src="asset.preview" alt="" class="size-8 object-cover" />
        {{ asset.label }}
      </Button>
      <Button type="button" variant="ghost" class="text-muted-foreground h-auto w-full justify-start px-2 py-1 text-xs" @mousedown.prevent="picker = null">保留 @</Button>
    </div>
  </div>
</template>

<style scoped>
.video-prompt {
  border-radius: var(--ds-card-radius);
  white-space: pre-wrap;
}
.video-prompt:empty::before {
  content: attr(data-placeholder);
  color: var(--muted-foreground);
}
.video-mention {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  margin-inline: 0.125rem;
  padding: 0 0.25rem;
  border: 1px solid var(--border);
  border-radius: var(--ds-card-radius);
  background: var(--muted);
  vertical-align: middle;
  user-select: none;
}
.video-mention img {
  width: 1rem;
  height: 1rem;
  object-fit: cover;
}
</style>
