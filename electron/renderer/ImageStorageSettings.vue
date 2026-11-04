<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { FolderOpen, FolderInput, LoaderCircle, RotateCw } from '@lucide/vue'
import { Button } from '@/components/design-system/primitives/button'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { desktopBridge } from './bridge'
import CloudLibraryImport from './CloudLibraryImport.vue'

const settings = ref(desktopBridge().initialSettings)
const saving = ref(false)
const { error } = useUiFeedback()
function showError(e: unknown) {
  const message = e instanceof Error ? e.message : '存储设置保存失败'
  error(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''))
}
onMounted(async () => {
  try { settings.value = await desktopBridge().getSettings() } catch (e) { showError(e) }
})
async function migrate() {
  saving.value = true
  try { settings.value = await desktopBridge().migrateFolder() } catch (e) { showError(e) }
  finally { saving.value = false }
}
async function restart() {
  try { await desktopBridge().restartMigration() } catch (e) { showError(e) }
}
async function openFolder() {
  try { await desktopBridge().openFolder() } catch (e) { showError(e) }
}
</script>

<template>
  <section class="border bg-card p-5" :style="{ borderRadius: 'var(--ds-card-radius)' }" aria-label="存储管理">
    <h3 class="text-sm font-semibold">存储管理</h3>
    <p class="mt-2 text-sm text-muted-foreground">图片、任务记录、浏览器数据、缓存及下载文件统一保存在本地文件夹。</p>
    <div class="mt-5 grid gap-2">
      <span class="text-sm font-medium">当前存储位置</span>
      <p class="break-all rounded-lg bg-muted px-3 py-2 text-sm" data-testid="storage-directory">{{ settings.directory }}</p>
    </div>
    <div class="mt-4 flex flex-wrap gap-2">
      <Button variant="outline" @click="openFolder"><FolderOpen />打开文件夹</Button>
      <Button :disabled="saving" @click="migrate">
        <LoaderCircle v-if="saving" class="animate-spin" /><FolderInput v-else />更改位置并迁移
      </Button>
    </div>
    <p class="mt-4 text-sm text-muted-foreground">请选择空文件夹。选择后软件会自动重启，迁移并校验已有数据；任务进行中不能迁移。</p>
    <p class="mt-2 text-sm text-muted-foreground">相同内容的图片只保存一份，可在多个任务中重复使用。卸载软件会保留存储文件夹。</p>
    <p class="mt-2 text-sm text-muted-foreground">参考图直接上传到渠道，结果图下载到本机，不经过 OSS。</p>
    <div v-if="settings.pendingDirectory" class="mt-4 rounded-lg bg-muted p-3 text-sm">
      <p class="break-all">待迁移到：{{ settings.pendingDirectory }}</p>
      <Button class="mt-2" variant="outline" size="sm" @click="restart"><RotateCw />重启并重试迁移</Button>
    </div>
    <p v-if="settings.warning" class="mt-3 text-sm text-destructive" role="alert">{{ settings.warning }}</p>
  </section>
  <CloudLibraryImport />
</template>
