'use strict'

// This module runs BEFORE Electron opens its profile. The small pointer stays in
// the original AppData directory; all application data lives below directory.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const MARKER = '.easyai-storage.json'
const JOURNAL = '.easyai-migration.json'

function inside(parent, child) {
  const relative = path.relative(parent, child)
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`))
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw new Error(`存储配置无法读取：${file}`)
  }
}
function writeJson(file, value) {
  const temporary = `${file}.${crypto.randomUUID()}.tmp`
  try {
    fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 })
    fs.renameSync(temporary, file)
  } finally {
    try { fs.unlinkSync(temporary) } catch { /* renamed successfully or disk unavailable */ }
  }
}
function hashFile(file) {
  const hash = crypto.createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024)
  const fd = fs.openSync(file, 'r')
  try {
    let count
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, count))
    return hash.digest('hex')
  } finally { fs.closeSync(fd) }
}
function noLinks(directory) {
  let current = path.resolve(directory)
  while (true) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error('存储目录不能包含符号链接或目录联接')
    const parent = path.dirname(current)
    if (parent === current) return
    current = parent
  }
}
function fileAt(root, relative) {
  const target = path.resolve(root, relative)
  if (!relative || !inside(root, target) || target === root) throw new Error('迁移文件路径无效')
  noLinks(target)
  return target
}
function inventory(root, excluded = new Set()) {
  const files = []
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name), relative = path.relative(root, file)
      if (excluded.has(relative)) continue
      if (entry.isSymbolicLink()) throw new Error('存储目录包含链接，请先移除链接后重试迁移')
      if (entry.isDirectory()) visit(file)
      else if (entry.isFile()) files.push({ relative, size: fs.statSync(file).size, hash: hashFile(file) })
      else throw new Error('存储目录包含无法迁移的文件')
    }
  }
  visit(root)
  return files
}
function matches(file, item) {
  return fs.existsSync(file) && fs.lstatSync(file).isFile() && fs.statSync(file).size === item.size && hashFile(file) === item.hash
}
function copyVerified(source, destination, files, copyFile) {
  for (const item of files) {
    const from = fileAt(source, item.relative), to = fileAt(destination, item.relative)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    if (!matches(to, item)) {
      // A partial migration can resume, but never overwrite an unrelated file.
      if (fs.existsSync(to)) throw new Error(`目标目录的文件有冲突：${item.relative}`)
      const temporary = `${to}.easyai-copy`
      noLinks(temporary)
      copyFile(from, temporary)
      if (!matches(temporary, item)) throw new Error(`迁移校验失败：${item.relative}`)
      fs.renameSync(temporary, to)
    }
    if (!matches(from, item)) throw new Error('迁移期间原文件发生变化，请关闭其他窗口后重试')
  }
  // Re-check the whole destination before making it active.
  for (const item of files) if (!matches(fileAt(destination, item.relative), item)) throw new Error(`迁移校验失败：${item.relative}`)
}
function removeVerified(source, destination, files) {
  // Delete only the exact files copied and verified, never recursively delete a selected path.
  let remaining = 0
  for (const item of files) {
    const from = fileAt(source, item.relative), to = fileAt(destination, item.relative)
    if (!fs.existsSync(from)) continue
    // The pointer was committed only after full verification. A newly opened
    // Chromium profile may already have updated its DBs before cleanup retries.
    if (!matches(from, item) || !fs.existsSync(to) || !fs.lstatSync(to).isFile()) { remaining++; continue }
    try { fs.unlinkSync(from) } catch { remaining++; continue }
    let parent = path.dirname(from)
    while (parent !== source && inside(source, parent)) {
      try { fs.rmdirSync(parent) } catch { break }
      parent = path.dirname(parent)
    }
  }
  return remaining
}
function removeEmptyDirectories(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.isSymbolicLink()) removeEmptyDirectories(path.join(directory, entry.name))
  }
  try { fs.rmdirSync(directory) } catch { /* retain any remaining or unrelated file */ }
}

function createStorageLocation({ bootstrapDirectory, defaultDirectory, installDirectory, copyFile = fs.copyFileSync }) {
  const bootstrap = path.resolve(bootstrapDirectory)
  const defaultRoot = path.resolve(defaultDirectory || path.join(bootstrap, 'image-storage'))
  fs.mkdirSync(bootstrap, { recursive: true })
  const configFile = path.join(bootstrap, 'storage-location.json')
  let config = readJson(configFile, { directory: defaultRoot, profileImported: false })
  let warning = ''
  const persist = () => writeJson(configFile, config)

  function validate(directory) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw new Error('请选择完整的存储文件夹路径')
    const target = path.resolve(directory)
    noLinks(target)
    if (target === path.parse(target).root || inside(target, bootstrap)) throw new Error('请选择一个独立的存储文件夹')
    if (installDirectory && (inside(path.resolve(installDirectory), target) || inside(target, path.resolve(installDirectory)))) {
      throw new Error('请选择安装目录以外的文件夹，确保卸载软件时保留数据')
    }
    return target
  }
  function marker(directory) { return readJson(path.join(directory, MARKER), null) }
  function ensureRoot() {
    config.directory = validate(config.directory)
    if (!fs.existsSync(config.directory) && config.profileImported) throw new Error('存储目录不可用，请连接原磁盘后重试。数据位置记录在 ' + configFile)
    fs.mkdirSync(config.directory, { recursive: true })
    const existing = marker(config.directory)
    if (config.storageId && existing?.id !== config.storageId) throw new Error('存储目录标识不匹配，请恢复原目录后重试')
    config.storageId = existing?.id || config.storageId || crypto.randomUUID()
    writeJson(path.join(config.directory, MARKER), { version: 1, id: config.storageId })
    persist()
  }
  function importLegacyProfile() {
    if (config.profileImported) return
    const profile = path.join(config.directory, 'profile')
    fs.mkdirSync(profile, { recursive: true })
    const journalFile = path.join(config.directory, '.easyai-profile-import.json')
    let journal = readJson(journalFile, null)
    if (!journal) {
      const excluded = new Set(['storage-location.json', 'lockfile', 'SingletonLock', 'SingletonSocket', 'SingletonCookie'])
      // The default image directory is below the legacy userData. Do not import it into itself.
      if (inside(bootstrap, config.directory)) excluded.add(path.relative(bootstrap, config.directory).split(path.sep)[0])
      const files = inventory(bootstrap, excluded)
      journal = { files }
      writeJson(journalFile, journal)
    }
    copyVerified(bootstrap, profile, journal.files, copyFile)
    config.profileImported = true
    config.legacyCleanup = journal.files
    persist()
    fs.unlinkSync(journalFile)
  }
  function cleanup() {
    if (config.legacyCleanup) {
      try {
        if (!removeVerified(bootstrap, path.join(config.directory, 'profile'), config.legacyCleanup)) {
          delete config.legacyCleanup; persist()
        } else warning = '数据已迁移，少量被占用的旧缓存将在下次启动时清理。'
      } catch { warning = '数据已迁移，原目录中有少量文件未能清理。' }
    }
    if (config.cleanup) {
      const old = config.cleanup
      try {
        const source = validate(old.directory)
        if (inside(source, config.directory) || inside(config.directory, source) || marker(source)?.id !== config.storageId) throw new Error('原目录无法校验')
        if (removeVerified(source, config.directory, old.files)) throw new Error('部分原文件被占用')
        fs.unlinkSync(path.join(source, MARKER))
        removeEmptyDirectories(source)
        delete config.cleanup; persist()
      } catch { warning = '已使用新目录，原目录有少量文件未清理，将在下次启动时重试。' }
    }
  }
  function finishMigration() {
    if (!config.pending) return
    const source = config.directory, target = validate(config.pending.directory)
    if (inside(source, target) || inside(target, source)) throw new Error('新旧存储目录不能互相包含')
    if (marker(source)?.id !== config.storageId) throw new Error('原存储目录无法校验')
    fs.mkdirSync(target, { recursive: true })
    const journalFile = path.join(target, JOURNAL)
    let journal = readJson(journalFile, null)
    if (journal && (journal.id !== config.pending.id || journal.source !== source)) throw new Error('目标目录属于其他迁移任务')
    const latest = inventory(source, new Set([MARKER, JOURNAL]))
    if (!journal) {
      if (fs.readdirSync(target).length) throw new Error('目标文件夹必须为空，已有数据不会覆盖')
      journal = { id: config.pending.id, source, files: latest }
      writeJson(journalFile, journal)
    }
    // When an interrupted migration has resumed the old profile, its files may have changed.
    const latestByPath = new Map(latest.map(file => [file.relative, file]))
    for (const item of journal.files) {
      const to = fileAt(target, item.relative)
      const updated = latestByPath.get(item.relative)
      if ((!updated || updated.hash !== item.hash) && matches(to, item)) fs.unlinkSync(to)
    }
    journal.files = latest
    writeJson(journalFile, journal)
    copyVerified(source, target, journal.files, copyFile)
    writeJson(path.join(target, MARKER), { version: 1, id: config.storageId })
    const committed = { ...config, directory: target, cleanup: { directory: source, files: journal.files } }
    delete committed.pending
    // Keep the in-memory location unchanged too when writing the pointer fails.
    writeJson(configFile, committed)
    config = committed
    try { fs.unlinkSync(journalFile) } catch { /* reserved metadata can be left after a committed migration */ }
  }
  function initialize() {
    ensureRoot()
    importLegacyProfile()
    cleanup()
    try { finishMigration() } catch (error) { warning = `迁移未完成，继续使用原目录。${error.message}` }
    cleanup()
    for (const name of ['profile', 'temp', 'logs', 'crash-dumps', 'downloads']) fs.mkdirSync(path.join(config.directory, name), { recursive: true })
    return snapshot()
  }
  function snapshot() {
    return { mode: 'local', directory: config.directory, defaultDirectory: defaultRoot,
      pendingDirectory: config.pending?.directory || '', warning }
  }
  function plan(directory) {
    const target = validate(directory), source = config.directory
    if (target === source) return snapshot()
    if (inside(source, target) || inside(target, source)) throw new Error('新旧存储目录不能互相包含')
    if (config.cleanup || config.legacyCleanup) throw new Error('请先重启完成上次迁移的清理')
    if (config.pending && target === config.pending.directory) return snapshot()
    if (fs.existsSync(target) && (!fs.statSync(target).isDirectory() || fs.readdirSync(target).length)) throw new Error('请选择空文件夹，已有数据不会覆盖')
    fs.mkdirSync(target, { recursive: true })
    const probe = path.join(target, `.easyai-write-${crypto.randomUUID()}`)
    fs.writeFileSync(probe, ''); fs.unlinkSync(probe)
    config.pending = { directory: target, id: crypto.randomUUID() }
    persist()
    return snapshot()
  }
  return { initialize, snapshot, plan, configFile }
}

module.exports = { createStorageLocation, hashFile }
