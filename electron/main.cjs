'use strict'

// Windows 壳：打开现有 EasyAI 页面。不实现本地订阅或第二套设置。
// 开发（--dev）加载 Vite；否则用固定 loopback 提供 dist，并把 /api、/docs、/releases 转到现有站点。
// 打包后的 Windows 安装包会对照站点上的版本清单，有更新时提醒一次。不自动下载安装。

const { app, BrowserWindow, dialog, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { createShellServer, resolveApiOrigin, SHELL_HOST, SHELL_PORT } = require('./shell-server.cjs')
const { apiOrigin: packagedApiOrigin, desktopManifestUrl: packagedManifestUrl } = require('./package.json')
const { runWindowsDesktopUpdateReminder } = require('./desktop-update.cjs')
const { DESKTOP_WINDOWS_MANIFEST_URL } = require('./desktop-release.cjs')

const isDev = process.argv.includes('--dev')

app.setName('EasyAI')

function browserUserAgent() {
  return app.userAgentFallback
    .replace(/\s*Electron\/\S+/g, '')
    .replace(/\s+\S+\/\d[\w.+-]*\s+(?=Chrome\/)/, ' ')
}

let mainWindow = null
let shellServer = null

function distDirectory() {
  if (app.isPackaged) return path.join(app.getAppPath(), 'dist')
  const parent = path.join(__dirname, '..', 'dist')
  if (fs.existsSync(path.join(parent, 'index.html'))) return parent
  return path.join(__dirname, 'dist')
}

function devUrl() {
  const raw = process.env.ELECTRON_RENDERER_URL || 'http://127.0.0.1:5273'
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('ELECTRON_RENDERER_URL 只能是 http 或 https')
  }
  return url.toString()
}

function shellPort() {
  if (!process.env.EASYAI_SHELL_PORT) return SHELL_PORT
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
    title: '简单ai',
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

app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('center.easyai.shell')
  session.defaultSession.setUserAgent(browserUserAgent())
  try {
    let startUrl
    if (isDev) {
      startUrl = devUrl()
    } else {
      const distDir = distDirectory()
      if (!fs.existsSync(path.join(distDir, 'index.html'))) {
        fail('未找到前端构建产物。请先在仓库根目录执行 npm run build。')
        return
      }
      const port = shellPort()
      const apiOrigin = resolveApiOrigin({ runtimeOrigin: process.env.EASYAI_API_ORIGIN, packagedOrigin: packagedApiOrigin })
      shellServer = await createShellServer({ distDir, apiOrigin, host: SHELL_HOST, port })
      startUrl = shellServer.url
      console.log(`[easyai-shell] ${startUrl}  →  ${apiOrigin}`)
    }
    mainWindow = await createWindow(startUrl)
  } catch (error) {
    const port = process.env.EASYAI_SHELL_PORT || String(SHELL_PORT)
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

app.on('will-quit', () => {
  if (shellServer) void shellServer.close()
})
