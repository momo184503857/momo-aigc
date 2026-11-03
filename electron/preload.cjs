'use strict'

// 预加载脚本故意为空。
// 渲染进程就是现有网页：contextIsolation 打开、nodeIntegration 关闭，
// 这里不桥接任何 Node 或桌面 API，也不另建 Key / 设置存储。
