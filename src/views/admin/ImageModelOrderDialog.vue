<script setup lang="ts">
import { ref, watch } from 'vue'
import { ArrowUp, ArrowDown, GripVertical, LoaderCircle } from '@lucide/vue'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/design-system'
import { aiConfigApi, type LogicalModelRow } from '@/services/aiConfigApi'

const props = defineProps<{ open: boolean; models: LogicalModelRow[] }>()
const emit = defineEmits<{ 'update:open': [boolean]; saved: [] }>()
const draft = ref<LogicalModelRow[]>([])
const dragging = ref<string>()
const saving = ref(false)
const error = ref('')

watch(() => props.open, (open) => {
  if (open) {
    draft.value = props.models.filter((model) => model.kind === 'image').map((model) => ({ ...model }))
    error.value = ''
    dragging.value = undefined
  }
})

function move(code: string, destination: number) {
  if (saving.value) return
  const index = draft.value.findIndex((model) => model.code === code)
  if (index < 0 || destination < 0 || destination >= draft.value.length || index === destination) return
  const [model] = draft.value.splice(index, 1)
  draft.value.splice(destination, 0, model!)
}

function drop(code: string) {
  if (dragging.value) move(dragging.value, draft.value.findIndex((model) => model.code === code))
  dragging.value = undefined
}

function startPointer(event: PointerEvent, code: string) {
  if (saving.value) return
  dragging.value = code
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function movePointer(event: PointerEvent) {
  if (!dragging.value || !(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return
  const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-model-order-code]')
  if (row?.dataset.modelOrderCode) move(dragging.value, draft.value.findIndex((model) => model.code === row.dataset.modelOrderCode))
}

async function save() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    await aiConfigApi.saveImageModelOrder(draft.value.map((model) => model.code))
    emit('saved')
    emit('update:open', false)
  } catch (cause) {
    error.value = (cause as { response?: { data?: { error?: string } } }).response?.data?.error || '保存排序失败，请重试'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="!saving && emit('update:open', $event)">
    <DialogContent class="sm:max-w-xl" @interact-outside="saving && $event.preventDefault()" @escape-key-down="saving && $event.preventDefault()">
      <DialogHeader>
        <DialogTitle>生图模型显示顺序</DialogTitle>
        <DialogDescription>拖动模型或使用上下箭头调整顺序，保存后用户端模型选择器将同步生效。</DialogDescription>
      </DialogHeader>
      <ol class="flex max-h-96 flex-col gap-2 overflow-y-auto pr-1" aria-label="生图模型显示顺序">
        <li
          v-for="(model, index) in draft"
          :key="model.code"
          :data-model-order-code="model.code"
          :draggable="!saving"
          class="ac-route-row"
          :class="{ 'is-dragging': dragging === model.code }"
          @dragstart="dragging = model.code; $event.dataTransfer?.setData('text/plain', model.code)"
          @dragover.prevent
          @drop.prevent="drop(model.code)"
          @dragend="dragging = undefined"
        >
          <Button
            variant="ghost"
            size="icon-xs"
            class="touch-none cursor-grab shrink-0"
            :disabled="saving"
            :aria-label="`拖动排序 ${model.name}`"
            @pointerdown.prevent="startPointer($event, model.code)"
            @pointermove="movePointer"
            @pointerup="dragging = undefined"
            @pointercancel="dragging = undefined"
            @keydown.up.prevent="move(model.code, index - 1)"
            @keydown.down.prevent="move(model.code, index + 1)"
          >
            <GripVertical class="size-4" />
          </Button>
          <span class="ac-rank-badge shrink-0" :class="{ 'is-top': index === 0 }">{{ index + 1 }}</span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-medium">{{ model.name }}</div>
            <div class="ac-mono break-all text-xs text-muted-foreground">{{ model.code }}</div>
          </div>
          <span v-if="model.status !== 'active'" class="ac-pill no-dot">停用</span>
          <div class="flex shrink-0 items-center gap-1">
            <Button variant="outline" size="icon-xs" :disabled="saving || index === 0" :aria-label="`上移 ${model.name}`" @click="move(model.code, index - 1)">
              <ArrowUp class="size-3.5" />
            </Button>
            <Button variant="outline" size="icon-xs" :disabled="saving || index === draft.length - 1" :aria-label="`下移 ${model.name}`" @click="move(model.code, index + 1)">
              <ArrowDown class="size-3.5" />
            </Button>
          </div>
        </li>
      </ol>
      <p v-if="!draft.length" class="text-sm text-muted-foreground">暂无生图模型</p>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="emit('update:open', false)">取消</Button>
        <Button :disabled="saving || !draft.length" @click="save">
          <LoaderCircle v-if="saving" class="size-4 animate-spin" />
          {{ saving ? '正在保存…' : '保存排序' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
