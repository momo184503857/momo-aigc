'use strict'

// User exports are independent of the managed image store and its migrations.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { hashFile } = require('./storage-location.cjs')

const MAX_BATCH_FILES = 200
const MAX_BATCH_BYTES = 50 * 1024 * 1024

function safeFilename(value, mime = '') {
  let filename = String(value || '').split(/[\\/]/).pop().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 160) || '图片'
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(filename)) filename = '_' + filename
  if (!path.extname(filename)) {
    const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'application/zip': '.zip' }[mime]
    if (ext) filename += ext
  }
  return filename
}

function createDownloads({ configDirectory, defaultDirectory, managedDirectory, resolveImage, onError = () => {} }) {
  const configFile = path.join(configDirectory, 'download-settings.json')
  let config
  try { config = JSON.parse(fs.readFileSync(configFile, 'utf8')) } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('下载文件夹配置无法读取，请检查 download-settings.json')
    config = {}
  }
  config.directory = typeof config.directory === 'string' && path.isAbsolute(config.directory) ? config.directory : path.resolve(defaultDirectory)
  config.pending = Array.isArray(config.pending) ? config.pending : []
  let running = null, warning = ''
  const snapshot = () => ({ directory: config.directory, defaultDirectory: path.resolve(defaultDirectory), pending: config.pending.length, warning })
  function save() {
    const temporary = `${configFile}.${crypto.randomUUID()}.tmp`
    try { fs.writeFileSync(temporary, JSON.stringify(config), { mode: 0o600 }); fs.renameSync(temporary, configFile) }
    finally { try { fs.unlinkSync(temporary) } catch { /* committed */ } }
  }
  function ensureDirectory() {
    fs.mkdirSync(config.directory, { recursive: true })
    if (!fs.statSync(config.directory).isDirectory()) throw new Error('下载位置不是文件夹')
    return config.directory
  }
  function setDirectory(directory) {
    if (running) throw new Error('请等待图片复制完成后再更改下载文件夹')
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw new Error('下载文件夹路径无效')
    directory = path.resolve(directory)
    const relative = path.relative(path.resolve(managedDirectory), directory)
    if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))) {
      throw new Error('下载文件夹请选择存储管理目录以外的位置')
    }
    fs.mkdirSync(directory, { recursive: true })
    const probe = path.join(directory, `.easyai-write-${crypto.randomUUID()}.tmp`)
    fs.writeFileSync(probe, '', { flag: 'wx' }); fs.unlinkSync(probe)
    const previous = config.directory
    config.directory = directory
    try { save() } catch (error) { config.directory = previous; throw error }
    warning = ''
    return snapshot()
  }
  async function copy(job) {
    const source = resolveImage(job.owner, job.url)
    if (!source || !fs.statSync(source).isFile()) throw new Error('本地结果图片不存在')
    const folder = ensureDirectory(), filename = safeFilename(job.filename)
    const ext = path.extname(filename), stem = path.basename(filename, ext), hash = hashFile(source)
    for (let i = 0; i < 100_000; i++) {
      const destination = path.join(folder, i ? `${stem} (${i})${ext}` : filename)
      if (fs.existsSync(destination)) {
        if (fs.lstatSync(destination).isFile() && hashFile(destination) === hash) return
        continue
      }
      // Copy bytes, never link files: editing a download must not alter the image store.
      try { await fs.promises.copyFile(source, destination, fs.constants.COPYFILE_EXCL) }
      catch (error) { if (error.code === 'EEXIST') continue; throw error }
      return
    }
    throw new Error('下载文件夹中同名文件过多')
  }
  function retry() {
    if (running) return running
    warning = ''
    running = (async () => {
      const failed = new Set()
      while (true) {
        const job = config.pending.find(item => !failed.has(item.key))
        if (!job) break
        try {
          await copy(job)
          config.pending = config.pending.filter(item => item.key !== job.key)
          save()
        } catch (error) {
          failed.add(job.key)
          warning = `图片已保存在存储目录，复制到下载文件夹失败：${error.message}`
        }
      }
      if (warning) onError(warning)
      return snapshot()
    })().finally(() => { running = null })
    return running
  }
  function enqueue({ owner, task }) {
    for (const [index, url] of task.result_image_urls.entries()) {
      const source = resolveImage(owner, url)
      if (!source) throw new Error('结果图不在本地存储中')
      const key = crypto.createHash('sha256').update(`${owner}/${task.id}/${url}`).digest('hex')
      if (!config.pending.some(item => item.key === key)) config.pending.push({ key, owner: String(owner), url,
        filename: `${safeFilename(task.task_no || String(task.id))}-${index + 1}${path.extname(source)}` })
    }
    save()
    return retry()
  }
  async function writeBuffer(folder, filename, buffer) {
    const ext = path.extname(filename), stem = path.basename(filename, ext)
    const hash = crypto.createHash('sha256').update(buffer).digest('hex')
    for (let i = 0; i < 100_000; i++) {
      const destination = path.join(folder, i ? `${stem} (${i})${ext}` : filename)
      if (fs.existsSync(destination)) {
        // Same bytes already exported: treat as saved so repeated batch downloads stay idempotent.
        if (fs.lstatSync(destination).isFile() && hashFile(destination) === hash) return
        continue
      }
      try { await fs.promises.writeFile(destination, buffer, { flag: 'wx', mode: 0o600 }); return }
      catch (error) { if (error.code === 'EEXIST') continue; throw error }
    }
    throw new Error('下载文件夹中同名文件过多')
  }
  // Batch exports write straight into the configured folder: one prompt for N images would be noise.
  async function saveFiles(files) {
    if (!Array.isArray(files) || !files.length) throw new Error('没有可下载的图片')
    if (files.length > MAX_BATCH_FILES) throw new Error(`一次最多下载 ${MAX_BATCH_FILES} 张图片`)
    const folder = ensureDirectory()
    let saved = 0, failure = null
    for (const file of files) {
      try {
        const bytes = file && file.bytes
        if (!ArrayBuffer.isView(bytes) || !bytes.byteLength) throw new Error('图片内容无效')
        if (bytes.byteLength > MAX_BATCH_BYTES) throw new Error('图片大小须在 50MB 以内')
        await writeBuffer(folder, safeFilename(file.filename, file.mime), Buffer.from(bytes))
        saved += 1
      } catch (error) { failure = failure || error }
    }
    if (!saved) throw failure
    return { saved, folder }
  }
  function saveDialogOptions(filename, mime) {
    return { title: '另存为', defaultPath: path.join(ensureDirectory(), safeFilename(filename, mime)),
      properties: ['createDirectory', 'showOverwriteConfirmation'] }
  }
  return { snapshot, setDirectory, ensureDirectory, enqueue, retry, saveFiles, saveDialogOptions, isBusy: () => !!running }
}

function attachDownloadDialogs(session, downloads, reportError) {
  session.on('will-download', (_event, item) => {
    try { item.setSaveDialogOptions(downloads.saveDialogOptions(item.getFilename(), item.getMimeType())) }
    catch (error) { item.cancel(); reportError(error.message); return }
    item.once('done', (_event, state) => {
      if (state === 'interrupted') reportError('下载中断，请检查目标文件夹后重试')
    })
  })
}

function attachImageContextMenu(win, Menu) {
  win.webContents.on('context-menu', (_event, params) => {
    if (params.mediaType !== 'image' || !params.srcURL) return
    let url
    try { url = new URL(params.srcURL) } catch { return }
    if (!['http:', 'https:', 'blob:', 'data:'].includes(url.protocol)) return
    Menu.buildFromTemplate([{ label: '下载图片…', click: () => win.webContents.downloadURL(params.srcURL) }]).popup({ window: win })
  })
}

module.exports = { createDownloads, safeFilename, attachDownloadDialogs, attachImageContextMenu }
