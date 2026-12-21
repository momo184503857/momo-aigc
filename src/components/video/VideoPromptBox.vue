<script setup lang="ts">
import { ref, watch } from 'vue'
import { Button } from '@/components/design-system/primitives/button'
import { parsePromptToSegments, type PromptPart } from './promptParts'

export interface MentionAsset {
  id: string
  kind: 'image' | 'video' | 'audio'
  label: string
  preview: string
}

const props = withDefaults(defineProps<{
  assets: MentionAsset[]
  placeholder?: string
}>(), {
  placeholder: '描述画面运镜、光影与剧情，输入 @ 或点击上方素材引用…（⌘↵ 开拍）',
})

const emit = defineEmits<{
  change: [payload: { charCount: number; hasContent: boolean }]
  submit: []
}>()

const editor = ref<HTMLDivElement>()
const picker = ref<{ query: string; top: number; left: number } | null>(null)
const pickerItems = ref<MentionAsset[]>([])
const mention = ref<{ node: Text; at: number; end: number } | null>(null)

function isChip(node: Node | null): node is HTMLElement {
  return !!node && node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).dataset.assetId != null
}

function notifyChange() {
  const current = parts()
  const textLen = current.reduce((acc, part) => {
    if (part.type === 'text') return acc + Array.from(part.text || '').length
    return acc + 3
  }, 0)
  const hasContent = current.some((part) => part.type !== 'text' || (part.text || '').trim().length > 0)
  emit('change', { charCount: textLen, hasContent })
}

function createChipElement(asset: MentionAsset): HTMLSpanElement {
  const chip = document.createElement('span')
  chip.contentEditable = 'false'
  chip.className = 'vs-mention-chip'
  chip.dataset.assetId = asset.id
  chip.dataset.kind = asset.kind
  chip.setAttribute('role', 'img')
  chip.setAttribute('aria-label', asset.label)
  if (asset.preview) {
    const img = document.createElement('img')
    img.src = asset.preview
    img.alt = ''
    chip.append(img)
  }
  const label = document.createElement('span')
  label.dataset.chipLabel = ''
  label.textContent = asset.label
  chip.append(label)
  return chip
}

function syncLabels() {
  const root = editor.value
  if (!root) return
  const known = new Map(props.assets.map((asset) => [asset.id, asset]))
  let mutated = false
  for (const chip of [...root.querySelectorAll<HTMLElement>('[data-asset-id]')]) {
    const asset = known.get(chip.dataset.assetId || '')
    if (!asset) {
      chip.remove()
      mutated = true
      continue
    }
    const label = chip.querySelector('[data-chip-label]')
    if (label) label.textContent = asset.label
    const img = chip.querySelector('img')
    if (img && asset.preview) img.src = asset.preview
  }
  if (mutated) notifyChange()
}

watch(() => props.assets.map((asset) => `${asset.id}:${asset.label}:${asset.preview}`).join('|'), syncLabels)

function refreshPicker() {
  notifyChange()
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
  picker.value = { query, top: caret.bottom - host.top + 6, left: Math.max(0, caret.left - host.left) }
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
  const chip = createChipElement(asset)
  const after = document.createTextNode(rest.startsWith(' ') ? rest : ` ${rest}`)
  mark.node.parentNode.insertBefore(chip, mark.node.nextSibling)
  mark.node.parentNode.insertBefore(after, chip.nextSibling)
  picker.value = null
  mention.value = null
  placeCaretAfter(after)
  root.focus()
  notifyChange()
}

function insertAsset(asset: MentionAsset) {
  const root = editor.value
  if (!root) return
  const chip = createChipElement(asset)
  const space = document.createTextNode(' ')
  const selection = window.getSelection()
  if (selection?.rangeCount && root.contains(selection.anchorNode)) {
    const range = selection.getRangeAt(0)
    range.deleteContents()
    range.insertNode(space)
    range.insertNode(chip)
    placeCaretAfter(space)
  } else {
    root.append(chip, space)
    placeCaretAfter(space)
  }
  picker.value = null
  mention.value = null
  root.focus()
  notifyChange()
}

function setText(value: string) {
  const root = editor.value
  if (!root) return
  root.textContent = value
  picker.value = null
  mention.value = null
  notifyChange()
}

function setRichPrompt(value: string, overrideAssets?: MentionAsset[]) {
  const root = editor.value
  if (!root) return
  root.innerHTML = ''
  const segments = parsePromptToSegments(value, overrideAssets ?? props.assets)
  for (const segment of segments) {
    if (segment.type === 'text') {
      root.append(document.createTextNode(segment.text))
    } else {
      root.append(createChipElement(segment.asset))
    }
  }
  picker.value = null
  mention.value = null
  notifyChange()
}

function focusEnd() {
  const root = editor.value
  if (!root) return
  root.focus()
  const range = document.createRange()
  range.selectNodeContents(root)
  range.collapse(false)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function clear() {
  setText('')
}

function onKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    picker.value = null
    emit('submit')
    return
  }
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
  notifyChange()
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
  const pushText = (text: string) => {
    if (!text) return
    const last = result[result.length - 1]
    if (last && last.type === 'text') last.text = `${last.text || ''}${text}`
    else result.push({ type: 'text', text })
  }
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent) pushText(node.textContent)
      return
    }
    if (isChip(node)) {
      const index = order.get(node.dataset.assetId || '')
      const kind = node.dataset.kind === 'video' ? 'video' : node.dataset.kind === 'audio' ? 'audio' : 'image'
      if (index) result.push({ type: kind, index })
      return
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as HTMLElement).tagName
      if (tag === 'BR') {
        pushText('\n')
        return
      }
      if ((tag === 'DIV' || tag === 'P') && result.length > 0) {
        const last = result[result.length - 1]
        if (!last || last.type !== 'text' || !(last.text || '').endsWith('\n')) pushText('\n')
      }
    }
    node.childNodes.forEach(walk)
  }
  root.childNodes.forEach(walk)
  return result
}

defineExpose({ parts, insertAsset, setText, setRichPrompt, focusEnd, clear })
</script>

<template>
  <div class="vs-prompt-box-wrap relative">
    <div
      ref="editor"
      class="video-prompt outline-none"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      aria-label="提示词"
      :data-placeholder="placeholder"
      @input="refreshPicker"
      @keyup="refreshPicker"
      @click="refreshPicker"
      @keydown="onKeydown"
    />
    <div
      v-if="picker"
      class="vs-mention-picker"
      :style="{ top: `${picker.top}px`, left: `${picker.left}px` }"
      role="listbox"
      aria-label="引用素材"
    >
      <p v-if="!assets.length" class="px-2 py-1 text-xs">还没有参考素材</p>
      <p v-else-if="!pickerItems.length" class="px-2 py-1 text-xs">没有匹配素材</p>
      <Button
        v-for="asset in pickerItems"
        :key="asset.id"
        type="button"
        variant="ghost"
        class="vs-mention-option"
        role="option"
        @mousedown.prevent="insertChip(asset)"
      >
        <img v-if="asset.preview" :src="asset.preview" alt="" class="vs-mention-option-thumb" />
        {{ asset.label }}
      </Button>
      <Button
        type="button"
        variant="ghost"
        class="vs-mention-option text-xs"
        @mousedown.prevent="picker = null"
      >
        保留 @ 字符
      </Button>
    </div>
  </div>
</template>

<style scoped>
.video-prompt {
  white-space: pre-wrap;
  word-break: break-word;
}
.video-prompt:empty::before {
  content: attr(data-placeholder);
  pointer-events: none;
}
</style>
