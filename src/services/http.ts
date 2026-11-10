import axios from 'axios'
import { useAuthStore } from '@/stores/auth'
import { allowsApiKeyBody } from '@/services/generationCallModeState'

const http = axios.create({
  baseURL: '/api',
  timeout: 15000,
})

const SECRET_FIELDS = new Set(['key', 'apikey', 'api_key', 'authorization', 'secret', 'access_token'])

http.interceptors.request.use((config) => {
  const token = localStorage.getItem('auth_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  const data = config.data
  const allowKey = allowsApiKeyBody(String(config.url || ''), String(config.method || 'get'))
  if (!allowKey && data && typeof data === 'object' && !(data instanceof FormData)) {
    for (const name of Object.keys(data)) {
      if (SECRET_FIELDS.has(name.toLowerCase().replace(/-/g, '_'))) delete data[name]
    }
  }
  return config
})

http.interceptors.response.use(
  (res) => {
    const url = String(res.config.url || '')
    if ((res.config.method === 'post' && (url === '/generations' || url === '/videos')) ||
      (/\/generations\/[^/]+\/status$/.test(url) && ['completed', 'failed'].includes(res.data?.data?.status)) ||
      (url.startsWith('/videos') && ['completed', 'failed'].includes(res.data?.data?.status))) {
      window.dispatchEvent(new Event('momo-points-changed'))
    }
    return res
  },
  (err) => {
    if (err.response?.status === 401) {
      // Token expired or invalid
      localStorage.removeItem('auth_token')
      const auth = useAuthStore()
      auth.clear()
      // 按入口分流：管理后台(admin.html)401 跳管理后台登录页，否则跳用户端登录页
      const inAdmin = window.location.pathname.endsWith('admin.html')
      window.location.href = inAdmin ? '/admin.html#/login' : '/#/login'
    }
    return Promise.reject(err)
  }
)

export default http
