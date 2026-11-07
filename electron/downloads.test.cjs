'use strict'
const { test } = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { EventEmitter } = require('node:events')
const { createDownloads, safeFilename, attachDownloadDialogs, attachImageContextMenu } = require('./downloads.cjs')
const { createDesktopStorage } = require('./desktop-storage.cjs')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-downloads-'))
  const configDirectory = path.join(root, 'bootstrap'), managedDirectory = path.join(root, 'storage'), defaultDirectory = path.join(root, 'Downloads')
  fs.mkdirSync(configDirectory); const errors = [], completed = []
  const storage = createDesktopStorage({ root: managedDirectory, apiOrigin: 'https://app.example', onTaskCompleted: item => completed.push(item) })
  const options = { configDirectory, managedDirectory, defaultDirectory, onError: error => errors.push(error),
    resolveImage: (owner, url) => storage.ownedImage(owner, url) ? storage.localFile(url) : null }
  const downloads = createDownloads(options)
  t.after(() => { assert.ok(root.startsWith(path.resolve(os.tmpdir()) + path.sep)); fs.rmSync(root, { recursive: true, force: true }) })
  const url = storage.saveImage({ owner: '1', bytes: PNG }).publicUrl
  return { root, configDirectory, managedDirectory, defaultDirectory, downloads, storage, url, options, errors, completed }
}
test('download directory defaults to OS Downloads and its independent setting survives managed storage migration', async t => {
  const f = fixture(t)
  assert.equal(f.downloads.snapshot().directory, f.defaultDirectory)
  const selected = path.join(f.root, 'my pictures')
  const original = fs.readFileSync(f.storage.localFile(f.url))
  f.downloads.setDirectory(selected)
  assert.equal(createDownloads({ ...f.options, managedDirectory: path.join(f.root, 'migrated') }).snapshot().directory, selected)
  assert.deepEqual(fs.readFileSync(f.storage.localFile(f.url)), original)
  assert.equal(fs.readdirSync(selected).length, 0)
  assert.throws(() => f.downloads.setDirectory(f.managedDirectory), /目录以外/)
  assert.throws(() => f.downloads.setDirectory(path.join(f.managedDirectory, 'exports')), /目录以外/)
  assert.equal(f.downloads.snapshot().directory, selected)
})
test('completed task images are byte-for-byte copies, repeat completion is idempotent and collisions never overwrite files', async t => {
  const f = fixture(t), task = { id: 1, task_no: 'gen-task', result_image_urls: [f.url] }
  await f.downloads.enqueue({ owner: '1', task })
  const output = path.join(f.defaultDirectory, 'gen-task-1.png')
  assert.deepEqual(fs.readFileSync(output), PNG)
  await createDownloads(f.options).enqueue({ owner: '1', task })
  assert.equal(fs.readdirSync(f.defaultDirectory).length, 1)
  fs.writeFileSync(output, 'user changed this exported copy')
  assert.deepEqual(fs.readFileSync(f.storage.localFile(f.url)), PNG)
  await f.downloads.enqueue({ owner: '1', task })
  assert.equal(fs.readFileSync(output, 'utf8'), 'user changed this exported copy')
  assert.deepEqual(fs.readFileSync(path.join(f.defaultDirectory, 'gen-task-1 (1).png')), PNG)
  assert.throws(() => f.downloads.enqueue({ owner: '2', task }), /本地存储/)
})
test('failed automatic copies survive restart and can be retried without regenerating images', async t => {
  const f = fixture(t)
  fs.writeFileSync(f.defaultDirectory, 'a file is blocking this folder')
  await f.downloads.enqueue({ owner: '1', task: { id: 7, task_no: 'gen-pending', result_image_urls: [f.url] } })
  assert.equal(f.downloads.snapshot().pending, 1); assert.match(f.errors[0], /复制到下载文件夹失败/)
  const restarted = createDownloads(f.options)
  restarted.setDirectory(path.join(f.root, 'working'))
  await restarted.retry()
  assert.equal(restarted.snapshot().pending, 0)
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'working', 'gen-pending-1.png')), PNG)
})
test('all result completion routes notify only after local persistence, inputs and imported history do not auto-export', t => {
  const f = fixture(t)
  assert.equal(f.completed.length, 0)
  const call = (method, pathname, data) => f.storage.api({ owner: '1', method, path: pathname, data }).data
  const make = () => call('POST', '/generations', { desktopRoute: { adapter: 'toapis', keyRef: 'fake', logicalCode: 'image' }, prompt: 'fixture' }).tasks[0].id
  const id = make()
  call('POST', `/generations/${id}/client-progress`, { progress: 10 })
  assert.equal(f.completed.length, 0)
  call('POST', `/generations/${id}/client-complete`, { resultUrls: [f.url] })
  assert.equal(f.completed.length, 1)
  assert.equal(call('GET', `/tasks/${id}`).status, 'completed')
  const second = make()
  call('PATCH', `/tasks/${second}`, { status: 'completed', result_image_urls: [f.url] })
  assert.equal(f.completed.length, 2)
  call('PATCH', `/tasks/${second}/remark`, { remark: 'test' })
  f.storage.importCloudItem('1', 'generations', { id: 123, status: 'completed', prompt: 'old' }, { input_image_urls: [], result_image_urls: [f.url] })
  assert.equal(f.completed.length, 2)
})
test('manual downloads always request the save dialog at the configured folder, including blobs and ZIP files', async t => {
  const f = fixture(t), session = new EventEmitter(), errors = []
  const directory = path.join(f.root, 'chosen'); f.downloads.setDirectory(directory)
  attachDownloadDialogs(session, f.downloads, message => errors.push(message))
  for (const [filename, mime, expected] of [['task-one', 'image/png', 'task-one.png'], ['batch.zip', 'application/zip', 'batch.zip']]) {
    const item = new EventEmitter(); let options
    Object.assign(item, { getFilename: () => filename, getMimeType: () => mime, setSaveDialogOptions: value => { options = value },
      setSavePath: () => assert.fail('must not silently save'), cancel: () => assert.fail('must not cancel') })
    session.emit('will-download', {}, item)
    assert.equal(options.defaultPath, path.join(directory, expected))
    assert.ok(options.properties.includes('showOverwriteConfirmation'))
    item.emit('done', {}, 'cancelled'); assert.equal(errors.length, 0)
    item.emit('done', {}, 'completed')
  }
  assert.equal(fs.readdirSync(directory).length, 0)
})
test('right-click image menu downloads the original source through the same native download handler', () => {
  const webContents = new EventEmitter(), downloaded = []
  webContents.downloadURL = url => downloaded.push(url)
  const win = { webContents }; let menu, popup
  attachImageContextMenu(win, { buildFromTemplate: value => { menu = value; return { popup: options => { popup = options } } } })
  const url = 'http://127.0.0.1:47273/api/files/materials/desktop/account/original.png'
  webContents.emit('context-menu', {}, { mediaType: 'image', srcURL: url })
  assert.equal(menu[0].label, '下载图片…'); assert.equal(popup.window, win)
  menu[0].click(); assert.deepEqual(downloaded, [url])
  menu = null; webContents.emit('context-menu', {}, { mediaType: 'image', srcURL: 'file:///private.txt' }); assert.equal(menu, null)
})
test('batch downloads write every image into the configured folder without save dialogs', async t => {
  const f = fixture(t), directory = path.join(f.root, 'batch')
  f.downloads.setDirectory(directory)
  const second = Buffer.concat([PNG, Buffer.from([0])])
  const result = await f.downloads.saveFiles([
    { filename: 'task-1', mime: 'image/png', bytes: PNG },
    { filename: 'task-2.png', bytes: second },
    { filename: '../task-2.png', bytes: second },
  ])
  assert.equal(result.saved, 3)
  assert.equal(result.folder, directory)
  assert.deepEqual(fs.readFileSync(path.join(directory, 'task-1.png')), PNG)
  assert.deepEqual(fs.readFileSync(path.join(directory, 'task-2.png')), second)
  // The traversal attempt resolves to the same name; identical bytes count as already saved.
  assert.deepEqual(fs.readdirSync(directory).sort(), ['task-1.png', 'task-2.png'])
  // Repeating the batch is idempotent instead of littering numbered copies.
  assert.equal((await f.downloads.saveFiles([{ filename: 'task-1', mime: 'image/png', bytes: PNG }])).saved, 1)
  assert.equal(fs.readdirSync(directory).length, 2)
})
test('batch downloads reject invalid payloads and keep saving after a single failure', async t => {
  const f = fixture(t)
  await assert.rejects(() => f.downloads.saveFiles([]), /没有可下载的图片/)
  await assert.rejects(() => f.downloads.saveFiles([{ filename: 'bad.png', bytes: 'not bytes' }]), /图片内容无效/)
  const result = await f.downloads.saveFiles([
    { filename: 'bad.png', bytes: new Uint8Array() },
    { filename: 'good.png', mime: 'image/png', bytes: PNG },
  ])
  assert.equal(result.saved, 1)
  assert.deepEqual(fs.readFileSync(path.join(f.defaultDirectory, 'good.png')), PNG)
})
test('filenames cannot escape the selected folder or use Windows device names', () => {
  assert.equal(safeFilename('../../CON.png'), '_CON.png')
  assert.equal(safeFilename('abc?def', 'image/jpeg'), 'abc_def.jpg')
  assert.equal(safeFilename('archive', 'application/zip'), 'archive.zip')
  assert.equal(safeFilename('photo. '), 'photo')
})
