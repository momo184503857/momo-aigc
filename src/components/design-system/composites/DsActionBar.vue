<script setup lang="ts">
import { computed } from 'vue'
import { Sparkles, CircleAlert } from '@lucide/vue'
import { Button } from '../primitives/button'
import { Spinner } from '../primitives/spinner'
const props = withDefaults(defineProps<{ label?: string; busyLabel?: string; busy?: boolean; disabled?: boolean; reason?: string; reasonTone?: 'default' | 'error'; reasonDisplay?: 'inline' | 'tooltip'; fullWidth?: boolean }>(), { label: '开始生成', reasonTone: 'default', reasonDisplay: 'inline' })
defineEmits<{ submit: [] }>()
/** 'tooltip'（历史命名）：禁用原因直接写在按钮上，触屏与键盘同样可见。 */
const blocked = computed(() => props.reasonDisplay === 'tooltip' && !!props.reason && !props.busy && !!props.disabled)
</script>
<template>
  <div :class="['ds-footer', { 'ds-action-full': fullWidth }]">
    <p v-if="(reasonDisplay === 'inline' && reason) || $slots.default" class="ds-caption" :class="{ 'ds-error': reasonTone === 'error' }" role="status"><template v-if="reasonDisplay === 'inline'">{{ reason }}</template><slot /></p>
    <Button v-if="blocked" class="ds-action-blocked" :data-tone="reasonTone" disabled :aria-label="`${label}：${reason}`"><CircleAlert aria-hidden="true" /><span role="status">{{ reason }}</span></Button>
    <Button v-else :disabled="busy || disabled" @click="$emit('submit')"><Spinner v-if="busy" /><Sparkles v-else-if="fullWidth" class="ds-action-spark" aria-hidden="true" />{{ busy ? busyLabel || '处理中…' : label }}</Button>
  </div>
</template>
