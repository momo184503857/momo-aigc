/** 与服务端 videoProtocol.PromptPart 同形，供编辑器回传。图片/视频/音频 index 从 1 开始。 */
export interface PromptPart {
  type: 'text' | 'image' | 'video' | 'audio'
  text?: string
  index?: number
}
