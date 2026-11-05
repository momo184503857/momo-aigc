'use strict'

// Desktop-only state. Never loaded by the website or the business server.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { hashFile } = require('./storage-location.cjs')

const LOCAL_ID_MIN = 1_000_000_000_000
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const scopes = new Set(['inputs', 'templates', 'materials', 'results'])
const isOssHost = host => /(^|\.)aliyuncs\.com$/i.test(host)

function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return ['png', 'image/png']
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ['jpg', 'image/jpeg']
  if (bytes.subarray(0, 6).toString().match(/^GIF8[79]a$/)) return ['gif', 'image/gif']
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return ['webp', 'image/webp']
  throw new Error('仅支持 PNG、JPEG、WebP 和 GIF 图片')
}

function createDesktopStorage({ root, apiOrigin, fetchImpl = fetch, onTaskCompleted = () => {} }) {
  const directory = path.resolve(root)
  fs.mkdirSync(directory, { recursive: true })
  function read(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
      if (error.code === 'ENOENT') return fallback
      throw new Error('本地存储文件无法读取，请先备份后检查文件')
    }
  }
  function write(file, data) {
    const temporary = `${file}.${crypto.randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, JSON.stringify(data), { mode: 0o600 })
      fs.renameSync(temporary, file)
    } finally { try { fs.unlinkSync(temporary) } catch { /* committed or disk unavailable */ } }
  }
  const databases = new Map()
  const imageIndexes = new Map()
  let paused = false
  function account(owner) {
    if (!/^\d{1,16}$/.test(String(owner))) throw new Error('请先登录桌面版')
    return crypto.createHash('sha256').update(`${apiOrigin}/${owner}`).digest('hex').slice(0, 24)
  }
  function database(owner) {
    const key = account(owner)
    if (!databases.has(key)) {
      const file = path.join(directory, `${key}.json`)
      const value = read(file, { tasks: [], templates: [], tags: [] })
      value.prompts ||= []
      databases.set(key, { file, value })
    }
    return databases.get(key)
  }
  function snapshot() { return { mode: 'local', directory } }
  function assertIdle() {
    // Check accounts not yet opened in this process as well.
    const saved = fs.readdirSync(directory).filter(name => /^[a-f0-9]{24}\.json$/.test(name))
      .map(name => read(path.join(directory, name), { tasks: [] }))
    if (saved.some(db => db.tasks.some(t => !['completed', 'failed'].includes(t.status)))) {
      throw new Error('请等待当前任务完成后再迁移存储目录')
    }
  }
  function pause() { assertIdle(); paused = true }
  function localFile(url) {
    const pathname = String(url).split('?')[0]
    const match = /^\/api\/files\/(inputs|results|templates|materials)\/desktop\/([a-f0-9]{24})\/((?:[a-f0-9-]{36}|[a-f0-9]{64})\.(png|jpg|webp|gif))$/.exec(pathname)
    if (!match) return null
    return path.join(directory, 'images', match[1], 'desktop', match[2], match[3])
  }
  function saveImage({ owner, bytes, scope = 'inputs' }) {
    if (paused) throw new Error('存储目录准备迁移，请重启软件')
    if (!scopes.has(scope)) throw new Error('图片分类无效')
    const buffer = Buffer.from(bytes)
    if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw new Error('图片大小须在 20MB 以内')
    const [ext] = imageType(buffer)
    const key = account(owner)
    // Index old UUID files too, so reusing a pre-upgrade reference creates no new copy.
    if (!imageIndexes.has(key)) {
      const index = new Map()
      for (const category of scopes) {
        const folder = path.join(directory, 'images', category, 'desktop', key)
        if (!fs.existsSync(folder)) continue
        for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
          if (!entry.isFile() || !/^(?:[a-f0-9-]{36}|[a-f0-9]{64})\.(png|jpg|webp|gif)$/.test(entry.name)) continue
          // New immutable objects already carry their hash; only legacy UUID files need reading.
          const hash = /^[a-f0-9]{64}\./.test(entry.name) ? entry.name.split('.')[0] : hashFile(path.join(folder, entry.name))
          if (!index.has(hash)) index.set(hash, `${category}/desktop/${key}/${entry.name}`)
        }
      }
      imageIndexes.set(key, index)
    }
    const hash = crypto.createHash('sha256').update(buffer).digest('hex')
    const index = imageIndexes.get(key)
    const existing = index.get(hash)
    if (existing && fs.existsSync(path.join(directory, 'images', existing))) {
      return { objectKey: existing, publicUrl: `/api/files/${existing}`, ossBucket: 'desktop-local' }
    }
    // One content-addressed object per account, shared by inputs, results and templates.
    const objectKey = `materials/desktop/${key}/${hash}.${ext}`
    const file = path.join(directory, 'images', objectKey)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, buffer, { flag: 'wx', mode: 0o600 })
    index.set(hash, objectKey)
    return { objectKey, publicUrl: `/api/files/${objectKey}`, ossBucket: 'desktop-local' }
  }
  function ownedImage(owner, url) {
    return typeof url === 'string' && url.includes(`/desktop/${account(owner)}/`) && !!localFile(url)
      && fs.existsSync(localFile(url))
  }
  let lastId = Date.now()
  function nextId() {
    let savedMax = 0
    for (const { value } of databases.values()) {
      for (const record of [...value.tasks, ...value.templates, ...value.tags]) savedMax = Math.max(savedMax, Number(record.id) || 0)
    }
    lastId = Math.max(lastId + 1, Date.now(), savedMax + 1)
    return lastId
  }
  function allowedImage(owner, url) { return ownedImage(owner, url) }
  function promptFields(input) {
    if (typeof input.name !== 'string' || !input.name.trim() || typeof input.content !== 'string' || !input.content.trim()) {
      throw new Error('提示词名称和内容不能为空')
    }
    return { name: input.name.trim(), content: input.content.trim(),
      tags: Array.isArray(input.tags) ? [...new Set(input.tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim()))].slice(0, 10) : [],
      segments: input.segments && typeof input.segments === 'object' && !Array.isArray(input.segments)
        ? Object.fromEntries(Object.entries(input.segments).filter(([, value]) => typeof value === 'string')) : {} }
  }
  function cloudId(item) {
    const id = String(item?.id ?? '')
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('云端条目标识无效')
    return id
  }
  function hasCloudItem(owner, kind, id) {
    if (!['prompts', 'templates', 'generations'].includes(kind)) throw new Error('资料类型无效')
    return database(owner).value[kind === 'generations' ? 'tasks' : kind].some(item => item.cloud_source_id === String(id))
  }
  function importCloudItem(owner, kind, item, image) {
    if (paused) throw new Error('存储目录准备迁移，请重启软件')
    const id = cloudId(item)
    if (hasCloudItem(owner, kind, id)) return false
    const db = database(owner), state = structuredClone(db.value)
    const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : new Date().toISOString()
    const common = { cloud_source_id: id, created_at: timestamp(item.created_at), updated_at: timestamp(item.updated_at),
      is_starred: !!item.is_starred, sort_order: Number(item.sort_order) || 0 }
    if (kind === 'prompts') {
      state.prompts.push({ ...common, ...promptFields(item), id: crypto.randomUUID(), user_id: Number(owner) })
    } else if (kind === 'generations') {
      if (!['completed', 'failed'].includes(item.status)) throw new Error('仅可导入已结束的生图记录')
      if (item.user_id != null && String(item.user_id) !== String(owner)) throw new Error('生图记录不属于当前账号')
      const inputs = image?.input_image_urls || [], results = image?.result_image_urls || [], supplementary = image?.supplementaryImages || []
      if ([...inputs, ...results, ...supplementary.map(i => i.url)].some(url => !ownedImage(owner, url))) throw new Error('请先把生图记录的图片保存到本机')
      const text = name => typeof item[name] === 'string' ? item[name] : ''
      const segments = item.prompt_segments && typeof item.prompt_segments === 'object' && !Array.isArray(item.prompt_segments)
        ? Object.fromEntries(Object.entries(item.prompt_segments).filter(([, value]) => typeof value === 'string')) : {}
      state.tasks.push({ id: nextId(), cloud_source_id: id, user_id: Number(owner),
        task_no: text('task_no') || text('taskNo') || `gen-cloud-${id}`, model: text('model'),
        prompt: text('prompt'), prompt_truncated: false, user_prompt: text('user_prompt'), user_prompt_source: text('user_prompt_source'),
        system_prompt: text('system_prompt'), prompt_segments: segments, negative_prompt: text('negative_prompt'), remark: text('remark'),
        resolution: text('resolution'), size: text('size'), aspectRatio: item.aspectRatio || item.aspect_ratio || item.size || '1:1',
        feature_id: text('feature_id') || 'free-gen', logicalCode: item.logicalCode || null, logical_model_id: item.logical_model_id || null,
        n: Math.max(1, Number(item.n) || 1), points_cost: Number(item.points_cost) || 0, points_balance_after: item.points_balance_after ?? null,
        status: item.status, progress: item.status === 'completed' ? 100 : Math.max(0, Math.min(100, Number(item.progress) || 0)),
        result_image_urls: results, input_image_urls: inputs, supplementaryImages: supplementary,
        template_image_ids: (Array.isArray(item.template_image_ids) ? item.template_image_ids : []).flatMap(sourceId => {
          const template = state.templates.find(template => template.cloud_source_id === String(sourceId))
          return template ? [template.id] : []
        }),
        expired_input_count: (Number(item.expired_input_count) || 0) + (image?.missingInputs || 0),
        expired_result_count: (Number(item.expired_result_count) || 0) + (image?.missingResults || 0),
        cleanup_pending_count: Number(item.cleanup_pending_count) || 0,
        error_message: text('error_message'), error_code: item.error_code || null,
        created_at: common.created_at, updated_at: common.updated_at, completed_at: item.completed_at || null, expires_at: null,
        suiteId: item.suiteId ?? item.suite_id ?? null, pointIndex: item.pointIndex ?? item.point_index ?? null,
        client_business_id: item.client_business_id || null, provider_task_id: item.provider_task_id || null,
        channelProviderName: item.channelProviderName || null, channelModelName: item.channelModelName || null,
        client_direct: false, desktop_storage_mode: 'local' })
    } else {
      if (!image || !ownedImage(owner, image.publicUrl)) throw new Error('请先把模板原图保存到本机')
      const tags = []
      for (const name of [...new Set((Array.isArray(item.tags) ? item.tags : []).map(tag => typeof tag?.name === 'string' ? tag.name.trim() : '').filter(Boolean))]) {
        let tag = state.tags.find(tag => tag.name === name)
        if (!tag) { tag = { id: nextId(), name, usage_count: 0, created_at: common.created_at }; state.tags.push(tag) }
        tags.push(tag)
      }
      const file = localFile(image.publicUrl), ext = path.extname(file)
      state.templates.push({ ...common, id: nextId(), name: typeof item.name === 'string' ? item.name : '',
        oss_bucket: 'desktop-local', oss_object_key: image.objectKey, public_url: image.publicUrl,
        original_filename: typeof item.original_filename === 'string' ? item.original_filename : '',
        mime_type: { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }[ext],
        size_bytes: fs.statSync(file).size, width: Number(item.width) || null, height: Number(item.height) || null, tags })
    }
    write(db.file, state)
    db.value = state
    return true
  }
  function status(task) {
    return {
      taskId: task.id, taskNo: task.task_no, status: task.status, progress: task.progress,
      resultUrls: task.result_image_urls, errorMessage: task.error_message, errorCode: task.error_code,
      completedAt: task.completed_at, providerTaskId: task.provider_task_id, clientDirect: !!task.client_direct,
      keyRef: task.client_key_ref, baseUrl: task.client_base_url, adapter: task.client_adapter,
      upstreamModel: task.client_upstream_model, logicalCode: task.logicalCode,
      aspectRatio: task.aspectRatio, resolution: task.resolution,
    }
  }
  function api({ owner, method = 'GET', path: pathname, data = {}, params = {} }) {
    if (paused && method !== 'GET') throw new Error('存储目录准备迁移，请重启软件')
    const db = database(owner)
    const state = db.value
    const save = () => write(db.file, state)
    const ok = data => ({ success: true, data })
    const now = () => new Date().toISOString()
    if (pathname === '/prompts' || pathname.startsWith('/prompts/')) {
      if (pathname === '/prompts') {
        if (method === 'GET') return ok(state.prompts.slice().sort((a, b) => Number(b.is_starred) - Number(a.is_starred)
          || a.sort_order - b.sort_order || b.updated_at.localeCompare(a.updated_at)))
        if (method === 'POST') {
          const maxOrder = state.prompts.reduce((max, item) => Math.max(max, item.sort_order), -1)
          const item = { ...promptFields(data), id: crypto.randomUUID(), user_id: Number(owner),
            sort_order: maxOrder + 1, is_starred: false, created_at: now(), updated_at: now() }
          state.prompts.push(item); save(); return ok(item)
        }
      }
      const match = /^\/prompts\/([a-zA-Z0-9_-]+)(?:\/(favorite))?$/.exec(pathname)
      const item = match && state.prompts.find(item => item.id === match[1])
      if (!item) throw new Error('本地提示词不存在')
      if (method === 'DELETE') { state.prompts = state.prompts.filter(p => p.id !== item.id); save(); return ok(null) }
      if (method !== 'PATCH') throw new Error('不支持的提示词操作')
      if (match[2]) item.is_starred = !!data.is_starred
      else Object.assign(item, promptFields({ ...item, ...data }))
      item.updated_at = now(); save(); return ok(item)
    }
    if (/^\/(generations|tasks)\b/.test(pathname)) {
      if (pathname === '/generations/summary') {
        const count = s => state.tasks.filter(t => s.includes(t.status)).length
        const queued = count(['queued', 'submitted']), generating = count(['in_progress']), importing = count(['importing'])
        return ok({ queued, generating, importing, active: queued + generating + importing })
      }
      if ((pathname === '/generations' || pathname === '/tasks') && method === 'GET') {
        let records = state.tasks.filter(t => (!params.status || t.status === params.status)
          && (!params.model || t.model === params.model) && (!params.feature_id || t.feature_id === params.feature_id)
          && (!params.remark || (t.remark || '').includes(params.remark))
          && (!params.suiteId || t.suiteId === Number(params.suiteId))
          && (!params.start_date || t.created_at >= params.start_date)
          && (!params.end_date || t.created_at.slice(0, 10) <= params.end_date))
        const time = value => Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : String(value).replace(' ', 'T') + 'Z') || 0
        records = records.slice().sort((a, b) => time(b.created_at) - time(a.created_at) || b.id - a.id)
        const page = Math.max(1, Number(params.page) || 1), pageSize = Math.min(200, Math.max(1, Number(params.pageSize) || 20))
        return ok({ records: records.slice((page - 1) * pageSize, page * pageSize), total: records.length, page, pageSize })
      }
      if (pathname === '/generations' && method === 'POST') {
        const route = data.desktopRoute
        if (!route || route.adapter !== 'toapis') throw new Error('请选择已配置的 ToAPIs 模型')
        const refs = [...(data.refImageUrls || []), ...(data.supplementaryImages || []).map(i => i.url)]
        if (refs.some(url => !allowedImage(owner, url))) throw new Error('参考图未保存到当前存储位置')
        const tasks = []
        for (let i = 0; i < Math.min(20, Math.max(1, Number(data.n) || 1)); i++) {
          const id = nextId()
          const task = { id, task_no: `gen-desktop-${crypto.randomUUID().slice(0, 8)}`, model: route.logicalCode || route.upstreamModelId,
            logicalCode: route.logicalCode, prompt: data.prompt, user_prompt: data.userPrompt || '', system_prompt: data.systemPrompt || '',
            status: 'submitted', progress: 0, result_image_urls: [], input_image_urls: data.refImageUrls || [],
            supplementaryImages: data.supplementaryImages || [], feature_id: data.featureId || 'free-gen',
            aspectRatio: data.aspectRatio, resolution: data.resolution, n: 1, points_cost: 0,
            suiteId: data.suiteId, pointIndex: data.pointIndex, client_business_id: data.clientBusinessId,
            prompt_segments: data.promptSegments || {}, negative_prompt: data.negativePrompt || '',
            created_at: now(), completed_at: null, client_direct: true, desktop_storage_mode: 'local',
            client_key_ref: route.keyRef, client_base_url: route.baseUrl, client_adapter: route.adapter,
            client_upstream_model: route.upstreamModelId, provider_task_id: null,
            channelProviderName: route.providerName, channelModelName: route.upstreamModelId }
          state.tasks.push(task); tasks.push({ id, taskNo: task.task_no, status: task.status })
        }
        save()
        return ok({ tasks, inputImageUrls: data.refImageUrls || [], callMode: 'client_direct' })
      }
      const match = /^\/(?:generations|tasks)\/(\d+)(?:\/(status|client-progress|client-fail|client-complete|client-bind|remark|reimport))?$/.exec(pathname)
      const task = match && state.tasks.find(t => t.id === Number(match[1]))
      if (!task) throw new Error('本地任务不存在')
      const action = match[2]
      if (method === 'GET') return ok(action === 'status' ? status(task) : task)
      if (method === 'DELETE') { state.tasks = state.tasks.filter(t => t.id !== task.id); save(); return ok(null) }
      if (action === 'client-progress' || action === 'client-bind') {
        if (task.status !== 'completed') {
          if (data.providerTaskId) task.provider_task_id = String(data.providerTaskId)
          task.progress = Math.max(task.progress, Number(data.progress) || 5); task.status = 'in_progress'
        }
      } else if (action === 'client-fail') {
        if (task.status !== 'completed') { task.status = 'failed'; task.error_message = data.errorMessage; task.error_code = data.errorCode }
      } else if (action === 'client-complete') {
        if (!data.resultUrls?.length || data.resultUrls.some(url => !allowedImage(owner, url))) throw new Error('请先保存结果图')
        task.result_image_urls = data.resultUrls; task.status = 'completed'; task.progress = 100
        task.completed_at = now(); task.error_message = ''; task.error_code = null
      } else if (action === 'remark') task.remark = String(data.remark || '').trim().slice(0, 200)
      else if (action === 'reimport') return ok({ resultUrls: task.result_image_urls })
      else if (method === 'PATCH') {
        if (data.result_image_urls?.some(url => !ownedImage(owner, url))) throw new Error('结果图片不在本机')
        for (const name of ['status', 'progress', 'result_image_urls', 'error_code', 'error_message', 'completed_at']) {
          if (name in data) task[name] = data[name]
        }
      } else throw new Error('不支持的本地任务操作')
      save()
      if (task.status === 'completed' && (action === 'client-complete' || (!action && method === 'PATCH' && 'result_image_urls' in data))) {
        onTaskCompleted({ owner: String(owner), task: structuredClone(task) })
      }
      return ok(status(task))
    }
    if (pathname.startsWith('/templates')) {
      const tagRoute = /^\/templates\/tags(?:\/(\d+))?$/.exec(pathname)
      if (tagRoute) {
        if (method === 'POST') {
          const name = String(data.name || '').trim()
          if (!name) throw new Error('标签名不能为空')
          const existing = state.tags.find(t => t.name === name)
          if (existing) return ok(existing)
          const item = { id: nextId(), name, usage_count: 0, created_at: now() }; state.tags.push(item); save(); return ok(item)
        }
        return ok(state.tags.map(tag => ({ ...tag, usage_count: state.templates.filter(t => t.tags.some(t => t.id === tag.id)).length })))
      }
      if (pathname === '/templates') {
        if (method === 'POST') {
          if (!ownedImage(owner, data.public_url)) throw new Error('模板图片不在本机')
          const item = { ...data, id: nextId(), created_at: now(), tags: state.tags.filter(t => data.tagIds?.includes(t.id)), is_starred: false }
          state.templates.push(item); save(); return ok(item)
        }
        let records = state.templates.filter(t => (!params.tagId || t.tags.some(tag => tag.id === Number(params.tagId))) && (!params.starred || t.is_starred))
        const total = records.length, page = Math.max(1, Number(params.page) || 1), pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20))
        records = records.slice().sort((a, b) => (params.starred ? (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) : 0)
          || b.created_at.localeCompare(a.created_at) || b.id - a.id).slice((page - 1) * pageSize, page * pageSize)
        return ok({ records, total, page, pageSize, totalPages: Math.ceil(total / pageSize) })
      }
      const match = /^\/templates\/(\d+)(?:\/(tags|star))?$/.exec(pathname)
      const item = match && state.templates.find(t => t.id === Number(match[1]))
      if (!item) throw new Error('本地模板不存在')
      if (method === 'DELETE') state.templates = state.templates.filter(t => t.id !== item.id)
      else if (match[2] === 'tags') item.tags = state.tags.filter(t => data.tagIds?.includes(t.id))
      else if (match[2] === 'star') { item.is_starred = !!data.is_starred; item.sort_order = data.sort_order || 0 }
      else item.name = String(data.name || '')
      save(); return ok(item)
    }
    throw new Error('不支持的本地接口')
  }
  async function request(input) {
    const url = new URL(input.url)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('上游地址无效')
    if (isOssHost(url.hostname)) throw new Error('桌面版仅支持本地存储，不会访问 OSS，请使用本地图片')
    const headers = new Headers(input.headers || {})
    for (const name of ['cookie', 'host', 'connection', 'content-length', 'origin', 'referer']) headers.delete(name)
    const response = await fetchImpl(url, { method: input.method || 'GET', headers,
      body: input.body?.byteLength ? Buffer.from(input.body) : undefined,
      redirect: 'manual', signal: AbortSignal.timeout(Math.min(600_000, Math.max(1000, input.timeout || 130_000))) })
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      if ((input.redirects || 0) >= 5) throw new Error('图片重定向次数过多')
      const target = new URL(response.headers.get('location'), url)
      if (target.origin !== url.origin) headers.delete('authorization')
      return request({ ...input, url: target.href, headers: Object.fromEntries(headers), redirects: (input.redirects || 0) + 1,
        ...(response.status === 303 ? { method: 'GET', body: undefined } : {}) })
    }
    const chunks = []; let length = 0
    for await (const part of response.body || []) {
      length += part.length
      if (length > 50 * 1024 * 1024) throw new Error('上游响应超过 50MB')
      chunks.push(part)
    }
    return { status: response.status, headers: Object.fromEntries(response.headers), bytes: new Uint8Array(Buffer.concat(chunks)) }
  }
  return { snapshot, assertIdle, pause, saveImage, localFile, ownedImage, api, request, directory, hasCloudItem, importCloudItem }
}

module.exports = { createDesktopStorage, LOCAL_ID_MIN, isOssHost }
