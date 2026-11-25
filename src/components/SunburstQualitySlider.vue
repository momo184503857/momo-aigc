<script setup lang="ts">
import { Slider } from '@/components/design-system/primitives/slider'
import { SUNBURST_QUALITIES, type SunburstQuality } from '../../server/src/providers/sunburstOptions'

const quality = defineModel<SunburstQuality>({ required: true })
const levelLabels: Record<SunburstQuality, string> = { low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' }
</script>

<template>
  <div class="ds-parameter-quality">
    <div class="flex items-center justify-between gap-2 text-sm">
      <span class="font-medium">画质</span>
      <span class="font-semibold text-foreground">{{ levelLabels[quality] }}</span>
    </div>
    <Slider
      variant="stepped" thumb-label="画质" :thumb-value-text="levelLabels[quality]"
      :min="0" :max="SUNBURST_QUALITIES.length - 1" :step="1" :model-value="[SUNBURST_QUALITIES.indexOf(quality)]"
      @update:model-value="quality = SUNBURST_QUALITIES[$event?.[0] ?? -1] ?? quality"
    />
    <div aria-hidden="true" class="flex justify-between text-center text-xs text-muted-foreground">
      <span v-for="level in SUNBURST_QUALITIES" :key="level" class="w-8" :class="{ 'font-semibold text-foreground': level === quality }">
        {{ levelLabels[level] }}
      </span>
    </div>
  </div>
</template>
