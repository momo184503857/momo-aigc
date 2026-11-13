import http from './http'
import type { PromptPart } from '@/components/video/promptParts'

export interface VideoModelOption {
  id: number
  code: string
  name: string
  resolutions: string[]
  aspectRatios: string[]
  durationMin: number
  durationMax: number
  smartDuration: boolean
  audio: boolean
  maxPromptChars: number
  /** 图生视频是否接受尾帧。可灵 4.0 Flash 为 false。 */
  lastFrame: boolean
  /** 图生视频是否可附带参考音频。 */
  referenceAudio?: boolean
  refImageMax?: number
  refVideoCountMax?: number
  refAudioCountMax?: number
  refCombinedMax?: number
  refVideoMin: number
  refVideoMax: number
  refVideoTotalMax: number
  refAudioMin?: number
  refAudioMax?: number
  refAudioTotalMax?: number
  imageMaxMb?: number
  videoMaxMb?: number
  audioMaxMb?: number
  imageMinPx?: number
  imageMaxPx?: number
  aspectMin?: number
  aspectMax?: number
  /** MiniMax H3 Max：disabled / balanced / quality。其他模型为空。 */
  promptExpansionModes?: string[]
  promptExpansionDefault?: string
  /** 渠道积分。缺档表示未定价。1000 积分 = ¥35。 */
  credits: Record<string, number>
  ready: boolean
  family: 'wan' | 'kling' | 'seedance' | 'minimax'
}

export interface VideoReferenceInput {
  kind: 'image' | 'video' | 'audio'
  url: string
  duration?: number
}

export interface VideoTask {
  id: number
  taskNo: string
  logicalModelId: number | null
  model: string
  providerName: string
  mode: 'image' | 'reference'
  prompt: string
  resolution: string
  ratio: string
  duration: number
  audio: boolean
  inputMedia: unknown[]
  resultUrl: string
  status: string
  progress: number
  errorMessage: string
  pointsCost: number
  createdAt: string
  completedAt: string | null
}

export interface VideoCreatePayload {
  logicalModelId: number
  prompt?: string
  parts?: PromptPart[]
  mode: 'image' | 'reference'
  resolution: string
  ratio: string
  duration: number
  audio?: boolean
  promptExpansionMode?: string
  firstFrameUrl?: string
  lastFrameUrl?: string
  references?: VideoReferenceInput[]
}

export const videoApi = {
  models: () => http.get<{ data: VideoModelOption[] }>('/videos/models'),
  list: () => http.get<{ data: VideoTask[] }>('/videos'),
  create: (payload: VideoCreatePayload) => http.post<{ data: VideoTask }>('/videos', payload, { timeout: 120_000 }),
}
