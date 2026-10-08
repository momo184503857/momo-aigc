import type { ModelId } from '@/types/adapter'

export interface ImageSlot {
  key: string
  label: string
  maxCount: number
  required: boolean
  section: 'reference' | 'supplementary'
}

export interface FeatureConfig {
  id: string
  label: string
  /** 一句话说明「能出什么图」，用于首页场景卡片与表单顶部提示 */
  description?: string
  imageSlots: ImageSlot[]
  hasUserPrompt: boolean
  hasSupplementaryImages: boolean
  defaultModelId?: ModelId
  defaultResolution?: string
  defaultAspectRatio?: string
}

export const FEATURE_CONFIGS: Record<string, FeatureConfig> = {
  'change-clothes': {
    id: 'change-clothes',
    description: '上传模特图和衣服图，生成模特穿上这件衣服的效果',
    label: '换衣服',
    imageSlots: [
      { key: 'model', label: '模特图', maxCount: 1, required: true, section: 'reference' },
      { key: 'garment', label: '衣服图', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  'change-bg': {
    id: 'change-bg',
    description: '保留模特和服装，把背景换成参考图里的场景',
    label: '换背景',
    imageSlots: [
      { key: 'model', label: '模特图', maxCount: 1, required: true, section: 'reference' },
      { key: 'bg-ref', label: '背景参考', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  'change-face': {
    id: 'change-face',
    description: '把源脸图的五官换到目标图的人物上，服装姿势不变',
    label: '换脸',
    imageSlots: [
      { key: 'target', label: '目标图', maxCount: 1, required: true, section: 'reference' },
      { key: 'source', label: '源脸图', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  'detail-pic': {
    id: 'detail-pic',
    description: '根据商品图生成领口、袖口、走线等局部特写',
    label: '细节图',
    imageSlots: [
      { key: 'product', label: '商品图', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  'fabric-pic': {
    id: 'fabric-pic',
    description: '根据商品图生成面料纹理、质感的特写图',
    label: '面料图',
    imageSlots: [
      { key: 'product', label: '商品图', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  'flat-pic': {
    id: 'flat-pic',
    description: '把商品整理成干净的平铺摆拍图',
    label: '平铺图',
    imageSlots: [
      { key: 'product', label: '商品图', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  '3d-pic': {
    id: '3d-pic',
    description: '生成商品的立体展示效果图（如隐形模特、悬挂效果）',
    label: '3D图',
    imageSlots: [
      { key: 'product', label: '商品图', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  // ── AI画布（旧版 vue-flow 画布）：image-ai 节点 featureId='canvas'，任务面板/作品页显示中文名 ──
  'canvas': {
    id: 'canvas',
    label: 'AI画布',
    imageSlots: [],
    hasUserPrompt: true,
    hasSupplementaryImages: false,
  },
  // ── AI设计（Lovart 式自由画布 + Agent）：画布内生图与图片编辑统一 featureId='design-canvas' ──
  'design-canvas': {
    id: 'design-canvas',
    label: 'AI设计',
    imageSlots: [],
    hasUserPrompt: true,
    hasSupplementaryImages: false,
  },
  'ai-photography': {
    id: 'ai-photography',
    label: 'AI摄影',
    imageSlots: [],
    hasUserPrompt: true,
    hasSupplementaryImages: true,
  },
  'model-gen': {
    id: 'model-gen',
    description: '按描述生成可反复使用的模特形象',
    label: '模特生成',
    imageSlots: [],
    hasUserPrompt: true,
    hasSupplementaryImages: false,
  },
  'three-view': {
    id: 'three-view',
    description: '由一张正面图生成正面、侧面、背面三视图',
    label: '三视图',
    imageSlots: [
      { key: 'front', label: '正面图', maxCount: 1, required: true, section: 'reference' },
    ],
    hasUserPrompt: true,
    hasSupplementaryImages: false,
  },

}

/** 不在快速生图配置里的功能：任务的 feature_id 统一由此翻译为用户可读名称。 */
const OTHER_FEATURE_LABELS: Record<string, string> = {
  'free-gen': '自由生图',
  'ai-photography': 'AI摄影',
  'buyer-show': '买家秀',
  canvas: 'AI画布',
  'design-canvas': 'AI设计',
}

/** 功能名：空值视为自由生图（历史任务未记录 feature_id）；未知值显示「生图」而不是内部 id。 */
export function getFeatureLabel(featureId?: string | null): string {
  const id = featureId || 'free-gen'
  return FEATURE_CONFIGS[id]?.label || OTHER_FEATURE_LABELS[id] || '生图'
}
