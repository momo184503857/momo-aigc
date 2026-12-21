/**
 * 浏览器直连 ToAPIs / OpenAI 兼容生图。
 * Authorization 只出现在发往上游的 fetch，不经过本站 http 客户端。
 */

const TOAPIS_FALLBACKS = ['https://toapis.cn', 'https://toapis.com']

export class UpstreamError extends Error {
  readonly cors: boolean
  constructor(message: string, cors = false) {
    super(message)
    this.cors = cors
  }
}

function joinUrl(base: string, path: string): string {
  const root = base.replace(/\/+$/, '')
  const tail = path.startsWith('/') ? path : `/${path}`
  if (root.endsWith('/v1') && tail.startsWith('/v1/')) return root + tail.slice(3)
  return root + tail
}

function bases(primary: string): string[] {
  const list = [primary, ...TOAPIS_FALLBACKS]
    .filter((item) => /^https?:\/\//i.test(item))
    .map((item) => item.replace(/\/+$/, ''))
  return [...new Set(list)]
}

function redact(message: string, apiKey: string): string {
  if (!apiKey || !message.includes(apiKey)) return message
  return message.split(apiKey).join('***')
}

function asUpstreamError(error: unknown, apiKey: string): UpstreamError {
  if (error instanceof UpstreamError) return new UpstreamError(redact(error.message, apiKey), error.cors)
  const err = error as { message?: string; name?: string }
  const raw = err?.message || '上游请求失败'
  const cors = err?.name === 'TypeError' || /failed to fetch|networkerror|load failed|cors/i.test(raw)
  const message = cors
    ? '浏览器无法直连上游（网络中断，或对方拒绝跨域）。请检查 Key 与 Base URL。Key 没有发到本服务器。'
    : redact(raw, apiKey)
  return new UpstreamError(message, cors)
}

async function readJson(res: Response): Promise<any> {
  const text = await res.text()
  try { return text ? JSON.parse(text) : null } catch { return { message: text.slice(0, 200) } }
}

function errorMessage(json: any, fallback: string): string {
  return json?.error?.message || json?.message || fallback
}

export interface ToapisBalance {
  unlimited: boolean
  remainCredits: number | null
  usedCredits: number | null
  creditsPerUsd: number | null
}

/** 浏览器直连 GET /v1/balance。Key 只出现在发往 ToAPIs 的 Authorization。 */
export async function fetchToapisBalance(baseUrl: string, apiKey: string): Promise<ToapisBalance> {
  let last: UpstreamError | null = null
  for (const base of bases(baseUrl || 'https://toapis.cn')) {
    try {
      const res = await fetch(joinUrl(base, '/v1/balance'), {
        headers: { Authorization: `Bearer ${apiKey}` },
      })
      const json = await readJson(res)
      if (res.status === 401 || res.status === 403) {
        throw new UpstreamError('上游拒绝了这把 Key（认证失败）。请到个人设置重新填写。Key 没有发到本服务器。')
      }
      if (!res.ok || json?.success === false || json?.error) {
        throw new UpstreamError(errorMessage(json, `查询余额失败（HTTP ${res.status}）`))
      }
      const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
      return {
        unlimited: json?.unlimited_quota === true,
        remainCredits: num(json?.remain_credits),
        usedCredits: num(json?.used_credits),
        creditsPerUsd: num(json?.credits_per_usd),
      }
    } catch (error) {
      const wrapped = asUpstreamError(error, apiKey)
      last = wrapped
      if (!wrapped.cors) throw wrapped
    }
  }
  throw last || new UpstreamError('浏览器无法查询 ToAPIs 余额。Key 没有发到本服务器。')
}

export async function testUpstreamKey(baseUrl: string, apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(joinUrl(baseUrl, '/v1/models'), {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    if (res.ok) return { ok: true, message: '连接成功。这次测试只发生在浏览器和上游之间。' }
    if (res.status === 401 || res.status === 403) return { ok: false, message: '上游拒绝了这把 Key（认证失败）' }
    const json = await readJson(res)
    return { ok: false, message: errorMessage(json, `连接失败（HTTP ${res.status}）`) }
  } catch (error) {
    return { ok: false, message: asUpstreamError(error, apiKey).message }
  }
}

function toPixelSize(aspectRatio: string, resolution: string): string {
  const base = resolution === '512' ? 512 : resolution === '2K' ? 2048 : resolution === '4K' ? 4096 : resolution === '8K' ? 8192 : 1024
  const match = /^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/.exec(aspectRatio.trim())
  if (!match) throw new UpstreamError(`非法的宽高比：${aspectRatio}`)
  const w = Number(match[1])
  const h = Number(match[2])
  const align = (n: number) => Math.max(16, Math.round(n / 16) * 16)
  if (w >= h) return `${align(base)}x${align(base * h / w)}`
  return `${align(base * w / h)}x${align(base)}`
}

function toapisBody(input: {
  logicalCode: string | null
  model: string
  prompt: string
  aspectRatio: string
  resolution: string
  imageUrls: string[]
}) {
  const size = input.aspectRatio || 'auto'
  if (input.logicalCode === 'gpt-image-2' || input.logicalCode === 'gpt-image-2.5' || input.logicalCode === 'gpt-image-2.6') {
    const body: Record<string, unknown> = {
      model: input.model,
      prompt: input.prompt,
      n: 1,
      size,
      resolution: input.resolution,
    }
    if (input.logicalCode === 'gpt-image-2') {
      body.response_format = 'url'
      body.quality = 'low'
    }
    if (input.logicalCode === 'gpt-image-2.5') body.quality = 'max'
    if (input.logicalCode === 'gpt-image-2.6') body.quality = 'high'
    if (input.imageUrls.length) body.reference_images = input.imageUrls
    return body
  }
  const body: Record<string, unknown> = {
    model: input.model,
    prompt: input.prompt,
    n: 1,
    size,
    metadata: { resolution: input.resolution },
  }
  if (input.imageUrls.length) body.image_urls = input.imageUrls
  return body
}

async function uploadToToapis(base: string, apiKey: string, file: Blob, filename: string): Promise<string> {
  const form = new FormData()
  form.append('purpose', 'generation')
  form.append('file', file, filename)
  const res = await fetch(joinUrl(base, '/v1/uploads/images'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  })
  const json = await readJson(res)
  if (!res.ok) throw new UpstreamError(errorMessage(json, '参考图上传失败'))
  const url = json?.data?.url
  if (typeof url !== 'string' || !url) throw new UpstreamError('渠道上传接口未返回图片地址')
  return url
}

export interface DirectRef {
  file?: File
  url?: string
}

async function blobFromRef(ref: DirectRef): Promise<{ blob: Blob; name: string } | { remoteUrl: string }> {
  if (ref.file) return { blob: ref.file, name: ref.file.name || 'reference.png' }
  if (!ref.url) throw new UpstreamError('参考图缺少文件')
  if (/^https?:\/\//i.test(ref.url)) return { remoteUrl: ref.url }
  const res = await fetch(ref.url)
  if (!res.ok) throw new UpstreamError('读取参考图失败')
  const blob = await res.blob()
  return { blob, name: 'reference.png' }
}

export async function submitToapis(input: {
  baseUrl: string
  apiKey: string
  logicalCode: string | null
  model: string
  prompt: string
  aspectRatio: string
  resolution: string
  refs: DirectRef[]
}): Promise<{ providerTaskId: string }> {
  let last: UpstreamError | null = null
  for (const base of bases(input.baseUrl)) {
    try {
      const imageUrls: string[] = []
      for (const ref of input.refs) {
        const material = await blobFromRef(ref)
        if ('remoteUrl' in material) imageUrls.push(material.remoteUrl)
        else imageUrls.push(await uploadToToapis(base, input.apiKey, material.blob, material.name))
      }
      const res = await fetch(joinUrl(base, '/v1/images/generations'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(toapisBody({ ...input, imageUrls })),
      })
      const json = await readJson(res)
      if (!res.ok) throw new UpstreamError(errorMessage(json, `创建生图任务失败（HTTP ${res.status}）`))
      if (!json?.id) throw new UpstreamError('上游未返回任务 ID')
      return { providerTaskId: String(json.id) }
    } catch (error) {
      const wrapped = asUpstreamError(error, input.apiKey)
      last = wrapped
      if (!wrapped.cors) throw wrapped
    }
  }
  throw last || new UpstreamError('浏览器无法直连 ToAPIs')
}

export async function pollToapis(baseUrl: string, apiKey: string, providerTaskId: string): Promise<{
  status: 'queued' | 'in_progress' | 'completed' | 'failed'
  progress: number
  resultUrls: string[]
  errorMessage?: string
}> {
  let last: UpstreamError | null = null
  for (const base of bases(baseUrl)) {
    try {
      const res = await fetch(joinUrl(base, `/v1/images/generations/${encodeURIComponent(providerTaskId)}`), {
        headers: { Authorization: `Bearer ${apiKey}` },
      })
      const json = await readJson(res)
      if (!res.ok) throw new UpstreamError(errorMessage(json, `查询任务失败（HTTP ${res.status}）`))
      const status = ['queued', 'in_progress', 'completed', 'failed'].includes(json?.status) ? json.status : 'in_progress'
      return {
        status,
        progress: Number(json?.progress) || 0,
        resultUrls: (json?.result?.data || []).map((item: { url?: string }) => item.url).filter(Boolean),
        errorMessage: json?.error?.message,
      }
    } catch (error) {
      const wrapped = asUpstreamError(error, apiKey)
      last = wrapped
      if (!wrapped.cors) throw wrapped
    }
  }
  throw last || new UpstreamError('浏览器无法查询 ToAPIs 任务')
}

export async function submitOpenAiImage(input: {
  baseUrl: string
  apiKey: string
  model: string
  prompt: string
  aspectRatio: string
  resolution: string
  refs: DirectRef[]
}): Promise<Array<{ url?: string; blob?: Blob }>> {
  const isAutoAspect = !input.aspectRatio || input.aspectRatio === 'auto'
  const size = isAutoAspect ? undefined : toPixelSize(input.aspectRatio, input.resolution)
  const headers = { Authorization: `Bearer ${input.apiKey}` }
  try {
    if (input.refs.length === 0) {
      const res = await fetch(joinUrl(input.baseUrl, '/v1/images/generations'), {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: input.model, prompt: input.prompt, n: 1, ...(size ? { size } : {}), response_format: 'url' }),
      })
      const json = await readJson(res)
      if (!res.ok) throw new UpstreamError(errorMessage(json, `生图失败（HTTP ${res.status}）`))
      return normalizeImages(json)
    }
    const form = new FormData()
    form.append('model', input.model)
    form.append('prompt', input.prompt)
    form.append('n', '1')
    if (size) form.append('size', size)
    form.append('response_format', 'url')
    for (const [index, ref] of input.refs.entries()) {
      const material = await blobFromRef(ref)
      if ('remoteUrl' in material) {
        const downloaded = await fetch(material.remoteUrl)
        if (!downloaded.ok) throw new UpstreamError('读取参考图失败')
        form.append('image', await downloaded.blob(), `reference-${index + 1}.png`)
      } else {
        form.append('image', material.blob, material.name)
      }
    }
    const res = await fetch(joinUrl(input.baseUrl, '/v1/images/edits'), { method: 'POST', headers, body: form })
    const json = await readJson(res)
    if (!res.ok) throw new UpstreamError(errorMessage(json, `图生图失败（HTTP ${res.status}）`))
    return normalizeImages(json)
  } catch (error) {
    throw asUpstreamError(error, input.apiKey)
  }
}

function normalizeImages(json: any): Array<{ url?: string; blob?: Blob }> {
  const items = Array.isArray(json?.data) ? json.data : []
  const images = items.map((item: any) => {
    if (typeof item?.url === 'string' && item.url) return { url: item.url }
    if (typeof item?.b64_json === 'string' && item.b64_json) {
      const binary = atob(item.b64_json)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      return { blob: new Blob([bytes], { type: 'image/png' }) }
    }
    return null
  }).filter(Boolean) as Array<{ url?: string; blob?: Blob }>
  if (!images.length) throw new UpstreamError('上游未返回图片')
  return images
}
