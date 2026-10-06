import http from '@/services/http'

export interface OpResult {
  url: string
  width: number
  height: number
  removedRatio?: number
  /** alpha-key trim：主体在原图中的相对区域 [x, y, w, h] */
  region?: [number, number, number, number]
}

function post(path: string, body: Record<string, unknown>): Promise<OpResult> {
  return http.post(`/design/ops/${path}`, body, { timeout: 60_000 }).then((r) => r.data.data)
}

/** 画布图片预处理（服务端 sharp，不计费）；坐标均为原图像素 */
export const designOpsApi = {
  crop: (url: string, box: { x: number; y: number; width: number; height: number }) => post('crop', { url, ...box }),
  pad: (url: string, pad: { top: number; right: number; bottom: number; left: number }) => post('pad', { url, ...pad }),
  markStrokes: (url: string, strokes: Array<{ points: number[]; width: number }>) => post('mark-strokes', { url, strokes }),
  markPoints: (url: string, points: Array<{ x: number; y: number; label?: string }>) => post('mark-points', { url, points }),
  alphaKey: (url: string, tolerance?: number, trim = false) => post('alpha-key', { url, tolerance, trim }),
}
