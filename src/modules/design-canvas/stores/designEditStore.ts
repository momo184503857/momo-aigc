import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Bounds, CanvasElement } from '../types'
import { useDesignCanvasStore } from './designCanvasStore'

export type EditMode = 'crop' | 'expand' | 'erase' | 'mark' | 'text'

export interface TextBlock {
  text: string
  /** 修改后的文字（与原文相同表示不改） */
  next: string
  /** 相对图片的 0-1 包围盒；手动添加的行没有 */
  bbox?: [number, number, number, number]
}

export interface BrushStroke {
  /** 世界坐标点序列 */
  points: number[]
  /** 世界坐标笔宽 */
  width: number
}

/**
 * 图片编辑会话：裁剪 / 扩图 / 消除涂抹 / 标记编辑 需要在画布上交互的模式。
 * 会话期间画布常规选择与拖动暂停；几何均为世界坐标，提交时再换算成原图像素。
 */
export const useDesignEditStore = defineStore('designEdit', () => {
  const mode = ref<EditMode | null>(null)
  const targetId = ref<string | null>(null)
  const rect = ref<Bounds | null>(null)
  const strokes = ref<BrushStroke[]>([])
  const points = ref<Array<{ x: number; y: number }>>([])
  /** 屏幕像素笔宽，换算成世界坐标后写入笔画 */
  const brushSize = ref(36)
  const instruction = ref('')
  const busy = ref(false)
  const textBlocks = ref<TextBlock[]>([])
  const analyzing = ref(false)
  const analyzeError = ref('')

  const target = computed<CanvasElement | null>(() => {
    if (!targetId.value) return null
    return useDesignCanvasStore().byId.get(targetId.value) ?? null
  })

  function start(next: EditMode, el: CanvasElement) {
    mode.value = next
    targetId.value = el.id
    strokes.value = []
    points.value = []
    instruction.value = ''
    busy.value = false
    textBlocks.value = []
    analyzing.value = false
    analyzeError.value = ''
    const box = { x: el.x, y: el.y, width: el.width, height: el.height }
    rect.value = next === 'expand'
      ? { x: box.x - box.width * 0.25, y: box.y - box.height * 0.25, width: box.width * 1.5, height: box.height * 1.5 }
      : next === 'crop' ? box : null
  }

  function cancel() {
    mode.value = null
    targetId.value = null
    rect.value = null
    strokes.value = []
    points.value = []
    instruction.value = ''
    busy.value = false
    textBlocks.value = []
    analyzing.value = false
    analyzeError.value = ''
  }

  return { mode, targetId, target, rect, strokes, points, brushSize, instruction, busy, textBlocks, analyzing, analyzeError, start, cancel }
})
