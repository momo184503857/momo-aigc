'use strict'

// Desktop build shares the UI while replacing image IO with desktop-only modules.
// Account/model APIs still use the existing site; image files can stay on this computer.
// 打包后的 Windows 安装包会对照站点上的版本清单，有更新时提醒一次。不自动下载安装。

const { app, BrowserWindow, dialog, session, shell, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { createShellServer, resolveApiOrigin, SHELL_HOST, SHELL_PORT } = require('./shell-server.cjs')
const { apiOrigin: packagedApiOrigin, desktopManifestUrl: packagedManifestUrl } = require('./package.json')
const { runWindowsDesktopUpdateReminder } = require('./desktop-update.cjs')
const { DESKTOP_WINDOWS_MANIFEST_URL } = require('./desktop-release.cjs')
const { createDesktopStorage, isOssHost } = require('./desktop-storage.cjs')
const { createStorageLocation } = require('./storage-location.cjs')
const { createCloudLibraryMigration } = require('./cloud-library.cjs')

const isDev = process.argv.includes('--dev')

app.setName('EasyAI')
if (isDev) app.setPath('userData', path.join(app.getPath('appData'), 'EasyAI-Dev'))
// Only unpackaged test runs may select an isolated bootstrap profile.
if (!app.isPackaged && process.env.EASYAI_USER_DATA_DIR) app.setPath('userData', path.resolve(process.env.EASYAI_USER_DATA_DIR))
const bootstrapDirectory = app.getPath('userData')
let storageLocation = null
let migrationDialogOpen = false
let cloudMigration = null
const activeDownloads = new Set()
const downloadPaths = new Set()
function assertMigrationIdle() {
  desktopStorage.assertIdle()
  if (activeDownloads.size) throw new Error('请等待文件下载完成后再迁移存储目录')
  if (cloudMigration?.isRunning()) throw new Error('请等待云端资料导入完成后再迁移存储目录')
}

function browserUserAgent() {
  return app.userAgentFallback
    .replace(/\s*Electron\/\S+/g, '')
    .replace(/\s+\S+\/\d[\w.+-]*\s+(?=Chrome\/)/, ' ')
}

let mainWindow = null
let shellServer = null
let desktopStorage = null
let rendererOrigin = ''

function trustedSender(event) {
  return mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents
    && event.senderFrame === mainWindow.webContents.mainFrame
    && new URL(event.senderFrame.url).origin === rendererOrigin
}

ipcMain.on('easyai:storage-settings', event => {
  event.returnValue = trustedSender(event) ? storageLocation.snapshot() : null
})
ipcMain.handle('easyai:storage', async (event, operation, input) => {
  if (!trustedSender(event)) throw new Error('桌面接口仅供应用主窗口使用')
  if (operation === 'getSettings') return storageLocation.snapshot()
  if (operation === 'startCloudMigration') return cloudMigration.start(input)
  if (operation === 'cloudMigrationStatus') return cloudMigration.snapshot(input?.owner)
  if (operation === 'cancelCloudMigration') return cloudMigration.cancel(input?.owner)
  if (operation === 'migrateFolder') {
    if (migrationDialogOpen) throw new Error('请选择当前打开的文件夹窗口')
    migrationDialogOpen = true
    try {
      assertMigrationIdle()
      const selected = await dialog.showOpenDialog(mainWindow, { title: '选择新的存储文件夹',
        defaultPath: storageLocation.snapshot().directory, properties: ['openDirectory', 'createDirectory'] })
      if (selected.canceled || !selected.filePaths[0]) return storageLocation.snapshot()
      if (path.resolve(selected.filePaths[0]) === storageLocation.snapshot().directory) return storageLocation.snapshot()
      // Re-check after the native dialog: a task might have started while it was open.
      assertMigrationIdle()
      const planned = storageLocation.plan(selected.filePaths[0])
      desktopStorage.pause()
      // Migration starts before Chromium opens its files on the next launch.
      setImmediate(() => { app.relaunch(); app.quit() })
      return planned
    } finally { migrationDialogOpen = false }
  }
  if (operation === 'restartMigration') {
    assertMigrationIdle()
    desktopStorage.pause()
    setImmediate(() => { app.relaunch(); app.quit() })
    return
  }
  if (operation === 'saveImage') return desktopStorage.saveImage(input)
  if (operation === 'api') return desktopStorage.api(input)
  if (operation === 'request') return desktopStorage.request(input)
  if (operation === 'openFolder') {
    const error = await shell.openPath(desktopStorage.directory)
    if (error) throw new Error(error)
    return
  }
  throw new Error('未知的桌面操作')
})

function distDirectory() {
  if (app.isPackaged) return path.join(app.getAppPath(), 'dist')
  if (process.env.EASYAI_RENDERER_DIST) return path.resolve(process.env.EASYAI_RENDERER_DIST)
  return path.join(__dirname, 'dist')
}

function devUrl() {
  const raw = process.env.ELECTRON_RENDERER_URL || 'http://127.0.0.1:5274'
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('ELECTRON_RENDERER_URL 只能是 http 或 https')
  }
  return url.toString()
}

