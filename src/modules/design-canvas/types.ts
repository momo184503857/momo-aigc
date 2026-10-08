/** AI 设计画布（Lovart 式自由画布）数据模型。画布整体序列化为 CanvasDoc 存入 design_projects.canvas_data。 */

export type ElementType = 'image' | 'text' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'path' | 'frame'

export type CanvasTool =
  | 'select' | 'hand' | 'frame' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'pen' | 'text'

export interface ElementMeta {
  userPrompt?: string
  /** 生成中的占位卡 / 失败卡；无 status 即普通元素 */
  status?: 'pending' | 'failed'
  error?: string
  /** 生图任务（generation_tasks.id），刷新后据此恢复轮询 */
  taskId?: number
  prompt?: string
  model?: string
  logicalModelId?: number
  aspectRatio?: string
  resolution?: string
  refUrls?: string[]
  /** 编辑派生图的来源元素 */
  sourceId?: string
  /** 产生该元素的操作：generate / upscale / remove-bg / expand / ... */
  op?: string
}

export interface CanvasElement {
  id: string
  type: ElementType
  name: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  opacity?: number
  locked?: boolean
  hidden?: boolean
  /** 编组 id：同组元素一起选中、移动 */
  groupId?: string
  fill?: string
  stroke?: string
  strokeWidth?: number
  cornerRadius?: number
  /** text */
  text?: string
  fontSize?: number
  fontStyle?: string
  align?: 'left' | 'center' | 'right'
  /** line / arrow / path：相对 (x, y) 的点序列 */
  points?: number[]
  /** image：业务原图 URL（OSS 或 /api/files/） */
  src?: string
  naturalWidth?: number
  naturalHeight?: number
  meta?: ElementMeta
}

export interface Viewport {
  x: number
  y: number
  scale: number
}

export interface CanvasDoc {
  version: 1
  elements: CanvasElement[]
  viewport: Viewport
}

export interface DesignProjectSettings {
  logicalModelId?: number
  resolution?: string
  aspectRatio?: string
  textModelId?: number
}

export interface DesignProjectSummary {
  id: number
  name: string
  thumbnail: string | null
  element_count: number
  created_at: string
  updated_at: string
}

export interface DesignProject extends DesignProjectSummary {
  canvas_data: string
  settings: DesignProjectSettings
}

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}
