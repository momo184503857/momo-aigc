'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createStorageLocation } = require('./storage-location.cjs')
const { createDesktopStorage } = require('./desktop-storage.cjs')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64')
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-location-test-'))
  const bootstrapDirectory = path.join(base, 'AppData', 'EasyAI')
  const installDirectory = path.join(base, 'Programs', 'EasyAI')
  const options = { bootstrapDirectory, installDirectory }
  t.after(() => {
    assert.ok(path.resolve(base).startsWith(path.resolve(os.tmpdir()) + path.sep))
    fs.rmSync(base, { recursive: true, force: true })
  })
  return { base, options, create: extra => createStorageLocation({ ...options, ...extra }) }
}

test('default is the previous image-storage path; imports keys/canvas/cache before the profile opens', t => {
  const { options, create } = fixture(t)
  const oldProfile = path.join(options.bootstrapDirectory, 'Local Storage', 'leveldb')
  fs.mkdirSync(oldProfile, { recursive: true }); fs.writeFileSync(path.join(oldProfile, 'fixture.ldb'), 'private-fixture')
  const oldCanvas = path.join(options.bootstrapDirectory, 'IndexedDB'); fs.mkdirSync(oldCanvas)
  fs.writeFileSync(path.join(oldCanvas, 'canvas.fixture'), 'canvas')
  const root = path.join(options.bootstrapDirectory, 'image-storage')
  const storage = createDesktopStorage({ root, apiOrigin: 'http://app.example' })
  const image = storage.saveImage({ owner: '1', bytes: PNG })
  const location = create(), settings = location.initialize()
  assert.equal(settings.directory, root)
  assert.equal(fs.readFileSync(path.join(root, 'profile', 'Local Storage', 'leveldb', 'fixture.ldb'), 'utf8'), 'private-fixture')
  assert.equal(fs.readFileSync(path.join(root, 'profile', 'IndexedDB', 'canvas.fixture'), 'utf8'), 'canvas')
  assert.deepEqual(fs.readFileSync(storage.localFile(image.publicUrl)), PNG)
  assert.equal(fs.existsSync(oldProfile), false)
  assert.equal(create().initialize().directory, root)
  assert.equal(fs.existsSync(path.join(root, 'profile', 'image-storage')), false)
})

test('migration preserves images, URLs, task data and all profile files across repeated relocations', t => {
  const { base, create } = fixture(t)
  let location = create(), settings = location.initialize()
  const original = settings.directory
  let storage = createDesktopStorage({ root: original, apiOrigin: 'http://app.example' })
  const image = storage.saveImage({ owner: '1', bytes: PNG })
  const data = path.join(original, 'profile', 'preferences.fixture'); fs.writeFileSync(data, 'same-keys')
  const api = (target, method, path, data = {}) => target.api({ owner: '1', method, path, data }).data
  const task = api(storage, 'POST', '/generations', { desktopRoute: { adapter: 'toapis', upstreamModelId: 'gpt-image-2' }, refImageUrls: [image.publicUrl] }).tasks[0]
  api(storage, 'POST', `/generations/${task.id}/client-complete`, { resultUrls: [image.publicUrl] })
  api(storage, 'POST', '/templates', { public_url: image.publicUrl, name: 'reused image' })
  const savedPrompt = api(storage, 'POST', '/prompts', { name: '本地提示词', content: '跟随目录迁移' })
  fs.writeFileSync(path.join(original, 'downloads', 'export.fixture'), 'export')
  for (const folder of ['存储一', 'Storage Two']) {
    const destination = path.join(base, folder), source = location.snapshot().directory
    location.plan(destination)
    assert.equal(location.snapshot().directory, source, 'old location remains active until restart')
    location = create(); settings = location.initialize()
    assert.equal(settings.warning, '')
    assert.equal(settings.directory, destination)
    storage = createDesktopStorage({ root: destination, apiOrigin: 'http://app.example' })
    assert.deepEqual(fs.readFileSync(storage.localFile(image.publicUrl)), PNG)
    assert.equal(storage.saveImage({ owner: '1', bytes: PNG, scope: 'templates' }).publicUrl, image.publicUrl)
    assert.deepEqual(api(storage, 'GET', `/generations/${task.id}/status`).resultUrls, [image.publicUrl])
    assert.equal(api(storage, 'GET', '/templates').records[0].public_url, image.publicUrl)
    assert.equal(api(storage, 'GET', '/prompts')[0].id, savedPrompt.id)
    assert.equal(fs.readFileSync(path.join(destination, 'profile', 'preferences.fixture'), 'utf8'), 'same-keys')
    assert.equal(fs.readFileSync(path.join(destination, 'downloads', 'export.fixture'), 'utf8'), 'export')
    assert.equal(fs.existsSync(path.join(source, 'images')), false)
    assert.equal(settings.pendingDirectory, '')
  }
})

