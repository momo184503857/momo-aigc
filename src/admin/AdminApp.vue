<script setup lang="ts">
import { computed, onUnmounted, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { useAppearanceStore } from '@/stores/appearance'
import AdminAuthLayout from './layouts/AdminAuthLayout.vue'
import AdminLayout from './layouts/AdminLayout.vue'
import ApplicationTheme from '@/components/ApplicationTheme.vue'
import '@/styles/admin-console.css'

const route = useRoute()
const appearance = useAppearanceStore()
const isGuestPage = computed(() => !!route.meta.guest)

watchEffect(() => {
  const root = document.documentElement
  root.setAttribute('data-admin-console', 'true')
  root.setAttribute('data-admin-mode', appearance.mode === 'dark' ? 'dark' : 'light')
})

onUnmounted(() => {
  const root = document.documentElement
  root.removeAttribute('data-admin-console')
  root.removeAttribute('data-admin-mode')
})
</script>

<template>
  <ApplicationTheme>
    <AdminAuthLayout v-if="isGuestPage">
      <router-view />
    </AdminAuthLayout>
    <AdminLayout v-else>
      <router-view />
    </AdminLayout>
  </ApplicationTheme>
</template>
