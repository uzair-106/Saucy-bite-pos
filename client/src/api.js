import axios from 'axios'
import { STORAGE_TOKEN_KEY } from './branding'

const isElectronFile = typeof window !== 'undefined' && (Boolean(window.electronAPI?.isElectron) || window.location.protocol === 'file:')
const hostname = typeof window !== 'undefined' ? window.location.hostname : ''
const isPrivateLanHost =
  /^192\.168\.\d+\.\d+$/i.test(hostname) ||
  /^10\.\d+\.\d+\.\d+$/i.test(hostname) ||
  /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/i.test(hostname) ||
  /\.local$/i.test(hostname)
const isLanWebHost = typeof window !== 'undefined' && !isElectronFile && isPrivateLanHost

const getInitialBaseUrl = () => {
  if (typeof window === 'undefined') return import.meta.env.VITE_API_URL || ''
  if (window.electronAPI?.backendUrl) return window.electronAPI.backendUrl
  const savedLan = localStorage.getItem('saucy_lan_base_url')
  if (savedLan && isLanWebHost) return savedLan
  if (isLanWebHost) return window.location.origin
  return import.meta.env.VITE_API_URL || ''
}

const api = axios.create({
  baseURL: getInitialBaseUrl(),
})

// Add request interceptor
api.interceptors.request.use(config => {
  const token = localStorage.getItem(STORAGE_TOKEN_KEY)
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  const deviceId = localStorage.getItem('saucy_mobile_device_id')
  const deviceToken = localStorage.getItem('saucy_mobile_device_token')
  if (deviceId && deviceToken) {
    config.headers['X-Device-Id'] = deviceId
    config.headers['X-Device-Token'] = deviceToken
  }
  return config
}, error => {
  return Promise.reject(error)
})

// Add response interceptor for token expiration
api.interceptors.response.use(response => response, error => {
  if (error.response && error.response.status === 423) {
    if (isElectronFile) {
      if (!window.location.hash.startsWith('#/locked')) window.location.hash = '#/locked'
    } else if (window.location.pathname !== '/locked') {
      window.location.href = '/locked'
    }
  } else if (error.response && (error.response.status === 401 || error.response.status === 403)) {
    // Only redirect if not already on the login page
    if (isElectronFile) {
      if (!window.location.hash.startsWith('#/login')) {
        localStorage.removeItem(STORAGE_TOKEN_KEY)
        localStorage.removeItem('user')
        window.location.hash = '#/login?session_expired=true'
      }
    } else if (window.location.pathname !== '/login' && !window.location.pathname.startsWith('/mobile')) {
      localStorage.removeItem(STORAGE_TOKEN_KEY)
      localStorage.removeItem('user')
      window.location.href = '/login?session_expired=true'
    }
  }
  return Promise.reject(error)
})

export function resolveProductImage(url) {
  if (!url) return ''
  const base = (typeof window !== 'undefined' && (window.electronAPI?.backendUrl || (isLanWebHost ? window.location.origin : import.meta.env.VITE_API_URL || ''))) || 'http://127.0.0.1:5000'
  if ((isElectronFile || isLanWebHost) && (url.startsWith('/api/local-images/') || url.startsWith('/uploads/'))) {
    return `${base}${url}`
  }
  if ((isElectronFile || isLanWebHost) && /^https?:\/\//i.test(url)) {
    return `${base}/api/product-image?url=${encodeURIComponent(url)}`
  }
  return url
}

export default api