function shellPort() {
  if (!process.env.EASYAI_SHELL_PORT) return isDev ? SHELL_PORT + 1 : SHELL_PORT
  const port = Number(process.env.EASYAI_SHELL_PORT)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('EASYAI_SHELL_PORT 必须是 1 到 65535 的整数。更换端口会换一套本机 localStorage。')
  }
  return port
}

function fail(message) {
  dialog.showErrorBox('简单ai', message)
  app.exit(1)
}

function attachShellGuards(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    let next
    let current
    try {
      next = new URL(url)
      current = new URL(win.webContents.getURL())
    } catch {
      event.preventDefault()
      return
    }
    if (next.origin !== current.origin) event.preventDefault()
  })
  win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return
    if (!win.isDestroyed() && !win.isVisible()) win.show()
    const message = isDev
      ? '打不开开发页面。请先在仓库根目录运行 npm run dev。需要接口时再运行 npm run dev:server。'
      : '页面加载失败。'
    dialog.showMessageBox(win, {
      type: 'error',
      title: '简单ai',
      message,
      detail: `${description || code}\n${url || ''}`,
    }).catch(() => {})
  })
}

async function createWindow(startUrl) {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f7f7f5',
    title: isDev ? '简单ai（开发版）' : '简单ai',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
    },
  })
  mainWindow = win
  if (isDev) win.on('page-title-updated', event => {
    event.preventDefault()
    win.setTitle('简单ai（开发版）')
  })
  attachShellGuards(win)
  win.webContents.once('did-finish-load', () => {
    remindAboutWindowsUpdate(win)
  })
  win.once('ready-to-show', () => win.show())
  await win.loadURL(startUrl)
  return win
}

