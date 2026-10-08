<script setup lang="ts">
import { ref, computed } from 'vue'
import * as U from '..'
const props = defineProps<{ family: string; state: string }>()
const disabled = computed(() => props.state === 'disabled')
const value = ref('')
const color = ref(getComputedStyle(document.querySelector('.ds-theme') || document.documentElement).getPropertyValue('--ds-orange').trim())
</script>
<template>
  <div class="ds-stack">
    <U.DsDatePicker v-if="family === 'date-picker'" v-model="value" :disabled="disabled" />
    <template v-else-if="family === 'color-picker'">
      <U.DsColorPicker v-model="color" :disabled="disabled" />
      <U.DsColorPicker model-value="" :presets="['var(--primary)', 'var(--success)', 'var(--warning)']" allow-automatic />
    </template>
  </div>
</template>
