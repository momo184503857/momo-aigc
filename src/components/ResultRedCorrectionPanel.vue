<script setup lang="ts">
import { Button, Input, Label, Slider } from '@/components/design-system'
import { LoaderCircle, RotateCcw, X } from '@lucide/vue'
defineProps<{ a: number; b: number; busy: boolean; error: string; corrected: boolean; parametersChanged: boolean }>()
const emit = defineEmits<{
  'update:a': [number]; 'update:b': [number]; process: []; reset: []; close: []
}>()
function setAxis(axis: 'a' | 'b', value: string | number) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return
  const bounded = Math.max(-15, Math.min(15, Math.round(numeric * 10) / 10))
  if (axis === 'a') emit('update:a', bounded)
  else emit('update:b', bounded)
}
</script>

<template>
  <aside class="red-correction-panel" aria-label="一键去红参数" :aria-busy="busy">
    <div class="red-panel-header flex items-center justify-between gap-2">
      <h4 class="font-semibold">一键去红参数</h4>
      <Button variant="ghost" size="icon-sm" aria-label="收起去红参数" @click="emit('close')"><X class="size-4" /></Button>
    </div>
    <div class="red-panel-axis">
      <div class="flex items-center justify-between gap-2">
        <Label for="compare-red-a">A 轴</Label>
        <Input id="compare-red-a" type="number" class="w-20" :min="-15" :max="15" :step="0.1" :model-value="a" :disabled="busy" @update:model-value="setAxis('a', $event)" />
      </div>
      <Slider thumb-label="A 轴去红强度" :min="-15" :max="15" :step="0.1" :model-value="[a]" :disabled="busy" @update:model-value="setAxis('a', $event?.[0] ?? 0)" />
      <div class="flex justify-between text-xs text-muted-foreground"><span>绿（减红）</span><span>红（增红）</span></div>
      <p class="text-xs text-muted-foreground">建议 -2.2，可根据偏红程度调整</p>
    </div>
    <div class="red-panel-axis">
      <div class="flex items-center justify-between gap-2">
        <Label for="compare-red-b">B 轴</Label>
        <Input id="compare-red-b" type="number" class="w-20" :min="-15" :max="15" :step="0.1" :model-value="b" :disabled="busy" @update:model-value="setAxis('b', $event)" />
      </div>
      <Slider thumb-label="B 轴去黄强度" :min="-15" :max="15" :step="0.1" :model-value="[b]" :disabled="busy" @update:model-value="setAxis('b', $event?.[0] ?? 0)" />
      <div class="flex justify-between text-xs text-muted-foreground"><span>蓝（减黄）</span><span>黄（增黄）</span></div>
      <p class="text-xs text-muted-foreground">建议 0</p>
    </div>
    <div class="red-panel-actions">
      <Button :disabled="busy" @click="emit('process')"><LoaderCircle v-if="busy" class="size-4 animate-spin" />{{ busy ? '正在去红…' : '去红' }}</Button>
      <Button variant="outline" :disabled="busy || !corrected" @click="emit('reset')"><RotateCcw class="size-4" />还原原图</Button>
    </div>
    <p role="status" aria-live="polite" class="red-panel-status text-xs leading-relaxed" :class="error ? 'text-destructive' : 'text-muted-foreground'">
      {{ error || (busy ? '正在处理当前结果图…' : parametersChanged ? '参数已修改，点击“去红”更新结果' : corrected ? '处理完成，点击下方“下载”保存去红结果' : '点击“去红”处理当前结果图') }}
    </p>
  </aside>
</template>

<style scoped>
.red-correction-panel { display:flex; flex-direction:column; gap:var(--ds-space-4); min-width:0; padding:var(--ds-space-4); border:1px solid var(--border); border-radius:var(--ds-space-4); background:var(--card); }
.red-panel-axis,.red-panel-actions { display:flex; flex-direction:column; gap:var(--ds-space-4); }
@media(max-width:900px),(max-height:740px) {
  .red-correction-panel { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:var(--ds-space-2) var(--ds-space-3); padding:var(--ds-space-3); }
  .red-panel-header,.red-panel-actions,.red-panel-status { grid-column:1 / -1; }
  .red-panel-axis { gap:var(--ds-space-2); }
  .red-panel-actions { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:var(--ds-space-2); }
}
</style>
