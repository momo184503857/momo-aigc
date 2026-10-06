<script setup lang="ts">
import { computed } from 'vue'
import { Eraser, LoaderCircle, Plus, Undo2, X } from '@lucide/vue'
import { Button, Input, Slider, Textarea } from '@/components/design-system'
import { ceilCreditValue } from '@/types/adapter'
import { useDesignEditStore, type EditMode } from '../stores/designEditStore'
import type { Bounds } from '../types'

/** 编辑会话底部操作条：模式说明、参数（比例 / 笔刷 / 修改要求）、费用、取消与确认 */
const props = defineProps<{ unitPrice: number | null }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const edit = useDesignEditStore()

const TITLES: Record<EditMode, { title: string; hint: string; action: string }> = {
  crop: { title: '裁剪', hint: '拖动裁剪框或边角调整范围', action: '裁剪' },
  expand: { title: '扩图', hint: '拖动边框确定要延展的范围，灰色区域将由 AI 补全', action: '生成扩图' },
  erase: { title: '消除', hint: '用画笔涂抹要去掉的物体', action: '消除' },
  mark: { title: '局部修改', hint: '在图片上点选要修改的位置，再描述修改要求', action: '生成' },
  text: { title: '编辑文字', hint: '修改识别出的文字，未改动的保持原样', action: '生成' },
}

const info = computed(() => (edit.mode ? TITLES[edit.mode] : null))
const RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16']

const cost = computed(() => {
  if (edit.mode === 'crop' || props.unitPrice === null) return ''
  const c = ceilCreditValue(props.unitPrice)
  return c === 0 ? '免费' : `${c} 积分`
})

const canConfirm = computed(() => {
  if (edit.busy || !edit.target) return false
  if (edit.mode === 'erase') return edit.strokes.length > 0
  if (edit.mode === 'mark') return edit.points.length > 0 && edit.instruction.trim().length > 0
  if (edit.mode === 'text') return edit.textBlocks.some((b) => b.text.trim() && b.next.trim() && b.next.trim() !== b.text.trim())
  return !!edit.rect
})

function parse(ratio: string) {
  const [w, h] = ratio.split(':').map(Number)
  return w / h
}

/** 裁剪：图片内最大的指定比例框；扩图：包住图片的最小指定比例框 */
function applyRatio(ratio: string | null) {
  const t = edit.target
  if (!t) return
  const box: Bounds = { x: t.x, y: t.y, width: t.width, height: t.height }
  if (!ratio) { edit.rect = edit.mode === 'crop' ? box : grow(box, 1.5); return }
  const r = parse(ratio)
  let width: number
  let height: number
  if (edit.mode === 'crop') {
    width = Math.min(box.width, box.height * r)
    height = width / r
  } else {
    width = Math.max(box.width, box.height * r)
    height = width / r
    if (height < box.height) { height = box.height; width = height * r }
  }
  edit.rect = { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height }
}

function grow(box: Bounds, k: number): Bounds {
  return { x: box.x - (box.width * (k - 1)) / 2, y: box.y - (box.height * (k - 1)) / 2, width: box.width * k, height: box.height * k }
}
</script>

