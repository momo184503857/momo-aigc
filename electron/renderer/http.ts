import { AxiosError } from 'axios'
import baseHttp from '../../src/services/http'
import { desktopBridge, desktopOwner } from './bridge'

// Tasks, templates and the prompt library stay on this computer as well as image bytes.
baseHttp.interceptors.request.use(config => {
  const pathname = String(config.url || '').split('?')[0]!
  const local = /^\/(tasks|generations)(?:\/|$)/.test(pathname)
    || /^\/(templates|prompts)(?:\/|$)/.test(pathname)
  if (!local) return config
  config.adapter = async config => {
    let data = typeof config.data === 'string' ? JSON.parse(config.data) : (config.data || {})
    if (pathname === '/generations' && config.method === 'post') {
      const catalog = (await baseHttp.get('/models/catalog', { params: { kind: 'image' } })).data.data
      const model = catalog.models.find((item: any) => item.id === data.logicalModelId)
      const route = model?.routes?.find((route: any) => route.channelRef === data.channelRef)
      if (!route) throw new Error('模型渠道已改变，请重新选择模型')
      data = { ...data, desktopRoute: route }
    }
    try {
      const result = await desktopBridge().api({ owner: desktopOwner(), method: String(config.method || 'get').toUpperCase(),
        path: pathname, data, params: config.params || {} })
      return { data: result, status: 200, statusText: 'OK', headers: {}, config }
    } catch (error) {
      const message = error instanceof Error ? error.message : '本地操作失败'
      throw new AxiosError(message, 'DESKTOP_STORAGE_ERROR', config, undefined,
        { data: { success: false, error: message }, status: 400, statusText: 'Bad Request', headers: {}, config })
    }
  }
  return config
})
export default baseHttp
