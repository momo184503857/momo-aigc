export const SUNBURST_MODEL = 'gpt-image-2.6-sunburst'
export const SUNBURST_QUALITIES = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export const SUNBURST_COMPLEXITIES = ['low', 'medium', 'high'] as const

export type SunburstQuality = typeof SUNBURST_QUALITIES[number]
export type SunburstComplexity = typeof SUNBURST_COMPLEXITIES[number]

export const DEFAULT_SUNBURST_QUALITY: SunburstQuality = 'high'
export const DEFAULT_SUNBURST_COMPLEXITY: SunburstComplexity = 'medium'

export interface SunburstOptions {
  quality?: SunburstQuality
  complexity?: SunburstComplexity
}
