<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, ArrowRight, LoaderCircle, ShieldCheck } from '@lucide/vue'
import { BRAND_NAME } from '@/configs/branding'
import { useAuthStore } from '@/stores/auth'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { Button, Input, DsField, DsPasswordInput } from '@/components/design-system'

const auth = useAuthStore()
const router = useRouter()
const { warning, error } = useUiFeedback()

const account = ref('')
const password = ref('')
const loading = ref(false)

async function handleLogin() {
  if (loading.value) return
  if (!account.value || !password.value) {
    warning('请输入账号和密码')
    return
  }
  loading.value = true
  try {
    const ok = await auth.login(account.value, password.value)
    if (!ok) return
    if (!auth.isAdmin) {
      warning('该账号无管理员权限')
      auth.clear()
      password.value = ''
      return
    }
    router.replace('/users')
  } catch (err: any) {
    error(err.response?.data?.error || '登录失败，请重试')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div>
      <div class="ac-page-eyebrow">
        <ShieldCheck class="size-3.5" />
        ADMIN AUTHENTICATION
      </div>
      <h2 class="ac-page-title">登录管理后台</h2>
      <p class="ac-page-desc">使用 {{ BRAND_NAME }} 超级管理员账号进入控制台。</p>
    </div>

    <form class="flex flex-col gap-4" @submit.prevent="handleLogin">
      <DsField v-slot="field" label="邮箱 / 用户名" required>
        <Input
          :id="field.id"
          v-model="account"
          :aria-describedby="field.describedby"
          :aria-invalid="field.invalid"
          placeholder="请输入管理员邮箱或用户名"
          :disabled="loading"
          autocomplete="username"
        />
      </DsField>

      <DsField v-slot="field" label="密码" required>
        <DsPasswordInput
          :id="field.id"
          v-model="password"
          :aria-describedby="field.describedby"
          :aria-invalid="field.invalid"
          placeholder="请输入登录密码"
          :disabled="loading"
          autocomplete="current-password"
        />
      </DsField>

      <Button type="submit" class="mt-2 h-11 w-full" :disabled="loading" :aria-busy="loading">
        <LoaderCircle v-if="loading" class="size-4 animate-spin" aria-hidden="true" />
        <span>{{ loading ? '正在验证身份...' : '进入控制台' }}</span>
        <ArrowRight v-if="!loading" class="size-4" />
      </Button>
    </form>

    <div class="border-t pt-4">
      <a href="/" class="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft class="size-3.5" />
        返回用户端工作台
      </a>
    </div>
  </div>
</template>