<template>
  <div v-if="info" class="design-edit-bar ds-panel" role="toolbar" :aria-label="info.title" @pointerdown.stop @keydown.stop>
    <div class="design-edit-bar__head">
      <strong>{{ info.title }}</strong>
      <span class="ds-caption">{{ info.hint }}</span>
    </div>

    <div v-if="edit.mode === 'crop' || edit.mode === 'expand'" class="design-edit-bar__row">
      <Button variant="outline" size="xs" @click="applyRatio(null)">{{ edit.mode === 'crop' ? '原图' : '四周 1.5 倍' }}</Button>
      <Button v-for="r in RATIOS" :key="r" variant="outline" size="xs" @click="applyRatio(r)">{{ r }}</Button>
    </div>

    <Input
      v-if="edit.mode === 'expand'"
      v-model="edit.instruction"
      maxlength="200"
      aria-label="延展内容描述"
      placeholder="（可选）描述延展区域的内容，如：延伸出海滩和天空"
    />

    <div v-if="edit.mode === 'erase'" class="design-edit-bar__row">
      <div class="design-edit-bar__brush">
        <span class="ds-caption">笔刷</span>
        <Slider
          :model-value="[edit.brushSize]" :min="8" :max="120" :step="2" aria-label="笔刷大小"
          @update:model-value="(v) => { if (v?.[0]) edit.brushSize = v[0] }"
        />
      </div>
      <Button variant="ghost" size="sm" :disabled="!edit.strokes.length" @click="edit.strokes.pop()"><Undo2 />撤销一笔</Button>
      <Button variant="ghost" size="sm" :disabled="!edit.strokes.length" @click="edit.strokes = []"><Eraser />清空</Button>
    </div>

    <template v-if="edit.mode === 'mark'">
      <div class="design-edit-bar__row">
        <span class="ds-caption">已标记 {{ edit.points.length }} 处</span>
        <Button variant="ghost" size="sm" :disabled="!edit.points.length" @click="edit.points.pop()"><Undo2 />撤销</Button>
      </div>
      <Textarea
        v-model="edit.instruction"
        :rows="2"
        maxlength="500"
        aria-label="修改要求"
        placeholder="描述修改要求，例如：1 号位置换成一杯抹茶拿铁，2 号位置加一片柠檬"
      />
    </template>

    <template v-if="edit.mode === 'text'">
      <p v-if="edit.analyzing" class="design-edit-bar__status ds-caption"><LoaderCircle class="size-3.5 animate-spin" />正在识别图中文字…</p>
      <p v-else-if="edit.analyzeError" class="design-edit-bar__status design-edit-bar__status--error">{{ edit.analyzeError }}，可手动添加要替换的文字</p>
      <div class="design-edit-bar__texts">
        <div v-for="(b, i) in edit.textBlocks" :key="i" class="design-edit-bar__text-row">
          <span class="design-edit-bar__index">{{ i + 1 }}</span>
          <Input v-model="b.text" :readonly="!!b.bbox" placeholder="原文字" aria-label="原文字" />
          <span class="ds-caption">→</span>
          <Input v-model="b.next" placeholder="新文字" aria-label="新文字" />
          <Button v-if="!b.bbox" variant="ghost" size="icon-sm" aria-label="删除这一行" @click="edit.textBlocks.splice(i, 1)"><X /></Button>
        </div>
      </div>
      <div v-if="!edit.analyzing" class="design-edit-bar__row">
        <Button variant="ghost" size="sm" @click="edit.textBlocks.push({ text: '', next: '' })"><Plus />手动添加</Button>
      </div>
    </template>

    <div class="design-edit-bar__footer">
      <span v-if="cost" class="ds-caption">将消耗 {{ cost }}</span>
      <Button variant="outline" :disabled="edit.busy" @click="emit('cancel')">取消</Button>
      <Button :disabled="!canConfirm" @click="emit('confirm')">
        <LoaderCircle v-if="edit.busy" class="animate-spin" />{{ info.action }}
      </Button>
    </div>
  </div>
</template>

<style scoped>
.design-edit-bar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(520px, calc(100% - 32px));
  padding: 12px 14px;
  box-shadow: var(--ds-shadow);
}

.design-edit-bar__head {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.design-edit-bar__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}


.design-edit-bar__brush {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-right: auto;
}

.design-edit-bar__brush [data-slot='slider'] { width: 160px; }


.design-edit-bar__status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
}

.design-edit-bar__status--error {
  color: var(--destructive);
  font-size: var(--ds-font-small, 12px);
}

.design-edit-bar__texts {
  display: flex;
  max-height: 220px;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
}

.design-edit-bar__text-row {
  display: flex;
  align-items: center;
  gap: 6px;
}


.design-edit-bar__index {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--primary);
  color: var(--primary-foreground);
  font-size: 11px;
}

.design-edit-bar__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.design-edit-bar__footer .ds-caption { margin-right: auto; }
</style>
