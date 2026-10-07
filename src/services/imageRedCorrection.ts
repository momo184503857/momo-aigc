/** Shared Lab correction worker, also used by the standalone image tool. */
export interface CorrectedImage { blob: Blob; width: number; height: number }

async function readImage(url: string, signal: AbortSignal): Promise<Blob> {
  try {
    const response = await fetch(url, { cache: 'force-cache', signal })
    if (!response.ok) throw new Error('图片读取失败')
    return await response.blob()
  } catch (error) {
    if (signal.aborted) throw error
    const token = localStorage.getItem('auth_token')
    const response = await fetch('/api/proxy/image', {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ url }),
    })
    if (!response.ok) throw new Error('结果图片读取失败，请重试')
    return response.blob()
  }
}

export async function correctResultImage(url: string, a: number, b: number, signal: AbortSignal): Promise<CorrectedImage> {
  const source = await readImage(url, signal)
  signal.throwIfAborted()
  const bitmap = await createImageBitmap(source)
  const { width, height } = bitmap
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) { bitmap.close(); throw new Error('图片处理不可用') }
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  signal.throwIfAborted()
  const input = context.getImageData(0, 0, width, height)
  const pixels = await new Promise<Uint8ClampedArray>((resolve, reject) => {
    const worker = new Worker(`${import.meta.env.BASE_URL}image-tools/red-correction-worker.js`)
    const cleanup = () => { signal.removeEventListener('abort', abort); worker.terminate() }
    const abort = () => { cleanup(); reject(new DOMException('处理已取消', 'AbortError')) }
    worker.onerror = () => { cleanup(); reject(new Error('去红处理失败，请重试')) }
    worker.onmessage = event => {
      if (event.data.type === 'ready') worker.postMessage({ type: 'process', width, height, manualA: a, manualB: b })
      else if (event.data.type === 'result') { cleanup(); resolve(new Uint8ClampedArray(event.data.buffer)) }
      else if (event.data.type === 'error') { cleanup(); reject(new Error(event.data.message)) }
    }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) { abort(); return }
    worker.postMessage({ type: 'init', buffer: input.data.buffer }, [input.data.buffer])
  })
  signal.throwIfAborted()
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
  const mime = ['image/png', 'image/webp', 'image/jpeg'].includes(source.type) ? source.type : 'image/png'
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
    result => result ? resolve(result) : reject(new Error('处理结果导出失败，请重试')), mime, 0.98,
  ))
  signal.throwIfAborted()
  return { blob, width, height }
}
