/**
 * 宽高比 × 分辨率 → 渠道像素尺寸换算（纯函数，供生图适配器共用）。
 *
 * 规则（见 ai-provider 技术方案 §3.3）：
 *   基准边长：512→512 · 1K→1024 · 2K→2048 · 4K→4096
 *   aspectRatio 'w:h' → 长边 = 基准，短边 = 基准 × min/max，16px 对齐
 *   toapis 渠道直接透传字符串（size='3:4' + resolution='1K'），不经本换算
 */

const BASE_EDGE: Record<string, number> = {
  '512': 512,
  '1K': 1024,
  '2K': 2048,
  '4K': 4096,
  '8K': 8192,
}

const ALIGN = 16

function align16(n: number): number {
  return Math.max(ALIGN, Math.round(n / ALIGN) * ALIGN)
}

/** 解析 'w:h'（如 '3:4'）→ [w, h] 数字对；非法格式抛错 */
export function parseAspectRatio(ratio: string): [number, number] {
  const m = /^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/.exec(String(ratio || '').trim())
  if (!m) throw new Error(`非法的宽高比格式：${ratio}`)
  const w = Number(m[1])
  const h = Number(m[2])
  if (w <= 0 || h <= 0) throw new Error(`非法的宽高比数值：${ratio}`)
  return [w, h]
}

/**
 * 宽高比 + 分辨率 → 'WxH' 像素字符串（长边 = 基准边长，短边按比例，16px 对齐）。
 * 例：toPixelSize('3:4', '1K') → '768x1024'
 */
export function toPixelSize(aspectRatio: string, resolution: string): string {
  const base = BASE_EDGE[resolution]
  if (!base) throw new Error(`不支持的分辨率：${resolution}`)
  const [w, h] = parseAspectRatio(aspectRatio)
  if (w >= h) {
    // 横向/方形：长边 = 宽
    return `${align16(base)}x${align16(base * h / w)}`
  }
  // 纵向：长边 = 高
  return `${align16(base * w / h)}x${align16(base)}`
}

/** OpenAI 官方 GPT Image 2.6 的尺寸约束。按平台分辨率尽量保留所选宽高比。 */
export function toOpenAiGptImage26Size(
  aspectRatio: string,
  resolution: string,
  clamp: { maxEdge?: number; maxPixels?: number } = {},
): string {
  const base = BASE_EDGE[resolution]
  if (!base) throw new Error(`不支持的分辨率：${resolution}`)
  const [width, height] = parseAspectRatio(aspectRatio)
  const ratio = Math.max(width, height) / Math.min(width, height)
  if (ratio > 3) throw new Error(`OpenAI GPT Image 2.6 不支持宽高比 ${aspectRatio}`)

  const minPixels = 655_360
  const maxPixels = Math.min(8_294_400, clamp.maxPixels ?? Infinity)
  const maxEdge = Math.min(3840, clamp.maxEdge ?? Infinity)
  const minLongEdge = Math.sqrt(minPixels * ratio)
  const maxLongEdge = Math.min(maxEdge, Math.sqrt(maxPixels * ratio))
  const shortSide = (long: number) => Math.max(align16(long / ratio), Math.ceil(long / (3 * ALIGN)) * ALIGN)
  let long = align16(Math.min(Math.max(base, minLongEdge), maxLongEdge))
  let short = shortSide(long)
  while (long >= ALIGN && (long > maxEdge || long * short > maxPixels)) {
    long -= ALIGN
    short = shortSide(long)
  }
  while (long * short < minPixels) {
    long += ALIGN
    short = shortSide(long)
    if (long > maxEdge || long * short > maxPixels) throw new Error('OpenAI GPT Image 2.6 尺寸限制与渠道配置不兼容')
  }
  return width >= height ? `${long}x${short}` : `${short}x${long}`
}


/**
 * API易 gpt-image-2.5-vip 的离散尺寸表（10 比例 × 1K/2K/4K）。
 * 该渠道的 1K/4K 并非通用的长边 1024/4096，必须精确传官方档位才能稳定锁定输出尺寸。
 */
