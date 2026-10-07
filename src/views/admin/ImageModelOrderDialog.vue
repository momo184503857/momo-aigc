<script setup lang="ts">
import { ref, watch } from 'vue'
import { ArrowUp, ArrowDown, GripVertical, LoaderCircle } from '@lucide/vue'
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/design-system'
import { aiConfigApi, type LogicalModelRow } from '@/services/aiConfigApi'

const props = defineProps<{ open: boolean; models: LogicalModelRow[] }>()
const emit = defineEmits<{ 'update:open': [boolean]; saved: [] }>()
const draft = ref<LogicalModelRow[]>([])
const dragging = ref<string>()
const saving = ref(false)
const error = ref('')
watch(() => props.open, open => {
  if (open) { draft.value = props.models.filter(model => model.kind === 'image').map(model => ({ ...model })); error.value = ''; dragging.value = undefined }
})
function move(code: string, destination: number) {
  if (saving.value) return
  const index = draft.value.findIndex(model => model.code === code)
  if (index < 0 || destination < 0 || destination >= draft.value.length || index === destination) return
  const [model] = draft.value.splice(index, 1)
  draft.value.splice(destination, 0, model!)
}
function drop(code: string) {
  if (dragging.value) move(dragging.value, draft.value.findIndex(model => model.code === code))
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
  if (row?.dataset.modelOrderCode) move(dragging.value, draft.value.findIndex(model => model.code === row.dataset.modelOrderCode))
}
async function save() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    await aiConfigApi.saveImageModelOrder(draft.value.map(model => model.code))
    emit('saved')
    emit('update:open', false)
  } catch (cause) {
    error.value = (cause as { response?: { data?: { error?: string } } }).response?.data?.error || '保存排序失败，请重试'
  } finally { saving.value = false }
}
</script>

<template>
  <Dialog :open="open" @update:open="!saving && emit('update:open', $event)">
    <DialogContent class="sm:max-w-xl" @interact-outside="saving && $event.preventDefault()" @escape-key-down="saving && $event.preventDefault()">
      <DialogHeader>
        <DialogTitle>模型排序</DialogTitle>
        <DialogDescription>拖动模型调整顺序，保存后生图模型选择框将按此顺序显示。停用的模型不会在用户端显示。</DialogDescription>
      </DialogHeader>
      <ol class="space-y-2" aria-label="生图模型显示顺序">
        <li v-for="(model, index) in draft" :key="model.code" :data-model-order-code="model.code" :draggable="!saving"
          class="flex items-center gap-2 rounded-lg border bg-card p-2" :class="dragging === model.code ? 'border-primary bg-accent' : ''"
          @dragstart="dragging = model.code; $event.dataTransfer?.setData('text/plain', model.code)" @dragover.prevent @drop.prevent="drop(model.code)" @dragend="dragging = undefined">
          <Button variant="ghost" size="icon-sm" class="touch-none cursor-grab shrink-0" :disabled="saving" :aria-label="`拖动排序 ${model.name}`"
            @pointerdown.prevent="startPointer($event, model.code)" @pointermove="movePointer" @pointerup="dragging = undefined" @pointercancel="dragging = undefined"
            @keydown.up.prevent="move(model.code, index - 1)" @keydown.down.prevent="move(model.code, index + 1)">
            <GripVertical class="size-4" />
          </Button>
          <span class="w-5 shrink-0 text-center text-xs tabular-nums text-muted-foreground">{{ index + 1 }}</span>
          <div class="min-w-0 flex-1"><div class="font-medium">{{ model.name }}</div><div class="break-all text-xs text-muted-foreground">{{ model.code }}</div></div>
          <Badge v-if="model.status !== 'active'" variant="secondary">停用</Badge>
          <Button variant="ghost" size="icon-sm" :disabled="saving || index === 0" :aria-label="`上移 ${model.name}`" @click="move(model.code, index - 1)"><ArrowUp class="size-4" /></Button>
          <Button variant="ghost" size="icon-sm" :disabled="saving || index === draft.length - 1" :aria-label="`下移 ${model.name}`" @click="move(model.code, index + 1)"><ArrowDown class="size-4" /></Button>
        </li>
      </ol>
      <p v-if="!draft.length" class="text-sm text-muted-foreground">暂无生图模型</p>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="emit('update:open', false)">取消</Button>
        <Button :disabled="saving || !draft.length" @click="save"><LoaderCircle v-if="saving" class="size-4 animate-spin" />{{ saving ? '正在保存…' : '保存排序' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
