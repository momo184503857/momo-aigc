<script setup lang="ts">
import { useRouter } from 'vue-router'
import { onActivated, onDeactivated, onBeforeUnmount, ref } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { DsScrollPage, Button } from '@/components/design-system'
defineOptions({ name: 'ImageRemoveRedPage' })
const router = useRouter()
const toolUrl = `${import.meta.env.BASE_URL}image-tools/remove-red.html`
const frame = ref<HTMLIFrameElement>()
const frameHeight = ref(780)
function pasteImage(event: ClipboardEvent) {
  const file = Array.from(event.clipboardData?.items ?? []).find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile()
  if (!file) return
  event.preventDefault()
  frame.value?.contentWindow?.postMessage({ type: 'image-tool-paste', file }, window.location.origin)
}
let resizeObserver: ResizeObserver | undefined
function observeFrame() {
  resizeObserver?.disconnect()
  const page = frame.value?.contentDocument?.querySelector<HTMLElement>('.page')
  if (!page) return
  const resize = () => { frameHeight.value = Math.max(400, page.offsetHeight + 1) }
  resize()
  const FrameResizeObserver = (frame.value?.contentWindow as (Window & typeof globalThis) | null)?.ResizeObserver ?? ResizeObserver
  resizeObserver = new FrameResizeObserver(resize)
  resizeObserver.observe(page)
}
onActivated(() => {
  document.addEventListener('paste', pasteImage)
  observeFrame()
})
onDeactivated(() => {
  document.removeEventListener('paste', pasteImage)
})
onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<template>
  <DsScrollPage show-heading>
    <template #header>
      <h1>图片去红</h1>
      <p class="mt-1 text-sm text-muted-foreground">调整色偏，对比原图并下载结果</p>
    </template>
    <template #extra>
      <Button variant="outline" size="sm" @click="router.push('/home?category=image')"><ArrowLeft class="size-4" />返回首页</Button>
    </template>
    <iframe ref="frame" :src="toolUrl" title="图片去红工具" class="image-tool-frame" :style="{ height: `${frameHeight}px` }" @load="observeFrame" />
  </DsScrollPage>
</template>

<style scoped>
.image-tool-frame { display: block; width: 100%; border: 0; border-radius: var(--ds-radius); }
</style>
