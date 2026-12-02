export function generateUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

export function parseSizeOpt(str, defaultPrice) {
  const numDefault = parseFloat(defaultPrice) || 0
  if (typeof str !== 'string') return { name: 'Regular', price: numDefault }
  if (str.includes(':')) {
    const [n, p] = str.split(':')
    return { name: n.trim(), price: parseFloat(p) || numDefault }
  }
  return { name: str.trim(), price: numDefault }
}

export function getElapsedTimeString(createdAt, nowMs = Date.now()) {
  if (!createdAt) return 'Running for 0 min'
  const diffMs = Math.max(0, nowMs - new Date(createdAt).getTime())
  const mins = Math.floor(diffMs / 60000)
  const hrs = Math.floor(mins / 60)
  const rem = mins % 60
  if (hrs > 0) return `Running for ${hrs}h ${rem}m`
  return `Running for ${mins}m`
}

export function formatMoney(val, currency = 'Rs.') {
  const n = parseFloat(val || 0)
  if (Number.isNaN(n)) return `${currency}0`
  return Number.isInteger(n) ? `${currency}${n}` : `${currency}${n.toFixed(2)}`
}

export function parseQrPayload(rawValue) {
  const raw = String(rawValue || '').trim()
  if (!raw) return null
  try {
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      const u = new URL(raw)
      const pair = u.searchParams.get('pair') || ''
      const mdns = u.searchParams.get('mdns') || ''
      const baseUrl = `${u.protocol}//${u.host}`
      return { baseUrl, pairingToken: pair, mdnsUrl: mdns }
    }
  } catch (_) {}
  return { baseUrl: '', pairingToken: raw, mdnsUrl: '' }
}

export function getRoleFlags(user) {
  const role = String(user?.role || '').toLowerCase()
  const isDeveloper = role === 'developer'
  const isAdmin = role === 'admin' || isDeveloper
  const isOperator = role === 'operator'
  const isStockManager = role === 'stock manager'
  return { role, isDeveloper, isAdmin, isOperator, isStockManager }
}
