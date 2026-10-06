import http from '@/services/http'

export type AgentAction =
  | { type: 'generate_image'; id: string; prompt: string; aspectRatio: string; resolution: string; count: number; refs: string[]; label: string; result?: ActionResult }
  | { type: 'edit_image'; id: string; target: string; instruction: string; resolution: string; label: string; result?: ActionResult }
  | { type: 'add_text'; id: string; text: string; near?: string; fontSize: number; color?: string; result?: ActionResult }

export interface ActionResult {
  status: 'running' | 'completed' | 'failed' | 'partial' | 'skipped'
  elementIds: string[]
  error?: string
}

export interface AgentPlanItem {
  title: string
  status: 'todo' | 'doing' | 'done'
}

export interface AgentTurnResponse {
  messageId: number
  userMessageId: number | null
  reply: string
  plan: AgentPlanItem[]
  actions: AgentAction[]
  continue: boolean
  suggestions: string[]
  model: string
}

export interface AgentTurnRequest {
  projectId: number
  message?: string
  step: number
  attachments: Array<{ id: string; name: string; url: string; width: number; height: number }>
  canvas: Array<{ id: string; type: string; name?: string; width?: number; height?: number; prompt?: string; text?: string; selected?: boolean }>
  toolResults?: Array<{ actionId: string; label?: string; status: string; elementIds?: string[]; urls?: string[]; error?: string }>
  textModelId?: number
  imageDefaults: { logicalModelId?: number; resolution?: string; aspectRatio?: string }
}

export interface StoredMessage {
  id: number
  role: 'user' | 'assistant' | 'tool'
  content: string
  attachments: Array<{ id: string; name?: string; url: string }>
  actions: {
    plan?: AgentPlanItem[]
    actions?: AgentAction[]
    continue?: boolean
    suggestions?: string[]
    model?: string
    error?: boolean
  }
  created_at: string
}

export interface ImageAnalysis {
  texts: Array<{ text: string; bbox: [number, number, number, number]; color: string; bold: boolean }>
  subject: { name: string; bbox: [number, number, number, number] } | null
  model: string
}

export const agentApi = {
  /** 识图：文字块与主体位置（bbox 为相对宽高的 0-1 小数） */
  analyze(url: string, textModelId?: number): Promise<ImageAnalysis> {
    return http.post('/design/agent/analyze', { url, textModelId }, { timeout: 180_000 }).then((r) => r.data.data)
  },

  turn(req: AgentTurnRequest, signal?: AbortSignal): Promise<AgentTurnResponse> {
    return http.post('/design/agent/turn', req, { timeout: 180_000, signal }).then((r) => r.data.data)
  },

  messages(projectId: number): Promise<StoredMessage[]> {
    return http.get(`/design/projects/${projectId}/messages`).then((r) => r.data.data)
  },

  saveActions(projectId: number, messageId: number, actions: StoredMessage['actions']): Promise<void> {
    return http.patch(`/design/projects/${projectId}/messages/${messageId}`, { actions }).then(() => undefined)
  },
}
