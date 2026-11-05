<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { FolderOpen, FolderInput, LoaderCircle, RotateCw } from '@lucide/vue'
import { Button } from '@/components/design-system/primitives/button'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { desktopBridge, type DesktopDownloadSettings } from './bridge'

const settings = ref<DesktopDownloadSettings | null>(null)
const busy = ref(false)
const { error } = useUiFeedback()
function showError(cause: unknown) {
  error((cause instanceof Error ? cause.message : '下载文件夹设置失败').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''))
}
onMounted(async () => {
  try { settings.value = await desktopBridge().getDownloadSettings() } catch (cause) { showError(cause) }
})
async function change() {
  busy.value = true
  try { settings.value = await desktopBridge().selectDownloadFolder() } catch (cause) { showError(cause) }
  finally { busy.value = false }
}
async function open() {
  try { await desktopBridge().openDownloadFolder() } catch (cause) { showError(cause) }
}
async function retry() {
  busy.value = true
  try { settings.value = await desktopBridge().retryDownloadCopies() } catch (cause) { showError(cause) }
  finally { busy.value = false }
}
</script>

<template>
  <section class="border bg-card p-5" :style="{ borderRadius: 'var(--ds-card-radius)' }" aria-label="下载文件夹">
    <h3 class="text-sm font-semibold">下载文件夹</h3>
    <p class="mt-2 text-sm text-muted-foreground">生成完成的图片会自动复制一份到此文件夹，默认使用 Windows 的“下载”文件夹。</p>
    <div v-if="settings" class="mt-5 grid gap-2">
      <span class="text-sm font-medium">当前下载位置</span>
      <p class="break-all rounded-lg bg-muted px-3 py-2 text-sm" data-testid="download-directory">{{ settings.directory }}</p>
    </div>
    <div class="mt-4 flex flex-wrap gap-2">
      <Button variant="outline" :disabled="!settings" @click="open"><FolderOpen />打开文件夹</Button>
      <Button :disabled="busy || !settings" @click="change"><LoaderCircle v-if="busy" class="animate-spin" /><FolderInput v-else />更改下载文件夹</Button>
    </div>
    <p class="mt-4 text-sm text-muted-foreground">点击页面中的下载按钮，或右键图片选择“下载图片”，都会弹出另存为窗口，默认定位到此文件夹。</p>
    <p class="mt-2 text-sm text-muted-foreground">下载文件夹独立于存储管理。更改位置立即生效，不会搬动旧下载，也不影响任务记录、缓存和原图。</p>
    <div v-if="settings?.pending || settings?.warning" class="mt-4 rounded-lg bg-muted p-3 text-sm" role="status">
      <p v-if="settings.warning" class="text-destructive">{{ settings.warning }}</p>
      <p v-if="settings.pending">有 {{ settings.pending }} 张图片等待复制到下载文件夹。</p>
      <Button class="mt-2" variant="outline" :disabled="busy" @click="retry"><RotateCw />重试复制</Button>
    </div>
  </section>
</template>
