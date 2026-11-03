'use strict'

// 打包前把仓库根目录的 Vite dist 复制进 electron/dist，供 electron-builder 收进安装包。

const fs = require('node:fs')
const path = require('node:path')

const source = path.resolve(__dirname, '..', 'dist')
const destination = path.join(__dirname, 'dist')

if (source === path.resolve(destination)) {
  console.error('拒绝把 dist 同步到自身')
  process.exit(1)
}
if (!fs.existsSync(path.join(source, 'index.html'))) {
  console.error('缺少 ../dist/index.html。请先在仓库根目录执行 npm run build。')
  process.exit(1)
}

fs.rmSync(destination, { recursive: true, force: true })
fs.cpSync(source, destination, { recursive: true })
console.log(`已复制 ${source} → ${destination}`)
