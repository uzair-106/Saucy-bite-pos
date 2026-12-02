import AsyncStorage from '@react-native-async-storage/async-storage'

export const STORAGE_KEYS = {
  TOKEN: 'saucybite_token',
  USER: 'saucybite_user',
  BASE_URL: 'saucy_lan_base_url',
  MDNS_URL: 'saucy_lan_mdns_url',
  DEVICE_ID: 'saucy_mobile_device_id',
  DEVICE_TOKEN: 'saucy_mobile_device_token',
  TABLE_SEL_SETTING: 'table_selection_settings',
  TABLES: 'restaurant_tables',
  SHOW_IMAGES: 'show_menu_images',
  PENDING_ORDERS: 'saucy_rn_pending_orders',
}

let inMemoryBaseUrl = ''
let onUnauthorizedCb = null
let onLockedCb = null

export function setApiBaseUrl(url) {
  inMemoryBaseUrl = String(url || '').replace(/\/+$/, '')
}

export function getApiBaseUrl() {
  return inMemoryBaseUrl
}

export function registerApiHandlers({ onUnauthorized, onLocked }) {
  onUnauthorizedCb = onUnauthorized
  onLockedCb = onLocked
}

export function resolveImageUrl(url) {
  if (!url) return ''
  const str = String(url).trim()
  if (!str) return ''
  if (str.startsWith('http://') || str.startsWith('https://')) {
    if (inMemoryBaseUrl && /^http:\/\/(192\.168\.|10\.|172\.|localhost|127\.)/i.test(inMemoryBaseUrl)) {
      return `${inMemoryBaseUrl}/api/product-image?url=${encodeURIComponent(str)}`
    }
    return str
  }
  if (str.startsWith('/') && inMemoryBaseUrl) {
    return `${inMemoryBaseUrl}${str}`
  }
  return str
}

export async function apiRequest(path, { method = 'GET', body, params, timeoutMs = 15000, skipAuthCheck = false } = {}) {
  const base = inMemoryBaseUrl || (await AsyncStorage.getItem(STORAGE_KEYS.BASE_URL)) || ''
  if (!base) {
    throw new Error('Server URL is not configured. Pair via QR or set Server URL.')
  }
  inMemoryBaseUrl = base.replace(/\/+$/, '')

  let fullUrl = `${inMemoryBaseUrl}${path.startsWith('/') ? path : `/${path}`}`
  if (params && typeof params === 'object') {
    const qs = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&')
    if (qs) fullUrl += (fullUrl.includes('?') ? '&' : '?') + qs
  }

  const [token, deviceId, deviceToken] = await Promise.all([
    AsyncStorage.getItem(STORAGE_KEYS.TOKEN),
    AsyncStorage.getItem(STORAGE_KEYS.DEVICE_ID),
    AsyncStorage.getItem(STORAGE_KEYS.DEVICE_TOKEN),
  ])

  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (deviceId && deviceToken) {
    headers['X-Device-Id'] = deviceId
    headers['X-Device-Token'] = deviceToken
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(fullUrl, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })

    const text = await res.text()
    let data = null
    try {
      data = text ? JSON.parse(text) : {}
    } catch (_) {
      data = { raw: text }
    }

    if (res.status === 423) {
      if (onLockedCb) onLockedCb()
      const err = new Error(data?.error || 'System is locked.')
      err.status = 423
      err.data = data
      throw err
    }

    if ((res.status === 401 || res.status === 403) && !skipAuthCheck) {
      if (data?.error && /revoked/i.test(data.error)) {
        await AsyncStorage.multiRemove([STORAGE_KEYS.DEVICE_ID, STORAGE_KEYS.DEVICE_TOKEN])
      }
      if (res.status === 401 && onUnauthorizedCb) {
        onUnauthorizedCb(data?.error || 'Session expired')
      }
    }

    if (!res.ok) {
      const err = new Error(data?.error || `Request failed (${res.status})`)
      err.status = res.status
      err.data = data
      throw err
    }

    return data
  } finally {
    clearTimeout(timer)
  }
}

export async function tryRecoverLanHost() {
  const candidates = [
    inMemoryBaseUrl,
    await AsyncStorage.getItem(STORAGE_KEYS.BASE_URL),
    await AsyncStorage.getItem(STORAGE_KEYS.MDNS_URL),
  ].filter(Boolean)

  for (const base of candidates) {
    const clean = base.replace(/\/+$/, '')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    try {
      const res = await fetch(`${clean}/api/mobile-access/status`, { signal: controller.signal })
      clearTimeout(timer)
      if (res.ok) {
        await AsyncStorage.setItem(STORAGE_KEYS.BASE_URL, clean)
        setApiBaseUrl(clean)
        return clean
      }
    } catch (_) {
      clearTimeout(timer)
    }
  }
  return null
}

export async function getPendingOfflineOrders() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.PENDING_ORDERS)
    return raw ? JSON.parse(raw) : []
  } catch (_) {
    return []
  }
}

export async function savePendingOfflineOrder(orderPayload) {
  const existing = await getPendingOfflineOrders()
  const updated = [orderPayload, ...existing]
  await AsyncStorage.setItem(STORAGE_KEYS.PENDING_ORDERS, JSON.stringify(updated))
  return updated.length
}

export async function setPendingOfflineOrders(list) {
  await AsyncStorage.setItem(STORAGE_KEYS.PENDING_ORDERS, JSON.stringify(list || []))
}
