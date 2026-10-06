<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AuthLayout from '@/layouts/AuthLayout.vue'
import MainLayout from '@/layouts/MainLayout.vue'
import AdminApp from '@/admin/AdminApp.vue'
import ApplicationTheme from '@/components/ApplicationTheme.vue'

const route = useRoute()
const isPrototype = computed(() => import.meta.env.DEV && !!route.meta.prototype)
// 登录/注册/忘记密码等无需鉴权的页面走 AuthLayout
const isGuestPage = computed(() => !!route.meta.guest)
// 管理后台走独立壳子 AdminApp（自带 AdminSidebar / AdminAuthLayout）
const isAdminPage = computed(() => route.path.startsWith('/admin'))
// 全屏编辑器（如 AI 设计画布）不渲染主框架侧栏与任务面板
const isImmersivePage = computed(() => !!route.meta.immersive)
</script>

<template>
  <router-view v-if="isPrototype" />
  <ApplicationTheme v-else>
  <AuthLayout v-if="isGuestPage">
    <router-view />
  </AuthLayout>
  <AdminApp v-else-if="isAdminPage">
    <router-view />
  </AdminApp>
  <router-view v-else-if="isImmersivePage" />
  <MainLayout v-else>
    <router-view />
  </MainLayout>

  </ApplicationTheme>
</template>