const APIYI_GPT_IMAGE_25_VIP_SIZES: Record<string, Record<string, string>> = {
  '1K': {
    '1:1': '1280x1280', '2:3': '848x1280', '3:2': '1280x848', '3:4': '960x1280',
    '4:3': '1280x960', '4:5': '1024x1280', '5:4': '1280x1024', '9:16': '720x1280',
    '16:9': '1280x720', '21:9': '1280x544',
  },
  '2K': {
    '1:1': '2048x2048', '2:3': '1360x2048', '3:2': '2048x1360', '3:4': '1536x2048',
    '4:3': '2048x1536', '4:5': '1632x2048', '5:4': '2048x1632', '9:16': '1152x2048',
    '16:9': '2048x1152', '21:9': '2048x864',
  },
  '4K': {
    '1:1': '2880x2880', '2:3': '2336x3520', '3:2': '3520x2336', '3:4': '2480x3312',
    '4:3': '3312x2480', '4:5': '2560x3216', '5:4': '3216x2560', '9:16': '2160x3840',
    '16:9': '3840x2160', '21:9': '3840x1632',
  },
}

export function toApiYiGptImage25VipSize(aspectRatio: string, resolution: string): string {
  const size = APIYI_GPT_IMAGE_25_VIP_SIZES[resolution]?.[aspectRatio]
  if (!size) throw new Error(`API易 gpt-image-2.5-vip 不支持尺寸组合：${resolution} / ${aspectRatio}`)
  return size
}

/** 从 'WxH' 解析像素对 */
export function parsePixelSize(size: string): [number, number] {
  const m = /^(\d+)\s*x\s*(\d+)$/i.exec(String(size || '').trim())
  if (!m) throw new Error(`非法的像素尺寸：${size}`)
  return [Number(m[1]), Number(m[2])]
}

/**
 * 渠道硬限制钳制：把 'WxH' 等比缩小到 maxEdge（单边上限）/ maxPixels（总像素上限）内，16px 对齐。
 * 只缩不放（界内尺寸原样返回）；对齐取整后可能略超上限，按长边逐档下调兜底（比例偏差在 16px 级，观感无损）。
 */
export function clampPixelSize(size: string, clamp: { maxEdge?: number; maxPixels?: number }): string {
  const maxEdge = Number.isFinite(clamp.maxEdge) ? clamp.maxEdge! : 0
  const maxPixels = Number.isFinite(clamp.maxPixels) ? clamp.maxPixels! : 0
  if (maxEdge <= 0 && maxPixels <= 0) return size
  let [w, h] = parsePixelSize(size)
  let scale = 1
  if (maxEdge > 0) scale = Math.min(scale, maxEdge / Math.max(w, h))
  if (maxPixels > 0) scale = Math.min(scale, Math.sqrt(maxPixels / (w * h)))
  if (scale >= 1) return size
  w = align16(w * scale)
  h = align16(h * scale)
  // 对齐上取整可能把尺寸顶回上限外：降长边直至满足（短边不动，保比例优先）
  while ((maxEdge > 0 && Math.max(w, h) > maxEdge) || (maxPixels > 0 && w * h > maxPixels)) {
    if (w >= h) w -= ALIGN
    else h -= ALIGN
    if (w < ALIGN || h < ALIGN) break
  }
  return `${w}x${h}`
}

/**
 * 在渠道支持的离散尺寸列表中取与目标最接近的一个。
 * 偏差（面积对角线近似，按长短边比例）> 10% 时报错 —— 属于管理员能力配置失误。
 */
export function nearestSupportedSize(target: string, supported: string[]): string {
  const [tw, th] = parsePixelSize(target)
  const tRatio = Math.max(tw, th) / Math.min(tw, th)
  let best: string | null = null
  let bestDiff = Infinity
  for (const s of supported) {
    let sw: number, sh: number
    try {
      [sw, sh] = parsePixelSize(s)
    } catch {
      continue
    }
    // 面积差 + 比例差 加权（比例差异对观感影响更大）
    const areaDiff = Math.abs(Math.log((sw * sh) / (tw * th)))
    const sRatio = Math.max(sw, sh) / Math.min(sw, sh)
    const ratioDiff = Math.abs(Math.log(sRatio / tRatio))
    const diff = ratioDiff * 2 + areaDiff
    if (diff < bestDiff) {
      bestDiff = diff
      best = s
    }
  }
  if (!best) throw new Error(`渠道不支持任何可用尺寸（目标 ${target}）`)
  const [bw, bh] = parsePixelSize(best)
  const deviation = Math.abs(Math.log((bw * bh) / (tw * th)))
  if (deviation > 0.1) {
    throw new Error(`目标尺寸 ${target} 与渠道支持的最接近尺寸 ${best} 偏差过大，请检查渠道能力配置`)
  }
  return best
}
