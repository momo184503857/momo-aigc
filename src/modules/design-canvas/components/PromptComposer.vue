<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowUp, LoaderCircle, X } from '@lucide/vue'
import { Button, Textarea } from '@/components/design-system'
import { formatModelPrice } from '@/services/billingMode'
import { thumbnailUrl } from '@/utils/imageDisplay'
import { useImageModelParams } from '../composables/useImageModelParams'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import ModelParamsBar from './ModelParamsBar.vue'

/**
 * 输入框：提示词 + 参考图（来自画布选中图片，可单独移除）+ 参数。
 * mode=generate 直接生图；mode=agent 发送给设计 Agent（参数作为 Agent 的默认值）。
 */
const props = withDefaults(defineProps<{
  mode: 'generate' | 'agent'
  busy?: boolean
  placeholder?: string
}>(), { busy: false })
const emit = defineEmits<{ submit: [payload: { text: string; count: number; refIds: string[] }]; stop: [] }>()

const store = useDesignCanvasStore()
const params = useImageModelParams()
const text = ref('')
const count = ref(1)
const excluded = ref(new Set<string>())

const maxRefs = computed(() => params.model.value?.capabilities?.maxReferenceImages ?? 14)
const refs = computed(() => store.selectedImages.filter((el) => !excluded.value.has(el.id)).slice(0, maxRefs.value))
const cost = computed(() => (params.unitPrice.value === null ? '' : formatModelPrice(params.model.value?.logicalCode, params.unitPrice.value * count.value)))
const canSubmit = computed(() => !props.busy && (text.value.trim().length > 0) && !!params.model.value)

function thumb(src?: string) {
  return src ? thumbnailUrl(src, window.location.origin) ?? src : ''
}

function exclude(id: string) {
  excluded.value = new Set([...excluded.value, id])
}

function submit() {
  if (!canSubmit.value) return
  emit('submit', { text: text.value.trim(), count: count.value, refIds: refs.value.map((r) => r.id) })
  text.value = ''
  excluded.value = new Set()
}

function onKeydown(evt: KeyboardEvent) {
  evt.stopPropagation()
  if (evt.key === 'Enter' && !evt.shiftKey && !evt.isComposing) {
    evt.preventDefault()
    submit()
  }
}
</script>

<template>
  <div class="design-composer">
    <div v-if="refs.length" class="design-composer__refs" aria-label="参考图">
      <span v-for="r in refs" :key="r.id" class="design-composer__ref" :title="r.name">
        <img :src="thumb(r.src)" alt="">
        <Button variant="secondary" size="icon-xs" class="design-composer__remove" aria-label="移除参考图" @click="exclude(r.id)"><X /></Button>
      </span>
    </div>
    <Textarea
      v-model="text"
      class="design-composer__input"
      :rows="3"
      aria-label="输入设计需求"
      :placeholder="placeholder || (mode === 'agent' ? '描述你想要的设计，例如：做一套 3 张咖啡品牌海报' : '描述你想生成的图片；选中画布上的图片可作为参考')"
      @keydown="onKeydown"
    />
    <div class="design-composer__footer">
      <ModelParamsBar v-model:count="count" :show-count="mode === 'generate'" :show-ratio="mode === 'generate'" />
      <span v-if="mode === 'generate' && cost" class="design-composer__cost ds-caption">{{ cost }}</span>
      <Button
        v-if="busy && mode === 'agent'"
        size="icon"
        variant="secondary"
        class="design-composer__send"
        aria-label="停止"
        @click="emit('stop')"
      >
        <span class="design-composer__stop" />
      </Button>
      <Button v-else size="icon" class="design-composer__send" :disabled="!canSubmit" :aria-label="mode === 'agent' ? '发送' : '生成'" @click="submit">
        <LoaderCircle v-if="busy" class="animate-spin" /><ArrowUp v-else />
      </Button>
    </div>
  </div>
</template>

<style scoped>
.design-composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.design-composer__refs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.design-composer__ref {
  position: relative;
  width: 44px;
  height: 44px;
}

.design-composer__ref img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 8px;
  border: 1px solid var(--border);
}

.design-composer__remove {
  position: absolute;
  top: -8px;
  right: -8px;
  opacity: 0;
}

.design-composer__ref:hover .design-composer__remove,
.design-composer__remove:focus-visible { opacity: 1; }

.design-composer__input {
  min-height: 72px;
  max-height: 200px;
  resize: none;
}

.design-composer__footer {
  display: flex;
  align-items: center;
  gap: 6px;
}

.design-composer__cost {
  margin-left: auto;
  white-space: nowrap;
}

.design-composer__send {
  margin-left: auto;
  flex-shrink: 0;
  border-radius: 50%;
}

.design-composer__cost + .design-composer__send { margin-left: 0; }

.design-composer__stop {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: currentColor;
}
</style>
