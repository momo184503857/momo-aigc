'use strict'

// Explicit, read-only cloud -> local import. This is the only desktop operation
// allowed to download old cloud objects; ordinary image IO stays local.
const crypto = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const { isOssHost } = require('./desktop-storage.cjs')
const ACTIVE = new Set(['reading', 'importing'])
const IMAGE_LIMIT = 20 * 1024 * 1024

function createCloudLibraryMigration({ storage, apiOrigin, fetchImpl = fetch, onSettled = () => {},
  waitImpl = (ms, signal) => delay(ms, undefined, { signal }) }) {
  const origin = new URL(apiOrigin).origin
  let job = null
  const isRunning = () => !!job && ACTIVE.has(job.state.status)
  const empty = () => ({ status: 'idle', phase: '', current: '', total: 0, processed: 0,
    prompts: { added: 0, skipped: 0, failed: 0 }, templates: { added: 0, skipped: 0, failed: 0 },
    generations: { added: 0, skipped: 0, failed: 0 }, missingImages: 0, activeRecords: 0, errors: [], error: '' })
  function snapshot(owner) { return structuredClone(job?.owner === String(owner) ? job.state : empty()) }
  function checkOwner(owner) {
    if (!/^\d{1,16}$/.test(String(owner))) throw new Error('请先登录桌面版')
    return String(owner)
  }
  async function bytes(response, limit, signal) {
    if (Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel()
      throw new Error(limit === IMAGE_LIMIT ? '云端图片超过 20MB' : '云端资料过大，请分批整理后重试')
    }
    const chunks = []; let length = 0
    for await (const chunk of response.body || []) {
      signal.throwIfAborted()
      length += chunk.length
      if (length > limit) throw new Error(limit === IMAGE_LIMIT ? '云端图片超过 20MB' : '云端资料过大')
      chunks.push(chunk)
    }
    signal.throwIfAborted()
    return Buffer.concat(chunks)
  }
  function cloudImageUrl(value, item, storageHost, historyOwner) {
    let url
    try { url = new URL(value, origin) } catch { throw new Error('云端图片地址无效') }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('云端图片地址无效')
    const siteFile = url.origin === origin && url.pathname.startsWith('/api/files/')
    const configured = !!storageHost && url.hostname === storageHost
    // Also support an old OSS bucket after the website has changed buckets.
    const bucket = typeof item.oss_bucket === 'string' ? item.oss_bucket : ''
    let objectMatches = false
    try { objectMatches = decodeURIComponent(url.pathname.slice(1)) === item.oss_object_key } catch { /* reject malformed path */ }
    const legacy = /^[a-z0-9][a-z0-9-]{1,62}$/.test(bucket) && isOssHost(url.hostname)
      && url.hostname.startsWith(bucket + '.') && objectMatches
    const legacyHistory = historyOwner && isOssHost(url.hostname)
      && new RegExp(`^/(?:inputs|results|templates|materials)/${historyOwner}/`).test(url.pathname)
    if (!siteFile && !configured && !legacy && !legacyHistory) throw new Error('图片不在本站的云端存储中，请检查云端图片地址')
    return url
  }
  async function run(active, token, selected) {
    const state = active.state, controller = active.controller
    const signal = timeout => AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)])
    async function get(pathname, attempt = 0) {
      const requestSignal = signal(30_000)
      const response = await fetchImpl(new URL(pathname, origin), { method: 'GET', redirect: 'error', signal: requestSignal,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
      if (response.status === 401 || response.status === 403) throw new Error('云端登录已失效，请重新登录后再导入')
      if (response.status === 429 && attempt < 2) {
        const milliseconds = Math.max(1000, Math.min(60_000, (Number(response.headers.get('retry-after')) || 3) * 1000))
        await response.body?.cancel()
        state.phase = '云端请求繁忙，稍后自动继续'
        await waitImpl(milliseconds, controller.signal)
        controller.signal.throwIfAborted()
        return get(pathname, attempt + 1)
      }
      if (!response.ok) throw new Error(`读取云端资料失败（HTTP ${response.status}）`)
      let payload
      try { payload = JSON.parse((await bytes(response, 50 * 1024 * 1024, requestSignal)).toString('utf8')) } catch (error) {
        if (error instanceof SyntaxError) throw new Error('云端返回的资料格式无效')
        throw error
      }
      if (payload?.success !== true || payload.data === undefined) throw new Error('云端返回的资料格式无效')
      return payload.data
    }
    async function download(item, storageHost, scope = 'templates', historyOwner) {
      let url = cloudImageUrl(item.public_url, item, storageHost, historyOwner)
      const requestSignal = signal(90_000)
      for (let count = 0; count <= 5; count++) {
        // Never send the account token or an upstream API Key to an image host.
        const response = await fetchImpl(url, { method: 'GET', redirect: 'manual', signal: requestSignal })
        if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
          await response.body?.cancel()
          url = cloudImageUrl(new URL(response.headers.get('location'), url).href, item, storageHost, historyOwner)
          continue
        }
        if (!response.ok) {
          const error = new Error(`云端图片下载失败（HTTP ${response.status}）`)
          error.httpStatus = response.status
          throw error
        }
        return storage.saveImage({ owner: active.owner, scope, bytes: await bytes(response, IMAGE_LIMIT, requestSignal) })
      }
      throw new Error('云端图片重定向次数过多')
    }
    const me = await get('/api/me')
    if (String(me?.id) !== active.owner) throw new Error('云端账号与当前本地账号不一致，请重新登录')
    let prompts = [], templates = [], storageHost = '', firstHistory = null, lastHistoryRead = 0
    if (selected.prompts) {
      state.phase = '读取云端提示词'
      prompts = await get('/api/prompts')
      if (!Array.isArray(prompts)) throw new Error('云端提示词格式无效')
    }
    if (selected.templates || selected.generations) {
      const mode = await get('/api/oss/mode')
      storageHost = String(mode.ossHost || '').toLowerCase()
    }
    if (selected.templates) {
      state.phase = '读取云端模板'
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
    async function historyPage(page) {
      // The user task-list endpoint permits 30 requests/minute, at most 50 rows/page.
      if (lastHistoryRead) await waitImpl(Math.max(0, lastHistoryRead + 2100 - Date.now()), controller.signal)
      controller.signal.throwIfAborted()
      const result = await get(`/api/generations?page=${page}&pageSize=50`)
      lastHistoryRead = Date.now()
      if (!Array.isArray(result?.records) || !Number.isInteger(result.total) || result.total < 0) throw new Error('云端生图记录分页格式无效')
      return result
    }
    if (selected.generations) { state.phase = '读取云端生图记录'; firstHistory = await historyPage(1) }
    async function* historyRecords() {
      if (!firstHistory) return
      const seen = new Set(); let page = 1, result = firstHistory
      while (true) {
        let fresh = 0
        for (const item of result.records) {
          const key = String(item?.id ?? '')
          if (!/^\d+$/.test(key)) throw new Error('云端生图记录标识无效')
          if (seen.has(key)) continue
          seen.add(key); fresh++; yield item
        }
        if (seen.size >= result.total) return
        if (!fresh || page >= 1_000_000) throw new Error('云端生图记录分页异常，请重新导入')
        state.phase = '读取下一页生图记录'
        result = await historyPage(++page)
        state.total = prompts.length + templates.length + result.total
      }
    }
    state.total = prompts.length + templates.length + (firstHistory?.total || 0)
    state.status = 'importing'
    const images = new Map()
    const asArray = value => {
      if (value == null) return []
      if (typeof value === 'string') { try { value = JSON.parse(value) } catch { throw new Error('生图记录中的图片列表格式无效') } }
      if (!Array.isArray(value)) throw new Error('生图记录中的图片列表格式无效')
      return value
    }
    async function historyImages(record) {
      const archived = { input_image_urls: [], result_image_urls: [], supplementaryImages: [], missingInputs: 0, missingResults: 0 }
      async function image(value, scope) {
        if (typeof value !== 'string' || !value.trim()) throw new Error('生图记录中的图片地址无效')
        value = value.trim()
        const key = value.startsWith('data:') ? 'data:' + crypto.createHash('sha256').update(value).digest('hex')
          : cloudImageUrl(value, {}, storageHost, active.owner).href
        if (images.has(key)) return images.get(key).publicUrl
        let saved
        try {
          if (value.startsWith('data:')) {
            if (value.length > Math.ceil(IMAGE_LIMIT * 4 / 3) + 128) throw new Error('云端图片超过 20MB')
            const match = /^data:image\/(?:png|jpeg|webp|gif);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value)
            if (!match) throw new Error('生图记录中的内嵌图片格式无效')
            saved = storage.saveImage({ owner: active.owner, scope, bytes: Buffer.from(match[1], 'base64') })
          } else saved = await download({ public_url: value }, storageHost, scope, active.owner)
        } catch (error) {
          if (![404, 410].includes(error.httpStatus)) throw error
          if (scope === 'results') archived.missingResults++; else archived.missingInputs++
          return null
        }
        images.set(key, saved)
        return saved.publicUrl
      }
      for (const value of asArray(record.input_image_urls)) {
        const url = await image(value, 'inputs'); if (url) archived.input_image_urls.push(url)
      }
      for (const value of asArray(record.result_image_urls)) {
        const url = await image(value, 'results'); if (url) archived.result_image_urls.push(url)
      }
      for (const entry of asArray(record.supplementaryImages ?? record.supplementary_images)) {
        const url = await image(entry?.url, 'inputs')
        if (url) archived.supplementaryImages.push({ name: String(entry.name || ''), url })
      }
      return archived
    }
    for (const [kind, items] of [['prompts', prompts], ['templates', templates], ['generations', historyRecords()]]) {
      for await (const listed of items) {
        controller.signal.throwIfAborted()
        state.phase = kind === 'generations' ? '下载并导入生图记录' : kind === 'prompts' ? '导入提示词' : '下载并导入模板'
        state.current = String(listed?.name || listed?.original_filename || listed?.taskNo || listed?.task_no || listed?.id || '未命名条目').slice(0, 160)
        try {
          if (storage.hasCloudItem(active.owner, kind, listed?.id)) state[kind].skipped++
          else {
            let image, item = listed
            if (kind === 'generations') {
              if (!['completed', 'failed'].includes(item.status)) { state.activeRecords++; state.generations.skipped++; continue }
              const detail = await get(`/api/tasks/${item.id}`)
              if (String(detail?.id) !== String(item.id) || (detail.user_id != null && String(detail.user_id) !== active.owner)) throw new Error('云端生图记录与当前账号不匹配')
              item = { ...item, ...detail }
              if (!['completed', 'failed'].includes(item.status)) { state.activeRecords++; state.generations.skipped++; continue }
              image = await historyImages(item)
            }
            if (kind === 'templates') {
              const url = cloudImageUrl(item.public_url, item, storageHost).href
              image = images.get(url)
              if (!image) { image = await download(item, storageHost); images.set(url, image) }
            }
            controller.signal.throwIfAborted()
            if (storage.importCloudItem(active.owner, kind, item, image)) {
              state[kind].added++
              if (kind === 'generations') state.missingImages += image.missingInputs + image.missingResults
                + Math.max(0, Number(item.expired_input_count) || 0) + Math.max(0, Number(item.expired_result_count) || 0)
            }
            else state[kind].skipped++
          }
        } catch (error) {
          if (controller.signal.aborted) throw error
          state[kind].failed++
          if (state.errors.length < 100) state.errors.push({ kind, name: state.current, message: error.message.slice(0, 240) })
        } finally {
          state.processed++
          // Let IPC progress/cancel requests and normal desktop tasks run between records.
          await new Promise(resolve => setImmediate(resolve))
        }
      }
    }
    state.status = state.prompts.failed + state.templates.failed + state.generations.failed + state.missingImages ? 'partial' : 'completed'
    state.phase = '导入结束'; state.current = ''
  }
  function start({ owner, token, prompts = true, templates = true, generations = false }) {
    owner = checkOwner(owner)
    if (isRunning()) throw new Error('已有云端资料正在导入，请等待完成')
    if (typeof token !== 'string' || !token || token.length > 64_000) throw new Error('请先登录桌面版')
    if (typeof prompts !== 'boolean' || typeof templates !== 'boolean' || typeof generations !== 'boolean' || (!prompts && !templates && !generations)) throw new Error('请至少选择一种导入内容')
    const active = { owner, controller: new AbortController(), state: { ...empty(), id: crypto.randomUUID(), status: 'reading', phase: '校验云端账号' } }
    job = active
    active.promise = run(active, token, { prompts, templates, generations }).catch(error => {
      active.state.status = active.controller.signal.aborted ? 'cancelled' : 'failed'
      active.state.phase = active.state.status === 'cancelled' ? '已停止导入' : '导入失败'
      active.state.error = active.controller.signal.aborted ? '' : error.message.slice(0, 240)
      active.state.current = ''
    }).finally(() => {
      // The import continues when its settings page is hidden or unmounted.
      // Notify the renderer only after committed records and final counts are available.
      try { onSettled({ owner, state: snapshot(owner) }) }
      catch (error) { console.error('[easyai-cloud-import] refresh notification', error.message) }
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
