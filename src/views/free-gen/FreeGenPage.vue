<script setup lang="ts">
import { getUserPrompt } from '@/utils/userPrompt'
// 自由生图：创作表单；宽屏时右侧为常驻结果画布（全局任务列表）。
import { ref, watch, onMounted, onActivated, nextTick } from 'vue'

defineOptions({ name: 'FreeGen' })
import { useUiFeedback } from '@/composables/useUiFeedback'
const { success } = useUiFeedback()
import GenerationForm from '@/components/GenerationForm.vue'
import type { SunburstOptions } from '@/services/generationApi'

import { useServerStatusStore } from '@/stores/serverStatus'
import { useTaskManager } from '@/composables/useTaskManager'

const serverStatus = useServerStatusStore()
const tm = useTaskManager()
const generationForm = ref<InstanceType<typeof GenerationForm>>()

// ─── 生成 ───

async function handleGenerate(params: {
  logicalModelId: number
  prompt: string
  resolution: string
  aspectRatio: string
  count: number
  refImages?: Array<{ url?: string; file?: File }>
  featureId?: string
  userPrompt?: string
  systemPrompt?: string
  supplementaryImages?: Array<{ name: string; url?: string; file?: File }>
} & SunburstOptions) {
  await tm.handleGenerate(params)
}

// ─── 复制参数（从任务面板跳转回来时） ───

async function handleCopyParamsFromTask(params: {
  logicalModelId?: number | null
  modelId: string
  prompt: string
  resolution: string
  aspectRatio: string
  input_image_urls: string[]
  feature_id?: string
  promptSegments?: Record<string, string>
  negativePrompt?: string
} & SunburstOptions) {
  await nextTick()
  await generationForm.value?.setParams({
    logicalModelId: params.logicalModelId,
    modelId: params.modelId,
    prompt: params.prompt,
    resolution: params.resolution,
    aspectRatio: params.aspectRatio,
    referenceImages: (params.input_image_urls || []).map((url: string) => ({
      dataUrl: url,
      sourceUrl: url,
    })),
    promptSegments: params.promptSegments,
    negativePrompt: params.negativePrompt,
    quality: params.quality,
    complexity: params.complexity,
  })
  success('参数已复用，生图张数保持不变')
}

// ─── 监听来自任务面板的参数复制事件（仅处理自由生图任务） ───

watch(() => tm.copyParamsEvent.value, (evt) => {
  if (!evt) return
  const task = evt.task
  // 仅处理自由生图任务；功能任务交由 WorkspacePage 处理
  if (task.feature_id && task.feature_id !== 'free-gen') return
  handleCopyParamsFromTask({
    logicalModelId: task.logical_model_id,
    modelId: task.model,
    prompt: getUserPrompt(task),
    resolution: task.resolution,
    aspectRatio: task.aspectRatio,
    input_image_urls: task.input_image_urls || [],
    feature_id: task.feature_id,
    promptSegments: task.prompt_segments,
    negativePrompt: task.negative_prompt,
    quality: task.image_quality ?? undefined,
    complexity: task.image_complexity ?? undefined,
  })
})

// ─── 生命周期 ───

onMounted(async () => {
  await serverStatus.fetchStatus()

  const stored = sessionStorage.getItem('regenerate_task')
  if (stored) {
    sessionStorage.removeItem('regenerate_task')
    try {
      const params = JSON.parse(stored)
      // 仅处理自由生图任务
      if (params.feature_id && params.feature_id !== 'free-gen') return
      await nextTick()
      await handleCopyParamsFromTask({ ...params, modelId: params.modelId || params.model })
    } catch { /* ignore parse errors */ }
  }
})

onActivated(async () => {
  await serverStatus.fetchStatus()

  const stored = sessionStorage.getItem('regenerate_task')
  if (stored) {
    sessionStorage.removeItem('regenerate_task')
    try {
      const params = JSON.parse(stored)
      if (params.feature_id && params.feature_id !== 'free-gen') return
      await nextTick()
      await handleCopyParamsFromTask({ ...params, modelId: params.modelId || params.model })
    } catch { /* ignore parse errors */ }
  }
})
</script>

<template>
  <GenerationForm ref="generationForm" @generate="(p) => handleGenerate({ ...p, featureId: 'free-gen' })" />
</template>
