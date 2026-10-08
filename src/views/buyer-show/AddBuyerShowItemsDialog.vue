<script setup lang="ts">
import DsThumbnail from '@/components/design-system/composites/DsThumbnail.vue'
/**
 * AddBuyerShowItemsDialog — 「添加商品」：不用表格，直接上传商品主图做买家秀。
 *
 * 每张图一行（商品ID 默认取文件名，可改）；描述整批共用，预填一段可直接用的买家秀描述。
 * 确认后图片走 ossApi.upload 拿到地址，再追加到当前任务（appendItems，不归档旧任务）。
 */
import { onBeforeUnmount, ref, watch } from 'vue'
import { ImagePlus, LoaderCircle, Trash2 } from '@lucide/vue'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/design-system/primitives/dialog'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Label } from '@/components/design-system/primitives/label'
import { Textarea } from '@/components/design-system/primitives/textarea'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { ossApi } from '@/services/ossApi'
import { buyerShowBatchApi } from '@/services/buyerShowBatchApi'
import type { CreateBatchItem } from '@/services/buyerShowBatchApi'

const visible = defineModel<boolean>({ required: true })
const emit = defineEmits<{ added: [payload: { batchId: string; ids: number[]; items: CreateBatchItem[] }] }>()
const { warning, error } = useUiFeedback()

const MAX_ITEMS = 20
const DEFAULT_PROMPT = '参考图中的服装，生成一张真实买家秀照片：普通人在日常生活场景中穿着这件衣服，手机随手拍的自然光效果，构图随意真实，不要影棚感和过度修图，服装款式、颜色、图案与参考图保持一致。'

interface Row { id: number; file: File; previewUrl: string; productId: string }
const rows = ref<Row[]>([])
const prompt = ref(DEFAULT_PROMPT)
const submitting = ref(false)
const dragOver = ref(false)
let seq = 0

function addFiles(files: File[]) {
  const images = files.filter(f => f.type.startsWith('image/'))
  if (!images.length) return
  for (const file of images) {
    if (rows.value.length >= MAX_ITEMS) {
      warning(`一次最多添加 ${MAX_ITEMS} 个商品，更多请用表格导入`)
      break
    }
    rows.value.push({
      id: ++seq,
      file,
      previewUrl: URL.createObjectURL(file),
      productId: file.name.replace(/\.[^.]+$/, ''),
    })
  }
}

function pickFiles() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/webp'
  input.multiple = true
  input.onchange = () => addFiles(Array.from(input.files || []))
  input.click()
}

function removeRow(id: number) {
  const row = rows.value.find(r => r.id === id)
  if (row) URL.revokeObjectURL(row.previewUrl)
  rows.value = rows.value.filter(r => r.id !== id)
}

function handleDrop(e: DragEvent) {
  dragOver.value = false
  addFiles(Array.from(e.dataTransfer?.files || []))
}

// 弹窗打开期间支持 Ctrl+V 粘贴截图
function handlePaste(e: ClipboardEvent) {
  const files = Array.from(e.clipboardData?.files || [])
  if (files.length) addFiles(files)
}

function reset() {
  for (const row of rows.value) URL.revokeObjectURL(row.previewUrl)
  rows.value = []
  prompt.value = DEFAULT_PROMPT
}

watch(visible, (open) => {
  if (open) window.addEventListener('paste', handlePaste)
  else { window.removeEventListener('paste', handlePaste); if (!submitting.value) reset() }
})
onBeforeUnmount(() => { window.removeEventListener('paste', handlePaste); reset() })

async function submit() {
  const text = prompt.value.trim()
  if (!rows.value.length) { warning('请先添加商品图'); return }
  if (!text) { warning('请填写描述'); return }
  submitting.value = true
  try {
    const items: CreateBatchItem[] = []
    for (const row of rows.value) {
      const uploaded = await ossApi.upload(row.file, 'inputs')
      items.push({ productId: row.productId.trim() || row.file.name, mainImageUrl: uploaded.publicUrl, prompt: text })
    }
    const res = await buyerShowBatchApi.appendItems(items)
    emit('added', { batchId: res.data.data.batchId, ids: res.data.data.ids, items })
    visible.value = false
    reset()
  } catch (err) {
    error(err, '添加商品失败')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <Dialog :open="visible" @update:open="(v) => (visible = v)">
    <DialogContent class="sm:max-w-2xl" @pointer-down-outside.prevent>
      <DialogHeader>
        <DialogTitle>添加商品</DialogTitle>
        <DialogDescription>上传商品主图（可多选、拖入或粘贴），添加到当前任务后勾选生成。</DialogDescription>
      </DialogHeader>

      <div
        class="flex flex-col gap-4"
        :class="dragOver && 'ring-primary rounded-md ring-2'"
        @dragover.prevent="dragOver = true"
        @dragleave="dragOver = false"
        @drop.prevent="handleDrop"
      >
        <div v-if="rows.length === 0" class="flex flex-col items-center gap-3 rounded-md border border-dashed py-10">
          <ImagePlus class="text-muted-foreground size-8" aria-hidden="true" />
          <p class="text-muted-foreground text-sm">把商品图拖到这里，或 Ctrl+V 粘贴</p>
          <Button @click="pickFiles">选择商品图</Button>
        </div>

        <ul v-else class="flex max-h-72 flex-col gap-2 overflow-y-auto">
          <li v-for="row in rows" :key="row.id" class="flex items-center gap-3">
            <DsThumbnail :src="row.previewUrl" :alt="row.file.name" class="size-12 shrink-0 rounded-sm border object-cover" />
            <div class="grid min-w-0 flex-1 gap-1">
              <Label class="text-muted-foreground text-xs" :for="`bs-product-${row.id}`">商品ID / 名称</Label>
              <Input :id="`bs-product-${row.id}`" v-model="row.productId" :disabled="submitting" />
            </div>
            <Button variant="ghost" size="icon-sm" :disabled="submitting" aria-label="移除这张商品图" @click="removeRow(row.id)">
              <Trash2 />
            </Button>
          </li>
        </ul>
        <Button v-if="rows.length" variant="outline" size="sm" class="self-start" :disabled="submitting || rows.length >= MAX_ITEMS" @click="pickFiles">
          继续添加
        </Button>

        <div class="grid gap-1.5">
          <Label for="bs-quick-prompt">描述（所有商品共用，可修改）</Label>
          <Textarea id="bs-quick-prompt" v-model="prompt" :rows="3" :disabled="submitting" />
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" :disabled="submitting" @click="visible = false">取消</Button>
        <Button :disabled="submitting || rows.length === 0" @click="submit">
          <LoaderCircle v-if="submitting" class="animate-spin" />
          添加到任务{{ rows.length ? ` · ${rows.length} 个` : '' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
