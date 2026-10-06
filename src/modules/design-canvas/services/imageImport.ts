import { ossApi } from '@/services/ossApi'
import { translateError } from '@/utils/errors'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import type { CanvasElement } from '../types'
import { fitSize, uid } from '../utils/geometry'
import { readImageSize } from '../utils/imageSource'

const MAX_FILE_BYTES = 20 * 1024 * 1024

/**
 * 本地图片放上画布：先用 blob 预览立即显示，后台上传（直接传 / OSS 由 ossApi 分流），
 * 完成后替换为正式 URL。多张图片从 at 起横向排开。
 */
export async function importImageFiles(files: File[], at: { x: number; y: number }, onError: (msg: string) => void) {
  const store = useDesignCanvasStore()
  const images = files.filter((f) => f.type.startsWith('image/'))
  if (images.length === 0) return
  const placed: Array<{ file: File; el: CanvasElement; preview: string }> = []
  let cursorX = at.x
  for (const file of images) {
    if (file.size > MAX_FILE_BYTES) { onError(`${file.name} 超过 20MB，已跳过`); continue }
    let natural: { width: number; height: number }
    try { natural = await readImageSize(file) } catch { onError(`${file.name} 无法识别为图片`); continue }
    const size = fitSize(natural.width, natural.height)
    const preview = URL.createObjectURL(file)
    const el: CanvasElement = {
      id: uid('img'), type: 'image', name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || '图片',
      x: cursorX, y: at.y - size.height / 2, width: size.width, height: size.height, rotation: 0,
      src: preview, naturalWidth: natural.width, naturalHeight: natural.height, meta: { op: 'upload' },
    }
    cursorX += size.width + 24
    placed.push({ file, el, preview })
  }
  if (placed.length === 0) return
  store.addElements(placed.map((p) => p.el))

  await Promise.all(placed.map(async ({ file, el, preview }) => {
    try {
      const uploaded = await ossApi.upload(file, 'inputs')
      if (store.byId.get(el.id)) store.updateElement(el.id, { src: uploaded.publicUrl })
    } catch (err) {
      onError(`${file.name} 上传失败：${translateError(err) || '网络错误'}`)
      const ids = new Set([el.id])
      store.elements = store.elements.filter((e) => !ids.has(e.id))
      store.selectedIds = store.selectedIds.filter((id) => id !== el.id)
    } finally {
      setTimeout(() => URL.revokeObjectURL(preview), 30_000)
    }
  }))
}
