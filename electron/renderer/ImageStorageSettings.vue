<script setup lang="ts">
import { ref } from 'vue'
import { FolderOpen, LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/design-system/primitives/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/design-system/primitives/toggle-group'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { generationApi } from '@/services/generationApi'
import { desktopBridge } from './bridge'
import { imageStorageMode, imageStorageDirectory, imageTransfer } from './imageTransfer'

const saving = ref(false)
const { error } = useUiFeedback()
async function selectMode(value: unknown) {
  if ((value !== 'local' && value !== 'cloud') || value === imageStorageMode.value || saving.value) return
  saving.value = true
  try {
    if ((await generationApi.summary()).data.data.active) throw new Error('请等待当前任务完成后再切换存储方式')
    await imageTransfer.setMode(value)
  } catch (e) {
    const serverMessage = (e as { response?: { data?: { error?: unknown } } } | null)?.response?.data?.error
    const message = typeof serverMessage === 'string' ? serverMessage : e instanceof Error ? e.message : '设置保存失败'
    error(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''))
  }
  finally { saving.value = false }
}
async function openFolder() {
  try { await desktopBridge().openFolder() } catch (e) { error(e instanceof Error ? e.message : '无法打开目录') }
}
</script>

<template>
  <section class="mb-4 border bg-card p-4" :style="{ borderRadius: 'var(--ds-card-radius)' }" aria-label="图片存储">
    <h3 class="mb-3 text-sm font-semibold">图片存储</h3>
    <ToggleGroup type="single" variant="outline" :model-value="imageStorageMode" :disabled="saving" aria-label="图片存储方式" @update:model-value="selectMode">
      <ToggleGroupItem value="local">本地存储</ToggleGroupItem>
      <ToggleGroupItem value="cloud">云端存储</ToggleGroupItem>
    </ToggleGroup>
    <p class="mt-3 text-sm text-muted-foreground">
      {{ imageStorageMode === 'local' ? '参考图直接传给渠道，结果图保存到这台电脑，不经过 OSS。' : '参考图先上传 OSS，再交给渠道；结果图保存到 OSS。' }}
    </p>
    <p class="mt-2 text-sm text-muted-foreground">切换只影响后续任务，已有图片保留在原位置。桌面任务记录保存在本机。</p>
    <div v-if="imageStorageMode === 'local'" class="mt-3 flex flex-wrap items-center gap-2">
      <span class="min-w-0 break-all text-sm text-muted-foreground">{{ imageStorageDirectory }}</span>
      <Button size="sm" variant="outline" @click="openFolder"><FolderOpen />打开文件夹</Button>
    </div>
    <span v-if="saving" class="mt-2 inline-flex items-center gap-1 text-sm"><LoaderCircle class="animate-spin" />保存中</span>
  </section>
</template>
