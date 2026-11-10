<script setup lang="ts">
import { ref } from 'vue'
import { Plus } from '@lucide/vue'
import { Button } from '../primitives/button'
withDefaults(defineProps<{
  disabled?: boolean
  busy?: boolean
  error?: string
  accept?: string
  variant?: 'default' | 'tile'
  label?: string
  hint?: string
  multiple?: boolean
  /** 默认上传区按钮文案。不传则保持原来的「选择 / 替换图片」。 */
  action?: string
  /** 默认上传区说明。传空字符串则不显示。 */
  caption?: string
  inputLabel?: string
}>(), {
  accept: 'image/*',
  variant: 'default',
  label: '添加参考图片',
  multiple: true,
  action: '选择 / 替换图片',
  caption: '选择图片或拖入素材',
  inputLabel: '选择参考图片',
})
const emit = defineEmits<{ select: [files: File[]] }>()
const input = ref<HTMLInputElement>()
function selected(event: Event) { const el = event.target as HTMLInputElement; emit('select', Array.from(el.files || [])); el.value = '' }
</script>
<template><div :class="variant === 'tile' ? 'ds-upload-tile' : 'ds-upload ds-stack'"><p v-if="variant !== 'tile'" class="ds-heading">{{ label }}</p><p v-if="variant !== 'tile' && caption" class="ds-caption">{{ caption }}</p><input ref="input" class="sr-only" type="file" :multiple="multiple" :accept="accept" :disabled="disabled || busy" tabindex="-1" :aria-label="inputLabel" @change="selected" /><Button :class="{ 'ds-upload-trigger': variant === 'tile' }" variant="outline" :disabled="disabled || busy" @click="input?.click()"><Plus v-if="variant === 'tile'" /><template v-if="variant === 'tile'"><span class="ds-upload-label">{{ busy ? '处理中…' : label }}</span><span v-if="hint && !busy" class="ds-upload-hint">{{ hint }}</span></template><template v-else>{{ busy ? '处理中…' : action }}</template></Button><p v-if="error" class="ds-error" role="alert">{{ error }}</p><slot /></div></template>
