import { PALETTE_FALLBACK, withAlpha } from './contentColors'

/** Konva 只认具体颜色值：从主题 Token 解析一份调色板，主题切换时重新读取。 */
export interface CanvasPalette {
  primary: string
  foreground: string
  mutedForeground: string
  muted: string
  card: string
  border: string
  background: string
  destructive: string
  destructiveSoft: string
}

const FALLBACK: CanvasPalette = { ...PALETTE_FALLBACK }

export function readPalette(el: Element | null): CanvasPalette {
  if (!el) return FALLBACK
  const style = getComputedStyle(el)
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const destructive = pick('--destructive', FALLBACK.destructive)
  return {
    primary: pick('--primary', FALLBACK.primary),
    foreground: pick('--foreground', FALLBACK.foreground),
    mutedForeground: pick('--muted-foreground', FALLBACK.mutedForeground),
    muted: pick('--muted', FALLBACK.muted),
    card: pick('--card', FALLBACK.card),
    border: pick('--border', FALLBACK.border),
    background: pick('--background', FALLBACK.background),
    destructive,
    destructiveSoft: withAlpha(destructive, 0.08),
  }
}

