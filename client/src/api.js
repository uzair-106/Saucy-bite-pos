import axios from 'axios'
import { STORAGE_TOKEN_KEY } from './branding'

const api = axios.create({
  baseURL: (typeof window !== 'undefined' && window.electronAPI?.backendUrl) || import.meta.env.VITE_API_URL || '',
})

// Add request interceptor
api.interceptors.request.use(config => {
  const token = localStorage.getItem(STORAGE_TOKEN_KEY)
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
}, error => {
  return Promise.reject(error)
})

const isElectronFile = typeof window !== 'undefined' && (Boolean(window.electronAPI?.isElectron) || window.location.protocol === 'file:')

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
    } else if (window.location.pathname !== '/login') {
      localStorage.removeItem(STORAGE_TOKEN_KEY)
      localStorage.removeItem('user')
      window.location.href = '/login?session_expired=true'
    }
  }
  return Promise.reject(error)
})

export function resolveProductImage(url) {
  if (!url) return ''
  const base = (typeof window !== 'undefined' && window.electronAPI?.backendUrl) || 'http://127.0.0.1:5000'
  if (isElectronFile && (url.startsWith('/api/local-images/') || url.startsWith('/uploads/'))) {
    return `${base}${url}`
  }
  if (isElectronFile && /^https?:\/\//i.test(url)) {
    return `${base}/api/product-image?url=${encodeURIComponent(url)}`
  }
  return url
}

export default api
