/** 画布图片缓存：同一地址只加载一次；失败不缓存，便于重试。 */

const cache = new Map<string, Promise<HTMLImageElement>>()
const MAX_ENTRIES = 300

export function loadCanvasImage(src: string): Promise<HTMLImageElement> {
  const hit = cache.get(src)
  if (hit) return hit
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image()
    if (!/^(blob:|data:)/.test(src)) img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!)
  cache.set(src, promise)
  promise.catch(() => { if (cache.get(src) === promise) cache.delete(src) })
  return promise
}
