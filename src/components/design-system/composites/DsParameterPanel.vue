<script setup lang="ts">
import { formatCredits } from '@/types/adapter'
import { computed } from 'vue'
import DsActionBar from './DsActionBar.vue'
import { Select, SelectContent, SelectItem, SelectTrigger } from '../primitives/select'
import { aspectUsage, resolutionLabel } from '@/configs/aspectPresets'
const props = withDefaults(defineProps<{
  label: string; busyLabel?: string; disabled?: boolean; busy?: boolean; reason?: string
  reasonTone?: 'default' | 'error'; reasonDisplay?: 'inline' | 'tooltip'
  modelId?: number; models?: { value: number; label: string; description?: string; prices?: Record<string, string>; unitPrices?: Record<string, number> }[]; modelsLoading?: boolean
  channels?: { value: string; label: string }[]; channelKey?: string
  aspectRatio?: string; aspectRatios?: string[]; count?: number; countOptions?: number[]
  estimatedImageCount?: number; taskCount?: number; resolution?: string; resolutions?: string[]
  showChannels?: boolean
  missingKeyReason?: string
}>(), {
  showChannels: true, reasonDisplay: 'tooltip', models: () => [], aspectRatios: () => [], resolutions: () => [],
  countOptions: () => [1, 2, 3, 4, 5], count: 1,
})
const emit = defineEmits<{
  submit: []; 'update:modelId': [value: number]; 'model-change': [value: number]
  'update:channelKey': [value: string]
  'update:aspectRatio': [value: string]; 'update:count': [value: number]
  'update:resolution': [value: string]; 'resolution-change': [value: string]
}>()
const actionLabel = computed(() => {
  const price = props.models.find(m => m.value === props.modelId)?.unitPrices?.[props.resolution || '']
  return price === undefined ? props.label : `${props.label} · ${formatCredits(price * (props.estimatedImageCount ?? props.taskCount ?? props.count))}`
})
const missingChannel = computed(() => !!props.channels && props.channels.length === 0)
const missingKeyText = computed(() => props.missingKeyReason || '请先在个人设置填写 ToAPIs Key')
const channelLabel = computed(() => props.channels?.find((channel) => channel.value === props.channelKey)?.label || (props.channels?.length ? '选择渠道' : '未填写 Key'))
function selectModel(value: string) {
  const id = Number(value)
  if (!props.models.some(model => model.value === id)) return
  emit('update:modelId', id)
  emit('model-change', id)
}
const ratioText = (ratio: string) => {
  if (ratio === 'auto') return '自动'
  return aspectUsage(ratio) ? `${aspectUsage(ratio)} ${ratio}` : ratio
}
const resolutionText = (r: string) => resolutionLabel(r) ? `${resolutionLabel(r)} ${r}` : r
function resolutionPrice(resolution: string): string {
  return props.models.find(model => model.value === props.modelId)?.prices?.[resolution] || ''
}
function resolutionTrigger(resolution: string): string {
  const price = resolutionPrice(resolution)
  const label = resolutionText(resolution)
  return price ? `${label} · ${price}` : label
}
function selectResolution(value: string) {
  emit('update:resolution', value)
  emit('resolution-change', value)
}
</script>
<template>
  <div class="ds-parameter-host">
    <section class="ds-panel ds-parameters" aria-label="参数区">
      <div class="ds-parameter-grid">
        <div v-if="channels && showChannels" class="ds-parameter">
          <Select :model-value="channelKey || ''" :disabled="!channels.length" @update:model-value="emit('update:channelKey', String($event))">
            <SelectTrigger aria-label="渠道"><span class="ds-parameter-key">渠道</span><span class="ds-parameter-text">{{ channelLabel }}</span></SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectItem v-for="channel in channels" :key="channel.value" :value="channel.value">{{ channel.label }}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="ds-parameter">
          <Select :model-value="modelId ? String(modelId) : ''" :disabled="modelsLoading || !models.length" @update:model-value="selectModel(String($event))">
            <SelectTrigger aria-label="模型"><span class="ds-parameter-key">模型</span><span class="ds-parameter-text">{{ models.find(m => m.value === modelId)?.label || (modelsLoading ? '加载中…' : '选择模型') }}</span></SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectItem v-for="model in models" :key="model.value" :value="String(model.value)">
                <span class="ds-parameter-model-option"><span>{{ model.label }}</span><span v-if="model.description" class="ds-parameter-model-price">{{ model.description }}</span></span>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="ds-parameter">
          <Select :model-value="aspectRatio" :disabled="!aspectRatios.length" @update:model-value="emit('update:aspectRatio', String($event))">
            <SelectTrigger aria-label="用途尺寸"><span class="ds-parameter-key">尺寸</span><span class="ds-parameter-text">{{ aspectRatio ? ratioText(aspectRatio) : '选择尺寸' }}</span></SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectItem v-for="ratio in aspectRatios" :key="ratio" :value="ratio">
                <span class="ds-parameter-model-option"><span>{{ ratio === 'auto' ? '自动' : (aspectUsage(ratio) || ratio) }}</span><span v-if="ratio === 'auto' || aspectUsage(ratio)" class="ds-parameter-model-price">{{ ratio === 'auto' ? '由 AI 决定' : ratio }}</span></span>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="ds-parameter">
          <output v-if="taskCount !== undefined" class="ds-parameter-value tabular-nums" aria-label="任务数量"><span class="ds-parameter-key">任务</span>{{ taskCount }} 个</output>
          <Select v-else :model-value="String(count)" @update:model-value="emit('update:count', Number($event))">
            <SelectTrigger aria-label="生成数量"><span class="ds-parameter-key">数量</span><span class="ds-parameter-text">{{ count }} 张</span></SelectTrigger>
            <SelectContent position="popper" align="start"><SelectItem v-for="n in countOptions" :key="n" :value="String(n)">{{ n }} 张</SelectItem></SelectContent>
          </Select>
        </div>
        <div class="ds-parameter">
          <Select :model-value="resolution" :disabled="!resolutions.length" @update:model-value="selectResolution(String($event))">
            <SelectTrigger aria-label="清晰度"><span class="ds-parameter-key">清晰度</span><span class="ds-parameter-text">{{ resolution ? resolutionTrigger(resolution) : '选择清晰度' }}</span></SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectItem v-for="r in resolutions" :key="r" :value="r">
                <span class="ds-parameter-model-option"><span>{{ resolutionText(r) }}</span><span v-if="resolutionPrice(r)" class="ds-parameter-model-price">{{ resolutionPrice(r) }}</span></span>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <slot name="settings" />
      <DsActionBar full-width :label="actionLabel" :busy-label="busyLabel" :busy="busy" :disabled="disabled || missingChannel" :reason="reason || (missingChannel ? missingKeyText : undefined)" :reason-tone="reasonTone" :reason-display="reasonDisplay" @submit="emit('submit')" />
      <div v-if="$slots.after" class="ds-parameter-after"><slot name="after" /></div>
    </section>
  </div>
</template>
