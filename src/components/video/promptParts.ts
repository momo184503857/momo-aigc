/** 与服务端 videoProtocol.PromptPart 同形，供编辑器回传。图片/视频/音频 index 从 1 开始。 */
export interface PromptPart {
  type: 'text' | 'image' | 'video' | 'audio'
  text?: string
  index?: number
}

export interface RestorableMediaItem {
  kind: 'image' | 'video' | 'audio'
  url: string
  duration?: number
}

export interface MentionLookupAsset {
  id: string
  kind: 'image' | 'video' | 'audio'
  label: string
  preview: string
}

export type PromptSegment<T extends MentionLookupAsset = MentionLookupAsset> =
  | { type: 'text'; text: string }
  | { type: 'asset'; asset: T }

/**
 * 从历史任务的 inputMedia 解析出标准多模态素材列表。
 * 兼容当前数组格式（[{ kind, url, duration }]）与早期首尾帧对象格式。
 */
export function extractTaskReferences(inputMedia: unknown): RestorableMediaItem[] {
  if (Array.isArray(inputMedia)) {
    const items: RestorableMediaItem[] = []
    for (const entry of inputMedia) {
      if (typeof entry === 'string' && entry.trim()) {
        items.push({ kind: 'image', url: entry.trim() })
        continue
      }
      if (!entry || typeof entry !== 'object') continue
      const obj = entry as Record<string, unknown>
      const kind = obj.kind
      const url = String(obj.url || '').trim()
      if ((kind !== 'image' && kind !== 'video' && kind !== 'audio') || !url) continue
      const duration = typeof obj.duration === 'number' && Number.isFinite(obj.duration) ? obj.duration : undefined
      items.push({ kind, url, duration })
    }
    return items
  }
  if (inputMedia && typeof inputMedia === 'object') {
    const obj = inputMedia as Record<string, unknown>
    const items: RestorableMediaItem[] = []
    for (const key of ['firstFrameUrl', 'lastFrameUrl']) {
      const url = typeof obj[key] === 'string' ? obj[key].trim() : ''
      if (url) items.push({ kind: 'image', url })
    }
    return items
  }
  return []
}

const MENTION_TOKEN_RE = /@image_(\d+)|@video_(\d+)|@audio_(\d+)|图片(\d+)(?![\d:%])(?!\.\d)|视频(\d+)(?![\d:%])(?!\.\d)|音频(\d+)(?![\d:%])(?!\.\d)|图(\d+)(?![\d:%])(?!\.\d)/g

/**
 * 将历史任务中已合成为各模型协议语法的提示词（图1 / 图片1 / 视频1 / 音频1 / @image_1 / @video_1 / @audio_1）
 * 反向还原为文本片段与可交互素材引用芯片。仅当对应序号的素材存在时才转为芯片，否则保留原文本。
 */
export function parsePromptToSegments<T extends MentionLookupAsset>(prompt: string, assets: T[]): PromptSegment<T>[] {
  if (!prompt) return []
  const byKind: Record<'image' | 'video' | 'audio', T[]> = { image: [], video: [], audio: [] }
  for (const asset of assets) {
    byKind[asset.kind].push(asset)
  }
  const segments: PromptSegment<T>[] = []
  const pushText = (chunk: string) => {
    if (!chunk) return
    const last = segments[segments.length - 1]
    if (last && last.type === 'text') last.text += chunk
    else segments.push({ type: 'text', text: chunk })
  }
  let cursor = 0
  MENTION_TOKEN_RE.lastIndex = 0
  for (const match of prompt.matchAll(MENTION_TOKEN_RE)) {
    const start = match.index ?? 0
    if (start > cursor) pushText(prompt.slice(cursor, start))
    const raw = match[0]
    let kind: 'image' | 'video' | 'audio' = 'image'
    let rawIndex = ''
    if (match[1]) { kind = 'image'; rawIndex = match[1] }
    else if (match[2]) { kind = 'video'; rawIndex = match[2] }
    else if (match[3]) { kind = 'audio'; rawIndex = match[3] }
    else if (match[4]) { kind = 'image'; rawIndex = match[4] }
    else if (match[5]) { kind = 'video'; rawIndex = match[5] }
    else if (match[6]) { kind = 'audio'; rawIndex = match[6] }
    else if (match[7]) { kind = 'image'; rawIndex = match[7] }
    const index = Number(rawIndex)
    const target = Number.isInteger(index) && index >= 1 ? byKind[kind][index - 1] : undefined
    if (target) {
      segments.push({ type: 'asset', asset: target })
    } else {
      pushText(raw)
    }
    cursor = start + raw.length
  }
  if (cursor < prompt.length) pushText(prompt.slice(cursor))
  return segments
}
