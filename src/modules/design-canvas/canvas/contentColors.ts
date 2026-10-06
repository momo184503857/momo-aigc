/**
 * 画布内容色（唯一允许出现颜色字面量的设计画布文件，已在 scripts/verify-design-system.mjs 登记）。
 *
 * Konva 直接绘制像素、无法读取 CSS Token；这里的颜色属于「画布内容 / 导出像素 / 发给 AI 的标记」，
 * 不是界面样式：新建形状的默认填充、文字兜底色、取色预设、编辑会话的标记与遮罩、
 * 以及与服务端预处理（design-ops）保持一致的标记色。界面颜色一律走主题 Token（见 palette.ts）。
 */

/** 新建形状 / 画板 / 文字的默认内容色 */
export const CONTENT = {
  shapeFill: '#e7e5e4',
  frameFill: '#ffffff',
  ink: '#1c1917',
} as const

/** 取色面板预设 */
export const SWATCHES = [
  '#000000', '#ffffff', '#6b7280', '#e7e5e4', '#ef4444', '#f97316', '#facc15',
  '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899',
] as const

/** 画布覆盖层（对齐线、编辑会话遮罩与标记）；红色标记与服务端 mark-strokes / mark-points 一致 */
export const OVERLAY = {
  guide: '#f43f5e',
  handleFill: '#ffffff',
  cropShade: 'rgba(0, 0, 0, 0.45)',
  expandShade: 'rgba(128, 128, 128, 0.55)',
  eraseStroke: 'rgba(255, 0, 0, 0.55)',
  pin: '#ef4444',
  pinText: '#ffffff',
  textBox: '#3b82f6',
  textBoxFill: 'rgba(59, 130, 246, 0.08)',
  textBoxChangedFill: 'rgba(255, 122, 0, 0.12)',
  hitArea: 'rgba(0, 0, 0, 0.001)',
} as const

/** 发给生图模型的提示词中引用的颜色（与服务端扩边填充色、去背景白底一致） */
export const PROMPT_COLORS = {
  padGray: '#808080',
  pureWhite: '#FFFFFF',
} as const

/** 主题 Token 读取失败时的兜底（与 theme.css 浅色模式一致） */
export const PALETTE_FALLBACK = {
  primary: '#ff7a00',
  foreground: '#1c1917',
  mutedForeground: '#6b6560',
  muted: '#efeeec',
  card: '#ffffff',
  border: '#d4d0ca',
  background: '#f6f6f5',
  destructive: '#b42318',
  destructiveSoft: '#fdecea',
} as const

/** #RRGGBB → rgba()，用于由主题色派生半透明填充 */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}
