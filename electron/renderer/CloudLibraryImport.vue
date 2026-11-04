<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { CloudDownload, LoaderCircle, Square, BookOpen, Images } from '@lucide/vue'
import { useRouter } from 'vue-router'
import { Button } from '@/components/design-system/primitives/button'
import { Checkbox } from '@/components/design-system/primitives/checkbox'
import { Label } from '@/components/design-system/primitives/label'
import { Progress } from '@/components/design-system/primitives/progress'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { desktopBridge, desktopOwner, type CloudMigrationState } from './bridge'

const router = useRouter()
const { error } = useUiFeedback()
const prompts = ref(true), templates = ref(true), sending = ref(false)
const state = ref<CloudMigrationState | null>(null)
const busy = computed(() => sending.value || state.value?.status === 'reading' || state.value?.status === 'importing')
const percent = computed(() => state.value?.total ? Math.min(100, 100 * state.value.processed / state.value.total) : 0)
const statusLabel = computed(() => ({ idle: '', reading: '读取云端资料', importing: '正在导入',
  completed: state.value?.total ? '导入完成' : '云端没有需要导入的资料', partial: '部分条目导入失败，可重新导入重试',
  failed: '导入失败', cancelled: '已停止，已完成的条目保留在本地' })[state.value?.status || 'idle'])
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false
function showError(e: unknown) {
  error((e instanceof Error ? e.message : '云端导入失败').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''))
}
async function refresh() {
  clearTimeout(timer)
  try {
    const next = await desktopBridge().cloudMigrationStatus(desktopOwner())
    if (disposed) return
    state.value = next
    if (next.status === 'reading' || next.status === 'importing') timer = setTimeout(refresh, 600)
  } catch (e) { if (!disposed) showError(e) }
}
async function start() {
  if (busy.value || (!prompts.value && !templates.value)) return
  sending.value = true
  try {
    state.value = await desktopBridge().startCloudMigration({ owner: desktopOwner(), token: localStorage.getItem('auth_token') || '',
      prompts: prompts.value, templates: templates.value })
    void refresh()
  } catch (e) { showError(e) }
  finally { sending.value = false }
}
async function stop() {
  try { await desktopBridge().cancelCloudMigration(desktopOwner()); void refresh() } catch (e) { showError(e) }
}
onMounted(refresh)
onUnmounted(() => { disposed = true; clearTimeout(timer) })
</script>

<template>
  <section class="mt-4 border bg-card p-5" :style="{ borderRadius: 'var(--ds-card-radius)' }" aria-label="从云端导入">
    <h3 class="text-sm font-semibold">从云端导入</h3>
    <p class="mt-2 text-sm text-muted-foreground">把当前账号云端的提示词和模板导入本机，保留标签、收藏和模板原图。</p>
    <div class="mt-4 flex flex-wrap gap-5">
      <div class="flex items-center gap-2"><Checkbox id="cloud-import-prompts" v-model="prompts" :disabled="busy" /><Label for="cloud-import-prompts">提示词库</Label></div>
      <div class="flex items-center gap-2"><Checkbox id="cloud-import-templates" v-model="templates" :disabled="busy" /><Label for="cloud-import-templates">模板图库</Label></div>
    </div>
    <div class="mt-4 flex flex-wrap gap-2">
      <Button :disabled="busy || (!prompts && !templates)" @click="start"><LoaderCircle v-if="busy" class="animate-spin" /><CloudDownload v-else />{{ state?.status === 'partial' || state?.status === 'failed' ? '重新导入' : '开始导入' }}</Button>
      <Button v-if="busy" variant="outline" @click="stop"><Square />停止导入</Button>
    </div>
    <p class="mt-3 text-sm text-muted-foreground">云端原数据保留。已导入的条目自动跳过，本地修改不会被覆盖，相同图片只保存一份。</p>
    <div v-if="state && state.status !== 'idle'" class="mt-4 grid gap-3 text-sm" aria-live="polite">
      <p class="font-medium">{{ statusLabel }}</p>
      <template v-if="busy">
        <Progress :model-value="percent" aria-label="云端导入进度" />
        <p class="break-all text-muted-foreground">{{ state.phase }}<span v-if="state.total"> · {{ state.processed }}/{{ state.total }}</span><span v-if="state.current"> · {{ state.current }}</span></p>
      </template>
      <div class="grid gap-1 text-muted-foreground">
        <p>提示词：已导入 {{ state.prompts.added }}，跳过 {{ state.prompts.skipped }}，失败 {{ state.prompts.failed }}</p>
        <p>模板：已导入 {{ state.templates.added }}，跳过 {{ state.templates.skipped }}，失败 {{ state.templates.failed }}</p>
      </div>
      <p v-if="state.error" class="text-destructive" role="alert">{{ state.error }}</p>
      <details v-if="state.errors.length" class="text-muted-foreground">
        <summary class="cursor-pointer">查看失败条目（最多显示 100 条）</summary>
        <ul class="mt-2 grid gap-1"><li v-for="(item, index) in state.errors" :key="index" class="break-all">{{ item.name }}：{{ item.message }}</li></ul>
      </details>
      <div v-if="!busy" class="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" @click="router.push('/prompts')"><BookOpen />查看提示词</Button>
        <Button variant="outline" size="sm" @click="router.push('/templates')"><Images />查看模板</Button>
      </div>
    </div>
  </section>
</template>
