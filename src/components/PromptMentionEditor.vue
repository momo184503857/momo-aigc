<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  blocksToPrompt,
  mentionLabel,
  normalizeMentionPrompt,
  promptToBlocks,
  type MentionBlock,
  type MentionImage,
} from '@/utils/imageMentionPrompt'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  modelValue: string
  images: Array<MentionImage & { src: string; label: string }>
  invalid?: boolean
  placeholder?: string
}>(), {
  invalid: false,
  placeholder: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const editorEl = ref<HTMLElement | null>(null)
const menuEl = ref<HTMLElement | null>(null)
const portalEl = ref<HTMLElement | null>(null)
const open = ref(false)
const query = ref('')
const activeIndex = ref(0)
const menuStyle = ref({ top: '0px', left: '0px' })
const empty = ref(true)

const filtered = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return props.images
    .map((image, index) => ({ image, index, label: mentionLabel(index) }))
    .filter((item) => {
      if (!keyword) return true
      const name = `图片${item.index + 1}`
      return name.includes(keyword)
        || item.label.toLowerCase().includes(keyword)
        || item.image.label.toLowerCase().includes(keyword)
    })
})

const activeId = computed(() => {
  const item = filtered.value[activeIndex.value]
  return item ? `mention-option-${item.image.id}` : undefined
})

watch(() => props.modelValue, (value) => {
  if (!editorEl.value || value === currentPlain()) return
  renderPrompt(value)
})

watch(() => props.images.map((image) => `${image.id}\0${image.src}`).join('\n'), () => {
  if (!editorEl.value) return
  refreshChips()
})

watch(filtered, (items) => {
  if (activeIndex.value > items.length - 1) activeIndex.value = 0
})

onMounted(() => {
  portalEl.value = editorEl.value?.closest('.ds-theme') ?? document.body
  renderPrompt(props.modelValue)
  document.addEventListener('pointerdown', onPointerDown)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', onPointerDown)
  window.removeEventListener('scroll', placeMenu, true)
  window.removeEventListener('resize', placeMenu)
})

watch(open, (value) => {
  if (value) {
    window.addEventListener('scroll', placeMenu, true)
    window.addEventListener('resize', placeMenu)
    void nextTick(placeMenu)
  } else {
    window.removeEventListener('scroll', placeMenu, true)
    window.removeEventListener('resize', placeMenu)
  }
})

function currentPlain(): string {
  const root = editorEl.value
  if (!root) return props.modelValue
  return normalizeMentionPrompt(blocksToPrompt(readBlocks(root), props.images))
}

function emitFromDom() {
  syncEmpty()
  const next = currentPlain()
  if (next !== props.modelValue) emit('update:modelValue', next)
}

function syncEmpty() {
  empty.value = currentPlain() === ''
}

function renderPrompt(value: string) {
  const root = editorEl.value
  if (!root) return
  root.replaceChildren()
  for (const block of promptToBlocks(value, props.images)) {
    root.append(block.type === 'text' ? document.createTextNode(block.text) : createChip(block.imageId))
  }
  syncEmpty()
}

function createChip(imageId: string): HTMLElement {
  const index = props.images.findIndex((image) => image.id === imageId)
  const image = props.images[index]
  const chip = document.createElement('span')
  chip.className = 'ds-mention-chip'
  chip.contentEditable = 'false'
  chip.draggable = false
  chip.dataset.mentionId = imageId
  chip.setAttribute('role', 'img')
  const thumb = document.createElement('img')
  thumb.alt = ''
  thumb.draggable = false
  thumb.src = image?.src || ''
  const label = document.createElement('span')
  label.dataset.mentionLabel = ''
  const text = index >= 0 ? mentionLabel(index) : ''
  label.textContent = text
  chip.setAttribute('aria-label', text)
  chip.append(thumb, label)
  return chip
}

function refreshChips() {
  const root = editorEl.value
  if (!root) return
  for (const chip of [...root.querySelectorAll<HTMLElement>('[data-mention-id]')]) {
    const index = props.images.findIndex((image) => image.id === chip.dataset.mentionId)
    if (index < 0) {
      chip.remove()
      continue
    }
    const text = mentionLabel(index)
    const label = chip.querySelector<HTMLElement>('[data-mention-label]')
    if (label && label.textContent !== text) label.textContent = text
    chip.setAttribute('aria-label', text)
    const thumb = chip.querySelector('img')
    const src = props.images[index]?.src || ''
    if (thumb && thumb.getAttribute('src') !== src) thumb.src = src
  }
  emitFromDom()
}

