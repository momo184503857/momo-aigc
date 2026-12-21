<script setup lang="ts">
import { computed } from 'vue'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/design-system'
import { useImageModelParams } from '../composables/useImageModelParams'

/** 紧凑参数行：模型 / 比例 / 分辨率（/ 张数）。值存项目设置，生图与编辑共用。 */
withDefaults(defineProps<{ showRatio?: boolean; count?: number; showCount?: boolean }>(), {
  showRatio: true, count: 1, showCount: false,
})
const emit = defineEmits<{ 'update:count': [value: number] }>()
const params = useImageModelParams()
const prices = computed(() => {
  const id = params.model.value?.id
  return params.modelOptions.value.find((option) => option.value === id)?.prices ?? {}
})
function resolutionText(resolution: string) {
  const price = prices.value[resolution]
  return price ? `${resolution} · ${price}` : resolution
}
</script>

<template>
  <div class="design-params">
    <Select :model-value="params.model.value ? String(params.model.value.id) : ''" @update:model-value="params.setModel(Number($event))">
      <SelectTrigger size="sm" class="design-params__model" aria-label="生图模型">
        <span class="truncate">{{ params.model.value?.displayName || '选择模型' }}</span>
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem v-for="m in params.modelOptions.value" :key="m.value" :value="String(m.value)">
          <span class="design-params__option"><span>{{ m.label }}</span><span class="ds-caption">{{ m.description }}</span></span>
        </SelectItem>
      </SelectContent>
    </Select>
    <Select v-if="showRatio" :model-value="params.aspectRatio.value" @update:model-value="params.setAspectRatio(String($event))">
      <SelectTrigger size="sm" aria-label="画面比例"><SelectValue /></SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem v-for="r in params.aspectRatios.value" :key="r" :value="r">{{ r === 'auto' ? '自动' : r }}</SelectItem>
      </SelectContent>
    </Select>
    <Select :model-value="params.resolution.value" @update:model-value="params.setResolution(String($event))">
      <SelectTrigger size="sm" aria-label="分辨率"><span class="truncate">{{ params.resolution.value ? resolutionText(params.resolution.value) : '分辨率' }}</span></SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem v-for="r in params.resolutions.value" :key="r" :value="r">
          <span class="design-params__option"><span>{{ r }}</span><span v-if="prices[r]" class="ds-caption">{{ prices[r] }}</span></span>
        </SelectItem>
      </SelectContent>
    </Select>
    <Select v-if="showCount" :model-value="String(count)" @update:model-value="emit('update:count', Number($event))">
      <SelectTrigger size="sm" aria-label="生成张数"><SelectValue /></SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem v-for="n in [1, 2, 3, 4]" :key="n" :value="String(n)">{{ n }} 张</SelectItem>
      </SelectContent>
    </Select>
  </div>
</template>

<style scoped>
.design-params {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.design-params__model {
  max-width: 150px;
}

.design-params__option {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
</style>
