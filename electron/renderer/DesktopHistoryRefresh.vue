<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { onImportedHistory } from './taskHistoryRefresh'

const emit = defineEmits<{ refresh: [] }>()
let disconnect: (() => void) | undefined
// KeepAlive pages remain subscribed while hidden, so returning to assets shows fresh data.
onMounted(() => { disconnect = onImportedHistory(() => emit('refresh')) })
onUnmounted(() => disconnect?.())
</script>

<template />
