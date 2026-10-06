<script setup lang="ts">
import { Button, DsColorPicker, Popover, PopoverContent, PopoverTrigger, Tooltip, TooltipContent, TooltipTrigger } from '@/components/design-system'
import { CONTENT, SWATCHES } from '../canvas/contentColors'

/** 颜色按钮：色块触发，弹出预设色板 + 自定义取色。value 为空表示“无”。 */
const props = withDefaults(defineProps<{ label: string; value?: string; allowNone?: boolean }>(), { value: '' })
const emit = defineEmits<{ change: [value: string] }>()

const presets = [...SWATCHES]

function pick(value: string) {
  if (value !== props.value) emit('change', value)
}
</script>

<template>
  <Popover>
    <Tooltip :delay-duration="300">
      <TooltipTrigger as-child>
        <PopoverTrigger as-child>
          <Button variant="ghost" size="icon" :aria-label="label">
            <span class="design-color-field__swatch" :class="{ 'is-none': !value }" :style="{ background: value || undefined }" />
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="bottom">{{ label }}</TooltipContent>
    </Tooltip>
    <PopoverContent side="bottom" align="center" class="design-color-field__panel">
      <DsColorPicker :model-value="value" :presets="presets" @update:model-value="pick" />
      <div class="design-color-field__row">
        <DsColorPicker :model-value="value || CONTENT.ink" @update:model-value="pick" />
        <Button v-if="allowNone" variant="ghost" size="sm" class="ml-auto" @click="pick('')">无</Button>
      </div>
    </PopoverContent>
  </Popover>
</template>

<style scoped>
.design-color-field__swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1px solid var(--border);
}

.design-color-field__swatch.is-none {
  background: linear-gradient(135deg, transparent 45%, var(--destructive) 45%, var(--destructive) 55%, transparent 55%);
}

.design-color-field__panel {
  display: flex;
  width: 232px;
  flex-direction: column;
  gap: 10px;
}

.design-color-field__row {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
