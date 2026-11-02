<script setup lang="ts">
import FieldHint from '@/components/FieldHint.vue'

defineProps<{ label: string }>()
</script>

<template>
  <FieldHint :label="label"><slot /></FieldHint>
</template>
