import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import type { StorageConfig } from './storageConfig.js'
import { isManagedGenerationKey } from './imageRetention.js'
import type { RetainedImage, RetentionIO } from './imageRetention.js'

/** Minimal OSS V4 client: credentials remain in headers; only fixed operations. */
export async function retentionOssRequest(cfg: StorageConfig, method: 'GET' | 'HEAD' | 'DELETE', key = '', query: Record<string, string> = {}, timeout = 15_000) {
  const { bucket, endpoint, accessKeyId, accessKeySecret } = cfg.oss
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) || !/^oss-[a-z0-9-]+\.aliyuncs\.com$/.test(endpoint) || !accessKeyId || !accessKeySecret) throw new Error('OSS 清理配置不完整或地址无效')
  const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  const encodedKey = key.split('/').map(encode).join('/')
  const timestamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const date = timestamp.slice(0, 8), region = endpoint.split('.')[0].slice(4).replace(/-internal$/, '')
  const scope = `${date}/${region}/oss/aliyun_v4_request`
  const qs = Object.keys(query).sort().map(k => encode(k) + (query[k] ? `=${encode(query[k])}` : '')).join('&')
  const headers: Record<string, string> = { 'x-oss-content-sha256': 'UNSIGNED-PAYLOAD', 'x-oss-date': timestamp }
  const canonical = `${method}\n/${bucket}/${encodedKey}\n${qs}\nx-oss-content-sha256:UNSIGNED-PAYLOAD\nx-oss-date:${timestamp}\n\n\nUNSIGNED-PAYLOAD`
  const toSign = `OSS4-HMAC-SHA256\n${timestamp}\n${scope}\n${crypto.createHash('sha256').update(canonical).digest('hex')}`
  let signing: Buffer = Buffer.from(`aliyun_v4${accessKeySecret}`)
  for (const part of [date, region, 'oss', 'aliyun_v4_request']) signing = crypto.createHmac('sha256', signing).update(part).digest()
  headers.Authorization = `OSS4-HMAC-SHA256 Credential=${accessKeyId}/${scope},Signature=${crypto.createHmac('sha256', signing).update(toSign).digest('hex')}`
  const response = await fetch(`https://${bucket}.${endpoint}/${encodedKey}${qs ? `?${qs}` : ''}`, { method, headers, signal: AbortSignal.timeout(timeout) })
  if (!response.ok && response.status !== 404) throw new Error(`OSS ${method} HTTP ${response.status}`)
  return response
}
function xml(text: string, tag: string) {
  const value = text.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] ?? ''
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}
export function createRetentionStorage(config: () => StorageConfig, uploadsRoot: string, thumbnailsRoot: string): RetentionIO {
  return {
    async *inventory() {
      // Historical files from both modes remain managed after a mode switch.
      async function* walk(dir: string): AsyncGenerator<{ url: string; storedAt: number; size: number }> {
        let entries
        try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e }
        for (const entry of entries) {
          if (entry.isSymbolicLink()) continue
          const target = path.join(dir, entry.name)
          if (entry.isDirectory()) yield* walk(target)
          else if (entry.isFile()) {
            const stat = await fs.stat(target)
            yield { url: `/api/files/${path.relative(uploadsRoot, target).split(path.sep).join('/')}`, storedAt: stat.mtimeMs, size: stat.size }
          }
        }
      }
      for (const scope of ['inputs', 'results']) yield* walk(path.join(uploadsRoot, scope))
      const cfg = config()
      if (!cfg.oss.bucket || !cfg.oss.accessKeyId || !cfg.oss.accessKeySecret) {
        if (cfg.mode === 'oss') throw new Error('OSS 清理配置缺失')
        return
      }
      const version = await retentionOssRequest(cfg, 'GET', '', { versioning: '' })
      if (!version.ok || xml(await version.text(), 'Status')) throw new Error('版本控制状态异常，已跳过 OSS 自动清理')
      for (const prefix of ['inputs/', 'results/']) {
        let marker = ''
        do {
          const response = await retentionOssRequest(cfg, 'GET', '', { prefix, 'max-keys': '1000', 'encoding-type': 'url', ...(marker ? { marker } : {}) })
          if (!response.ok) throw new Error('OSS 对象清单读取失败')
          const text = await response.text()
          if (!text.includes('<ListBucketResult')) throw new Error('OSS 对象清单格式无效')
          for (const match of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
            const key = decodeURIComponent(xml(match[1], 'Key'))
            if (!key.startsWith(prefix)) throw new Error('OSS 返回了范围外对象')
            const storedAt = Date.parse(xml(match[1], 'LastModified')), size = Number(xml(match[1], 'Size'))
            if (!Number.isFinite(storedAt) || !Number.isFinite(size) || size < 0) throw new Error('OSS 对象元数据无效')
            yield { url: `https://${cfg.oss.bucket}.${cfg.oss.endpoint}/${key}`, storedAt, size }
          }
          const next = xml(text, 'IsTruncated') === 'true' ? decodeURIComponent(xml(text, 'NextMarker')) : ''
          if (xml(text, 'IsTruncated') === 'true' && (!next || next === marker)) throw new Error('OSS 对象分页未前进')
          marker = next
        } while (marker)
      }
    },
    async remove(asset: RetainedImage) {
      if (!isManagedGenerationKey(asset.object_key) || !['inputs','results'].includes(asset.scope) || !asset.object_key.startsWith(`${asset.scope}/`) || asset.permanent) throw new Error('禁止清理模板或范围外对象')
      if (asset.storage_mode === 'oss') {
        const cfg = config()
        if (asset.bucket !== cfg.oss.bucket || asset.endpoint !== cfg.oss.endpoint) throw new Error('存储配置已变化，跳过旧 Bucket 对象')
        const head = await retentionOssRequest(cfg, 'HEAD', asset.object_key, {}, 1500)
        if (head.status === 404) return 0
        const modified = Date.parse(head.headers.get('last-modified') || '')
        if (!Number.isFinite(modified) || modified > asset.stored_at + 1000) throw new Error('对象已变更，等待下轮重新盘点')
        const bytes = Number(head.headers.get('content-length'))
        if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error('无法确认 OSS 对象大小')
        const deleted = await retentionOssRequest(cfg, 'DELETE', asset.object_key, {}, 1500)
        if (![200,204,404].includes(deleted.status)) throw new Error('OSS 删除未确认')
        return deleted.status === 404 ? 0 : bytes
      }
      const root = await fs.realpath(uploadsRoot).catch(error => { if (error.code === 'ENOENT') return path.resolve(uploadsRoot); throw error })
      const target = path.resolve(root, asset.object_key)
      if (!target.startsWith(root + path.sep)) throw new Error('本地对象路径越界')
      let bytes = 0
      try {
        const real = await fs.realpath(target)
        if (real !== target) throw new Error('拒绝清理软链接对象')
        const stat = await fs.stat(real)
        if (!stat.isFile() || stat.mtimeMs > asset.stored_at + 1) throw new Error('本地对象已变更')
        bytes = stat.size; await fs.unlink(real)
      } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e }
      const digest = crypto.createHash('sha256').update(asset.object_key).digest('hex')
      await fs.rm(path.join(thumbnailsRoot, 'v1', digest.slice(0,2), `${digest}.webp`), { force: true })
      return bytes
    },
  }
}