function readBlocks(root: HTMLElement): MentionBlock[] {
  const blocks: MentionBlock[] = []
  const pushText = (text: string) => {
    if (!text) return
    const prev = blocks[blocks.length - 1]
    if (prev?.type === 'text') prev.text += text
    else blocks.push({ type: 'text', text })
  }
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushText((node.textContent || '').replace(/\u200B/g, '').replace(/\u00A0/g, ' '))
      return
    }
    if (!(node instanceof HTMLElement)) return
    if (node.dataset.mentionId) {
      blocks.push({ type: 'mention', imageId: node.dataset.mentionId })
      return
    }
    if (node.tagName === 'BR') {
      pushText('\n')
      return
    }
    const block = node.tagName === 'DIV' || node.tagName === 'P'
    if (block) {
      if (blocks.length) pushText('\n')
      if (node.childNodes.length === 1 && node.firstChild instanceof HTMLBRElement) return
    }
    node.childNodes.forEach(walk)
  }
  root.childNodes.forEach(walk)
  return blocks
}

function triggerBeforeCaret(): { node: Text; from: number; to: number; query: string } | null {
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed || !editorEl.value) return null
  const range = selection.getRangeAt(0)
  if (!editorEl.value.contains(range.startContainer)) return null
  if (range.startContainer.nodeType !== Node.TEXT_NODE) return null
  const node = range.startContainer as Text
  const before = (node.textContent || '').slice(0, range.startOffset)
  const match = /[@＠]([^\s@＠]*)$/.exec(before)
  if (!match) return null
  return { node, from: range.startOffset - match[0].length, to: range.startOffset, query: match[1] }
}

function syncPicker() {
  const trigger = triggerBeforeCaret()
  if (!trigger) {
    open.value = false
    return
  }
  if (query.value !== trigger.query) activeIndex.value = 0
  query.value = trigger.query
  open.value = true
}

function placeMenu() {
  const selection = window.getSelection()
  const editor = editorEl.value
  if (!editor) return
  let rect = editor.getBoundingClientRect()
  if (selection?.rangeCount && editor.contains(selection.anchorNode)) {
    const range = selection.getRangeAt(0).cloneRange()
    range.collapse(true)
    const caret = range.getBoundingClientRect()
    if (caret.width || caret.height) rect = caret
  }
  const width = 280
  const height = Math.min(menuEl.value?.offsetHeight || 240, 280)
  const below = window.innerHeight - rect.bottom
  const top = below < height + 8 && rect.top > below ? rect.top - height - 6 : rect.bottom + 6
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
  menuStyle.value = { top: `${Math.max(8, top)}px`, left: `${left}px` }
}

function insertMention(imageId: string) {
  const editor = editorEl.value
  const trigger = triggerBeforeCaret()
  if (!editor || !trigger) return
  const range = document.createRange()
  range.setStart(trigger.node, trigger.from)
  range.setEnd(trigger.node, trigger.to)
  range.deleteContents()
  const spacer = document.createTextNode('\u200B')
  range.insertNode(spacer)
  const chip = createChip(imageId)
  spacer.before(chip)
  const caret = document.createRange()
  caret.setStart(spacer, spacer.textContent?.length || 0)
  caret.collapse(true)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(caret)
  open.value = false
  emitFromDom()
  editor.focus()
}

