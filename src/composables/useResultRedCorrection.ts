import { computed, onUnmounted, ref, watch, type Ref } from 'vue'
import { correctResultImage } from '@/services/imageRedCorrection'

export function useResultRedCorrection(source: Ref<string>, visible: Ref<boolean>) {
  const panelOpen = ref(false)
  const a = ref(-2.2)
  const b = ref(0)
  const busy = ref(false)
  const error = ref('')
  const resultUrl = ref('')
  const resultBlob = ref<Blob>()
  const applied = ref<{ a: number; b: number }>()
  const parametersChanged = computed(() => !!applied.value && (applied.value.a !== a.value || applied.value.b !== b.value))
  let controller: AbortController | undefined

  function reset() {
    controller?.abort()
    controller = undefined
    busy.value = false
    error.value = ''
    if (resultUrl.value) URL.revokeObjectURL(resultUrl.value)
    resultUrl.value = ''
    resultBlob.value = undefined
    applied.value = undefined
  }

  async function process() {
    if (!source.value || busy.value) return
    const request = new AbortController()
    controller = request
    busy.value = true
    error.value = ''
    const parameters = { a: a.value, b: b.value }
    const timeout = setTimeout(() => request.abort(), 60_000)
    try {
      // Always process the original result, so repeated clicks do not accumulate correction.
      const result = await correctResultImage(source.value, parameters.a, parameters.b, request.signal)
      if (controller !== request) return
      if (resultUrl.value) URL.revokeObjectURL(resultUrl.value)
      resultBlob.value = result.blob
      resultUrl.value = URL.createObjectURL(result.blob)
      applied.value = parameters
    } catch (cause) {
      if (controller === request) error.value = request.signal.aborted ? '图片处理超时，请重试' : cause instanceof Error ? cause.message : '去红处理失败，请重试'
    } finally {
      clearTimeout(timeout)
      if (controller === request) { controller = undefined; busy.value = false }
    }
  }

  function open() {
    if (busy.value) return
    panelOpen.value = true
    a.value = -2.2
    b.value = 0
    void process()
  }
  watch(source, reset, { flush: 'sync' })
  watch(visible, value => { if (!value) { reset(); panelOpen.value = false } }, { flush: 'sync' })
  onUnmounted(reset)
  return { panelOpen, a, b, busy, error, resultUrl, resultBlob, parametersChanged, reset, process, open }
}
