<script setup lang="ts">
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../primitives/card'
import DsBrandLogo from './DsBrandLogo.vue'
import { BRAND_NAME } from '@/configs/branding'
withDefaults(defineProps<{ title?: string; subtitle: string }>(), { title: BRAND_NAME })
</script>

<template>
  <div class="ds-auth-shell">
    <Card class="ds-auth-panel">
      <CardHeader class="ds-auth-heading">
        <DsBrandLogo mark-only />
        <CardTitle>{{ title }}</CardTitle>
        <CardDescription>{{ subtitle }}</CardDescription>
      </CardHeader>
      <CardContent><slot /></CardContent>
    </Card>
  </div>
</template>