function remindAboutWindowsUpdate(parent) {
  const manifestUrl = process.env.EASYAI_DESKTOP_MANIFEST_URL || packagedManifestUrl || DESKTOP_WINDOWS_MANIFEST_URL
  void runWindowsDesktopUpdateReminder({
    platform: process.platform,
    packaged: app.isPackaged,
    updateEnv: process.env.EASYAI_DESKTOP_UPDATE,
    installedVersion: app.getVersion(),
    manifestUrl,
    dismissedFile: path.join(app.getPath('userData'), 'windows-update-dismissed.json'),
    fetchImpl: (url, init) => fetch(url, init),
    showDialog: async ({ version, notes }) => {
      const result = await dialog.showMessageBox(parent, {
        type: 'info',
        buttons: ['下载', '稍后'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
        title: '简单ai',
        message: `有新版本 ${version}`,
        detail: notes || '下载安装包后安装即可。',
      })
      return result.response === 0 ? 'download' : 'later'
    },
    openExternal: (url) => shell.openExternal(url),
  }).catch((error) => {
    console.error('[easyai-shell] update check', error && error.message)
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

// Cookies, localStorage, IndexedDB, caches, logs and downloads
// must follow the same storage root. This has to happen before app.ready.
try {
  storageLocation = createStorageLocation({ bootstrapDirectory,
    installDirectory: app.isPackaged ? path.dirname(app.getPath('exe')) : undefined })
  const settings = storageLocation.initialize()
  const locations = { userData: 'profile', sessionData: 'profile', temp: 'temp',
    logs: 'logs', crashDumps: 'crash-dumps', downloads: 'downloads' }
  for (const [name, folder] of Object.entries(locations)) app.setPath(name, path.join(settings.directory, folder))
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = app.getPath('temp')
  if (settings.warning) app.whenReady().then(() => dialog.showMessageBox({ type: 'warning', title: '存储管理', message: settings.warning }))
} catch (error) {
  fail(`无法初始化本地存储。${error.message}`)
}

app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('center.easyai.shell')
  session.defaultSession.setUserAgent(browserUserAgent())
  try {
    const apiOrigin = resolveApiOrigin({ runtimeOrigin: process.env.EASYAI_API_ORIGIN || (isDev ? 'http://127.0.0.1:3000' : undefined), packagedOrigin: packagedApiOrigin })
    desktopStorage = createDesktopStorage({ root: storageLocation.snapshot().directory, apiOrigin })
    cloudMigration = createCloudLibraryMigration({ storage: desktopStorage, apiOrigin })
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      const blocked = isOssHost(new URL(details.url).hostname)
      callback({ cancel: blocked })
    })
    session.defaultSession.on('will-download', (_event, item) => {
      activeDownloads.add(item)
      const folder = app.getPath('downloads')
      const filename = path.basename(item.getFilename()).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'download'
      const ext = path.extname(filename), stem = path.basename(filename, ext)
      let file = path.join(folder, filename), index = 1
      while (fs.existsSync(file) || downloadPaths.has(file)) file = path.join(folder, `${stem} (${index++})${ext}`)
      downloadPaths.add(file)
      item.once('done', () => { activeDownloads.delete(item); downloadPaths.delete(file) })
      item.setSavePath(file)
    })
    let startUrl
    if (isDev) {
      // Keep native image routes and guards while serving the renderer live from Vite.
      shellServer = await createShellServer({ distDir: path.join(__dirname, '..'), apiOrigin,
        host: SHELL_HOST, port: shellPort(), desktopStorage, devRendererOrigin: new URL(devUrl()).origin })
      startUrl = shellServer.url
      console.log(`[easyai-shell] development ${startUrl} → ${devUrl()} (API ${apiOrigin})`)
    } else {
      const distDir = distDirectory()
      if (!fs.existsSync(path.join(distDir, 'index.html'))) {
        fail('未找到前端构建产物。请先在仓库根目录执行 npm run build。')
        return
      }
      const port = shellPort()
      shellServer = await createShellServer({ distDir, apiOrigin, host: SHELL_HOST, port, desktopStorage })
      startUrl = shellServer.url
      console.log(`[easyai-shell] ${startUrl}  →  ${apiOrigin}`)
    }
    rendererOrigin = new URL(startUrl).origin
    mainWindow = await createWindow(startUrl)
  } catch (error) {
    const port = process.env.EASYAI_SHELL_PORT || String(isDev ? SHELL_PORT + 1 : SHELL_PORT)
    const message = error && error.code === 'EADDRINUSE'
      ? `本机端口 ${port} 已被占用。关掉占用该端口的程序后再打开。若改 EASYAI_SHELL_PORT，浏览器本地存储（含 API Key）会换成新地址下的另一份。`
      : (error && error.message) || String(error)
    fail(message)
  }
}).catch((error) => {
  fail((error && error.message) || String(error))
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('before-quit', () => cloudMigration?.stop())

app.on('will-quit', () => {
  if (shellServer) void shellServer.close()
})
