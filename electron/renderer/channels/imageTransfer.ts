/** Channel image IO is independent of the local/OSS storage backend. */
export interface ChannelImageReference { file?: File; url?: string }
export interface ChannelTransferContext {
  baseUrl: string
  apiKey: string
  model: string
  cloud: boolean
  fetch: typeof fetch
}
export interface ChannelDownloadContext {
  fetch: typeof fetch
  baseUrl?: string
  apiKey?: string
  model?: string
}
export interface ChannelImageTransfer {
  prepareReferences(refs: ChannelImageReference[], context: ChannelTransferContext): Promise<string[]>
  download(url: string, context: ChannelDownloadContext): Promise<Blob>
}

export function channelUrl(base: string, pathname: string) {
  const root = base.replace(/\/+$/, '')
  return root.endsWith('/v1') && pathname.startsWith('/v1/') ? root + pathname.slice(3) : root + pathname
}
async function download(url: string, context: ChannelDownloadContext) {
  const response = await context.fetch(url)
  if (!response.ok) throw new Error(`下载渠道图片失败（HTTP ${response.status}）`)
  return response.blob()
}

const toapis: ChannelImageTransfer = {
  async prepareReferences(refs, context) {
    // Ordinary Gemini 3 Pro/3.1 Flash accept 6; VIP/official/Nano Banana 2.1 and GPT accept 14.
    const six = /gemini-3(?:\.1)?-(?:pro|flash)-image-preview$/.test(context.model)
    const limit = six ? 6 : 14
    if (refs.length > limit) throw new Error(`当前渠道模型最多支持 ${limit} 张参考图`)
    const files = new Map<File, Promise<string>>()
    const urls = new Map<string, Promise<string>>()
    const upload = async (ref: ChannelImageReference) => {
      if (context.cloud) {
        if (!ref.url || !/^https?:\/\//.test(ref.url) || !new URL(ref.url).hostname.endsWith('.aliyuncs.com')) {
          throw new Error('云端模式需要先把参考图保存到 OSS')
        }
        return ref.url
      }
      // Even a remote reference is downloaded locally and uploaded through this channel's API.
      const blob = ref.file || (ref.url ? await download(ref.url, context) : null)
      if (!blob) throw new Error('参考图缺少文件')
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(blob.type.split(';')[0]!)) throw new Error('ToAPIs 仅支持 JPEG、PNG、WebP、GIF')
      if (blob.size > 10 * 1024 * 1024) throw new Error('ToAPIs 单张参考图不能超过 10MB，请压缩后重试')
      const form = new FormData()
      form.append('purpose', 'generation')
      form.append('file', blob, ref.file?.name || 'reference.png')
      const response = await context.fetch(channelUrl(context.baseUrl, '/v1/uploads/images'), {
        method: 'POST', headers: { Authorization: `Bearer ${context.apiKey}` }, body: form,
      })
      const payload = await response.json()
      if (!response.ok || payload.success === false || !payload.data?.url) {
        throw new Error(payload.error?.message || payload.message || `参考图上传渠道失败（HTTP ${response.status}）`)
      }
      return String(payload.data.url)
    }
    const result: string[] = []
    for (const ref of refs) {
      let pending = ref.file ? files.get(ref.file) : ref.url ? urls.get(ref.url) : undefined
      if (!pending) {
        pending = upload(ref)
        if (ref.file) files.set(ref.file, pending)
        else if (ref.url) urls.set(ref.url, pending)
      }
      result.push(await pending)
    }
    return result
  },
  download,
}

// Add a channel-specific adapter here when another channel needs a different upload/download API.
const transfers = new Map<string, ChannelImageTransfer>([['toapis', toapis]])
export function registerChannelImageTransfer(code: string, adapter: ChannelImageTransfer) {
  if (!code || transfers.has(code)) throw new Error(`图片渠道适配器已存在：${code}`)
  transfers.set(code, adapter)
}
export function channelImageTransfer(code: string): ChannelImageTransfer {
  const adapter = transfers.get(code)
  if (!adapter) throw new Error(`尚未实现渠道图片传输：${code}`)
  return adapter
}