function adjacentChip(direction: 'back' | 'forward'): HTMLElement | null {
  const selection = window.getSelection()
  const editor = editorEl.value
  if (!selection?.rangeCount || !selection.isCollapsed || !editor) return null
  const range = selection.getRangeAt(0)
  if (!editor.contains(range.startContainer)) return null
  let node: Node | null = range.startContainer
  let offset = range.startOffset
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent || ''
    const skipped = direction === 'back' ? text.slice(0, offset) : text.slice(offset)
    if (skipped.replace(/\u200B/g, '') !== '') return null
    node = direction === 'back' ? node.previousSibling : node.nextSibling
  } else {
    node = direction === 'back' ? node.childNodes[offset - 1] ?? null : node.childNodes[offset] ?? null
  }
  while (node && node.nodeType === Node.TEXT_NODE && !(node.textContent || '').replace(/\u200B/g, '')) {
    node = direction === 'back' ? node.previousSibling : node.nextSibling
  }
  return node instanceof HTMLElement && node.dataset.mentionId ? node : null
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.key === 'Process') return
  if (open.value && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault()
    const count = filtered.value.length
    if (!count) return
    activeIndex.value = event.key === 'ArrowDown'
      ? (activeIndex.value + 1) % count
      : (activeIndex.value - 1 + count) % count
    void nextTick(() => menuEl.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }))
    return
  }
  if (open.value && event.key === 'Enter' && filtered.value.length) {
    event.preventDefault()
    const item = filtered.value[activeIndex.value] ?? filtered.value[0]
    if (item) insertMention(item.image.id)
    return
  }
  if (open.value && event.key === 'Escape') {
    event.preventDefault()
    open.value = false
    return
  }
  if (event.key !== 'Backspace' && event.key !== 'Delete') return
  const chip = adjacentChip(event.key === 'Backspace' ? 'back' : 'forward')
  if (!chip) return
  event.preventDefault()
  const spacer = event.key === 'Backspace' ? chip.nextSibling : chip.previousSibling
  chip.remove()
  if (spacer?.nodeType === Node.TEXT_NODE && !(spacer.textContent || '').replace(/\u200B/g, '')) spacer.remove()
  emitFromDom()
  syncPicker()
}

function onPaste(event: ClipboardEvent) {
  event.preventDefault()
  const text = event.clipboardData?.getData('text/plain') ?? ''
  if (!text || !editorEl.value) return
  const selection = window.getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  if (!editorEl.value.contains(range.startContainer)) return
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  const caret = document.createRange()
  caret.setStart(node, node.textContent?.length || 0)
  caret.collapse(true)
  selection.removeAllRanges()
  selection.addRange(caret)
  emitFromDom()
  syncPicker()
}

function onPointerDown(event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Node)) return
  if (editorEl.value?.contains(target) || menuEl.value?.contains(target)) return
  open.value = false
}

function onMenuPointerDown(event: Event) {
  event.preventDefault()
}
</script>

<template>
  <div class="ds-textarea-with-footer">
    <div
      ref="editorEl"
      v-bind="$attrs"
      data-slot="textarea"
      class="ds-mention-editor"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      aria-required="true"
      aria-autocomplete="list"
      :aria-invalid="invalid || undefined"
      :aria-expanded="open"
      aria-controls="free-gen-mention-list"
      :aria-activedescendant="open ? activeId : undefined"
      :data-placeholder="placeholder"
      :data-empty="empty ? 'true' : undefined"
      @input="emitFromDom(); syncPicker()"
      @keydown="onKeydown"
      @paste="onPaste"
      @click="syncPicker"
      @compositionend="emitFromDom(); syncPicker()"
    />
    <div class="ds-textarea-footer"><slot name="footer" /></div>
  </div>
  <Teleport v-if="open && portalEl" :to="portalEl">
    <div
      id="free-gen-mention-list"
      ref="menuEl"
      class="ds-mention-menu"
      role="listbox"
      aria-label="参考图"
      :style="menuStyle"
      @mousedown="onMenuPointerDown"
    >
      <p v-if="!images.length" class="ds-mention-empty">还没有参考图</p>
      <p v-else-if="!filtered.length" class="ds-mention-empty">没有匹配的参考图</p>
      <div
        v-for="(item, index) in filtered"
        :id="`mention-option-${item.image.id}`"
        :key="item.image.id"
        class="ds-mention-option"
        role="option"
        :aria-selected="index === activeIndex"
        :data-active="index === activeIndex ? 'true' : undefined"
        @mouseenter="activeIndex = index"
        @click="insertMention(item.image.id)"
      >
        <img :src="item.image.src" alt="" />
        <span class="ds-mention-option-copy">
          <span class="ds-mention-option-label">{{ item.label }}</span>
          <span v-if="item.image.label && item.image.label !== item.label" class="ds-mention-option-file">{{ item.image.label }}</span>
        </span>
      </div>
    </div>
  </Teleport>
</template>
