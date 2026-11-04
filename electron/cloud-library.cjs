'use strict'

// Explicit, read-only cloud -> local import. This is the only desktop operation
// allowed to download old cloud template objects; ordinary image IO stays local.
const crypto = require('node:crypto')
const { isOssHost } = require('./desktop-storage.cjs')
const ACTIVE = new Set(['reading', 'importing'])
const IMAGE_LIMIT = 20 * 1024 * 1024

function createCloudLibraryMigration({ storage, apiOrigin, fetchImpl = fetch }) {
  const origin = new URL(apiOrigin).origin
  let job = null
  const isRunning = () => !!job && ACTIVE.has(job.state.status)
  const empty = () => ({ status: 'idle', phase: '', current: '', total: 0, processed: 0,
    prompts: { added: 0, skipped: 0, failed: 0 }, templates: { added: 0, skipped: 0, failed: 0 }, errors: [], error: '' })
  function snapshot(owner) { return structuredClone(job?.owner === String(owner) ? job.state : empty()) }
  function checkOwner(owner) {
    if (!/^\d{1,16}$/.test(String(owner))) throw new Error('请先登录桌面版')
    return String(owner)
  }
  async function bytes(response, limit, signal) {
    if (Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel()
      throw new Error(limit === IMAGE_LIMIT ? '模板图片超过 20MB' : '云端资料过大，请分批整理后重试')
    }
    const chunks = []; let length = 0
    for await (const chunk of response.body || []) {
      signal.throwIfAborted()
      length += chunk.length
      if (length > limit) throw new Error(limit === IMAGE_LIMIT ? '模板图片超过 20MB' : '云端资料过大')
      chunks.push(chunk)
    }
    signal.throwIfAborted()
    return Buffer.concat(chunks)
  }
  function cloudImageUrl(value, item, storageHost) {
    let url
    try { url = new URL(value, origin) } catch { throw new Error('云端模板图片地址无效') }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('云端模板图片地址无效')
    const siteFile = url.origin === origin && url.pathname.startsWith('/api/files/')
    const configured = !!storageHost && url.hostname === storageHost
    // Also support an old OSS bucket after the website has changed buckets.
    const bucket = typeof item.oss_bucket === 'string' ? item.oss_bucket : ''
    let objectMatches = false
    try { objectMatches = decodeURIComponent(url.pathname.slice(1)) === item.oss_object_key } catch { /* reject malformed path */ }
    const legacy = /^[a-z0-9][a-z0-9-]{1,62}$/.test(bucket) && isOssHost(url.hostname)
      && url.hostname.startsWith(bucket + '.') && objectMatches
    if (!siteFile && !configured && !legacy) throw new Error('模板图片不在本站的云端存储中，请检查云端图片地址')
    return url
  }
  async function run(active, token, selected) {
    const state = active.state, controller = active.controller
    const signal = timeout => AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)])
    async function get(pathname) {
      const requestSignal = signal(30_000)
      const response = await fetchImpl(new URL(pathname, origin), { method: 'GET', redirect: 'error', signal: requestSignal,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
      if (response.status === 401 || response.status === 403) throw new Error('云端登录已失效，请重新登录后再导入')
      if (!response.ok) throw new Error(`读取云端资料失败（HTTP ${response.status}）`)
      let payload
      try { payload = JSON.parse((await bytes(response, 50 * 1024 * 1024, requestSignal)).toString('utf8')) } catch (error) {
        if (error instanceof SyntaxError) throw new Error('云端返回的资料格式无效')
        throw error
      }
      if (payload?.success !== true || payload.data === undefined) throw new Error('云端返回的资料格式无效')
      return payload.data
    }
    async function download(item, storageHost) {
      let url = cloudImageUrl(item.public_url, item, storageHost)
      const requestSignal = signal(90_000)
      for (let count = 0; count <= 5; count++) {
        // Never send the account token or an upstream API Key to an image host.
        const response = await fetchImpl(url, { method: 'GET', redirect: 'manual', signal: requestSignal })
        if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
          await response.body?.cancel()
          url = cloudImageUrl(new URL(response.headers.get('location'), url).href, item, storageHost)
          continue
        }
        if (!response.ok) throw new Error(`模板图片下载失败（HTTP ${response.status}）`)
        return storage.saveImage({ owner: active.owner, scope: 'templates', bytes: await bytes(response, IMAGE_LIMIT, requestSignal) })
      }
      throw new Error('模板图片重定向次数过多')
    }
    const me = await get('/api/me')
    if (String(me?.id) !== active.owner) throw new Error('云端账号与当前本地账号不一致，请重新登录')
    let prompts = [], templates = [], storageHost = ''
    if (selected.prompts) {
      state.phase = '读取云端提示词'
      prompts = await get('/api/prompts')
      if (!Array.isArray(prompts)) throw new Error('云端提示词格式无效')
    }
    if (selected.templates) {
      state.phase = '读取云端模板'
      const mode = await get('/api/oss/mode')
      storageHost = String(mode.ossHost || '').toLowerCase()
      const seen = new Set()
      for (let page = 1; page <= 10_000; page++) {
        const result = await get(`/api/templates?page=${page}&pageSize=100`)
        if (!Array.isArray(result?.records) || !Number.isInteger(result.total) || result.total < 0) throw new Error('云端模板分页格式无效')
        let fresh = 0
        for (const item of result.records) {
          const key = String(item?.id ?? '')
          if (!key || seen.has(key)) continue
          seen.add(key); templates.push(item); fresh++
        }
        if (templates.length >= result.total) break
        if (!fresh || page === 10_000) throw new Error('云端模板列表发生变化或分页异常，请重新导入')
      }
    }
    state.total = prompts.length + templates.length
    state.status = 'importing'
    const images = new Map()
    for (const [kind, items] of [['prompts', prompts], ['templates', templates]]) {
      state.phase = kind === 'prompts' ? '导入提示词' : '下载并导入模板'
      for (const item of items) {
        controller.signal.throwIfAborted()
        state.current = String(item?.name || item?.original_filename || '未命名条目').slice(0, 160)
        try {
          if (storage.hasCloudItem(active.owner, kind, item?.id)) state[kind].skipped++
          else {
            let image
            if (kind === 'templates') {
              const url = cloudImageUrl(item.public_url, item, storageHost).href
              image = images.get(url)
              if (!image) { image = await download(item, storageHost); images.set(url, image) }
            }
            controller.signal.throwIfAborted()
            if (storage.importCloudItem(active.owner, kind, item, image)) state[kind].added++
            else state[kind].skipped++
          }
        } catch (error) {
          if (controller.signal.aborted) throw error
          state[kind].failed++
          if (state.errors.length < 100) state.errors.push({ kind, name: state.current, message: error.message.slice(0, 240) })
        }
        state.processed++
        // Let IPC progress/cancel requests and normal desktop tasks run between records.
        await new Promise(resolve => setImmediate(resolve))
      }
    }
    state.status = state.prompts.failed + state.templates.failed ? 'partial' : 'completed'
    state.phase = '导入结束'; state.current = ''
  }
  function start({ owner, token, prompts = true, templates = true }) {
    owner = checkOwner(owner)
    if (isRunning()) throw new Error('已有云端资料正在导入，请等待完成')
    if (typeof token !== 'string' || !token || token.length > 64_000) throw new Error('请先登录桌面版')
    if (typeof prompts !== 'boolean' || typeof templates !== 'boolean' || (!prompts && !templates)) throw new Error('请至少选择一种导入内容')
    const active = { owner, controller: new AbortController(), state: { ...empty(), id: crypto.randomUUID(), status: 'reading', phase: '校验云端账号' } }
    job = active
    active.promise = run(active, token, { prompts, templates }).catch(error => {
      active.state.status = active.controller.signal.aborted ? 'cancelled' : 'failed'
      active.state.phase = active.state.status === 'cancelled' ? '已停止导入' : '导入失败'
      active.state.error = active.controller.signal.aborted ? '' : error.message.slice(0, 240)
      active.state.current = ''
    })
    return snapshot(owner)
  }
  function cancel(owner) {
    if (job?.owner === checkOwner(owner) && isRunning()) job.controller.abort()
    return snapshot(owner)
  }
  return { start, snapshot, cancel, isRunning, stop: () => job && cancel(job.owner),
    settled: async () => { if (job) await job.promise; return job && snapshot(job.owner) } }
}

module.exports = { createCloudLibraryMigration }
