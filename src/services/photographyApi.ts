import http from './http'

export interface PhotographyElement {
  id: number
  name: string
  label: string
  max_images: number
  sort_order: number
  status: string
  created_at: string
  updated_at: string
  prompts: Record<string, string>  // model_id → system_prompt
}

export const photographyApi = {
  /** 获取所有活跃元素（含每模型的 prompt） */
  getElements() {
    return http.get<{ success: boolean; data: PhotographyElement[] }>('/photography/elements')
  },
}