test('copy failure or corrupted copy never switches pointer or deletes originals; next restart retries', t => {
  const { base, create } = fixture(t)
  const location = create(), original = location.initialize().directory
  fs.writeFileSync(path.join(original, 'downloads', 'data.fixture'), 'important-image')
  const destination = path.join(base, 'target')
  location.plan(destination)
  const failed = create({ copyFile: (from, to) => { fs.writeFileSync(to, 'corrupt'); throw new Error('disk full fixture') } })
  const settings = failed.initialize()
  assert.equal(settings.directory, original)
  assert.match(settings.warning, /迁移未完成/)
  assert.equal(fs.readFileSync(path.join(original, 'downloads', 'data.fixture'), 'utf8'), 'important-image')
  assert.equal(JSON.parse(fs.readFileSync(location.configFile)).directory, original)
  // The original profile can keep changing after the failed attempt.
  fs.writeFileSync(path.join(original, 'profile', 'changed.fixture'), 'after-failure')
  const retried = create().initialize()
  assert.equal(retried.directory, destination)
  assert.equal(retried.warning, '')
  assert.equal(fs.readFileSync(path.join(destination, 'downloads', 'data.fixture'), 'utf8'), 'important-image')
  assert.equal(fs.readFileSync(path.join(destination, 'profile', 'changed.fixture'), 'utf8'), 'after-failure')
})

test('rejects overlap, occupied folders, install paths and junctions without touching other files', t => {
  const { base, options, create } = fixture(t)
  const location = create(), root = location.initialize().directory
  const occupied = path.join(base, 'occupied'); fs.mkdirSync(occupied); fs.writeFileSync(path.join(occupied, 'keep'), 'unrelated')
  assert.throws(() => location.plan(occupied), /空文件夹/)
  assert.throws(() => location.plan(path.join(root, 'nested')), /互相包含/)
  assert.throws(() => location.plan(path.dirname(root)), /独立/)
  assert.throws(() => location.plan(path.join(options.installDirectory, 'data')), /安装目录/)
  assert.throws(() => location.plan(path.parse(base).root), /独立/)
  const link = path.join(base, 'junction'); fs.symlinkSync(occupied, link, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => location.plan(link), /链接|联接/)
  fs.unlinkSync(link)
  assert.equal(fs.readFileSync(path.join(occupied, 'keep'), 'utf8'), 'unrelated')
  assert.equal(location.snapshot().pendingDirectory, '')
})

test('hash mismatch leaves the old directory active even when copying reports success', t => {
  const { base, create } = fixture(t)
  const location = create(), original = location.initialize().directory
  fs.writeFileSync(path.join(original, 'downloads', 'data.fixture'), 'important-data')
  location.plan(path.join(base, 'bad-copy'))
  const result = create({ copyFile: (_from, to) => fs.writeFileSync(to, 'corrupted-copy') }).initialize()
  assert.equal(result.directory, original)
  assert.match(result.warning, /校验失败/)
  assert.equal(fs.readFileSync(path.join(original, 'downloads', 'data.fixture'), 'utf8'), 'important-data')
})

test('failed pointer commit keeps both runtime and persisted location on the original directory', t => {
  const { base, create } = fixture(t)
  const location = create(), original = location.initialize().directory
  fs.writeFileSync(path.join(original, 'downloads', 'data.fixture'), 'important-data')
  const target = path.join(base, 'pointer-failure'); location.plan(target)
  const rename = fs.renameSync
  fs.renameSync = (from, to) => {
    if (to === location.configFile && JSON.parse(fs.readFileSync(from)).directory === target) throw new Error('pointer write fixture')
    return rename(from, to)
  }
  try {
    const result = create().initialize()
    assert.equal(result.directory, original)
    assert.match(result.warning, /迁移未完成/)
    assert.equal(JSON.parse(fs.readFileSync(location.configFile)).directory, original)
    assert.equal(fs.readFileSync(path.join(original, 'downloads', 'data.fixture'), 'utf8'), 'important-data')
  } finally { fs.renameSync = rename }
  assert.equal(create().initialize().directory, target)
})

test('missing external storage is an error instead of silently creating a fresh empty library', t => {
  const { base, create } = fixture(t)
  const location = create(); location.initialize()
  const destination = path.join(base, 'external'); location.plan(destination)
  create().initialize()
  fs.renameSync(destination, path.join(base, 'disconnected'))
  assert.throws(() => create().initialize(), /存储目录不可用/)
  assert.equal(fs.existsSync(destination), false)
})

test('local data remains after normal uninstall; installer explicitly disables AppData deletion', () => {
  const config = require('./package.json').build
  assert.equal(config.nsis.deleteAppDataOnUninstall, false)
  assert.ok(config.files.includes('storage-location.cjs'))
})
