import { useState, useEffect, useCallback, useMemo } from 'react'
import axios, { resolveProductImage } from '../api'
import { useAuth } from '../contexts/AuthContext'
import toast from 'react-hot-toast'
import {
  Smartphone, ShoppingCart, Search, Plus, Minus, Trash2, Printer,
  RefreshCw, LogOut, Clock, Wifi, WifiOff, CheckCircle2, UtensilsCrossed, X,
  ArrowLeft, Edit, Banknote, CreditCard, BookOpen
} from 'lucide-react'
import { BRAND_NAME, BRAND_CURRENCY as CURRENCY } from '../branding'

const generateUuid = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

const parseSizeOpt = (str, defaultPrice) => {
  const numDefault = parseFloat(defaultPrice) || 0
  if (typeof str !== 'string') return { name: 'Regular', price: numDefault }
  if (str.includes(':')) {
    const [n, p] = str.split(':')
    return { name: n.trim(), price: parseFloat(p) || numDefault }
  }
  return { name: str.trim(), price: numDefault }
}

export default function MobilePOS() {
  const { user, login, logout } = useAuth()
  const [deviceId, setDeviceId] = useState(() => localStorage.getItem('saucy_mobile_device_id') || '')
  const [deviceToken, setDeviceToken] = useState(() => localStorage.getItem('saucy_mobile_device_token') || '')
  const [pairingBusy, setPairingBusy] = useState(false)
  const [pairingError, setPairingError] = useState('')
  const [manualPairToken, setManualPairToken] = useState('')

  // Login form
  const [loginForm, setLoginForm] = useState({ usernameOrEmail: '', password: '' })
  const [loginBusy, setLoginBusy] = useState(false)

  // POS state
  const [tab, setTab] = useState('menu') // 'menu' | 'cart' | 'orders' | 'printer'
  const [categories, setCategories] = useState([])
  const [items, setItems] = useState([])
  const [activeCategory, setActiveCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [showMenuImages, setShowMenuImages] = useState(true)
  const [tables, setTables] = useState([])
  const [tableSelectionEnabled, setTableSelectionEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('table_selection_settings')
      return saved ? JSON.parse(saved).enabled !== false : true
    } catch {
      return true
    }
  })
  const [showTableSelection, setShowTableSelection] = useState(() => {
    try {
      const saved = localStorage.getItem('table_selection_settings')
      return saved ? JSON.parse(saved).enabled !== false : true
    } catch {
      return true
    }
  })
  const [khataCustomers, setKhataCustomers] = useState([])
  const [cart, setCart] = useState([])
  const [editingOrderId, setEditingOrderId] = useState(null)
  const [orderType, setOrderType] = useState('Dine-in')
  const [tableNumber, setTableNumber] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [orderNote, setOrderNote] = useState('')
  const [selectedKhataId, setSelectedKhataId] = useState('')
  const [placingOrder, setPlacingOrder] = useState(false)
  const [sizeModalItem, setSizeModalItem] = useState(null)

  // Live Orders & Pay & Settle modal
  const [liveOrders, setLiveOrders] = useState([])
  const [connected, setConnected] = useState(true)
  const [nowTick, setNowTick] = useState(Date.now())
  const [settleTarget, setSettleTarget] = useState(null) // { mode: 'cart' } | { mode: 'order', order }
  const [settleMethod, setSettleMethod] = useState('Cash')
  const [settling, setSettling] = useState(false)

  const getElapsedTimeString = (createdAt) => {
    if (!createdAt) return '0m'
    const diffMs = Math.max(0, nowTick - new Date(createdAt).getTime())
    const mins = Math.floor(diffMs / 60000)
    const hours = Math.floor(mins / 60)
    const remMins = mins % 60
    if (hours > 0) return `${hours}h ${remMins}m`
    return `${mins}m`
  }

  // Network Printer per device
  const [printerCfg, setPrinterCfg] = useState({
    kitchenEnabled: false,
    kitchenIp: '',
    kitchenPort: 9100,
    receiptEnabled: false,
    receiptIp: '',
    receiptPort: 9100,
    autoPrintKitchen: true
  })
  const [discoveredPrinters, setDiscoveredPrinters] = useState([])
  const [discovering, setDiscovering] = useState(false)
  const [savingPrinter, setSavingPrinter] = useState(false)

  const completePairing = useCallback(async (token) => {
    if (!token) return
    setPairingBusy(true)
    setPairingError('')
    try {
      const ua = navigator.userAgent || ''
      const deviceType = /Android/i.test(ua) ? 'Android Phone' : /iPhone|iPad/i.test(ua) ? 'iPhone / iPad' : 'Mobile Browser'
      const deviceName = `${deviceType} (${navigator.platform || 'LAN'})`
      const res = await axios.post('/api/mobile-access/pair', {
        pairingToken: token,
        deviceName,
        deviceType
      })
      if (res.data?.success) {
        localStorage.setItem('saucy_mobile_device_id', res.data.deviceId)
        localStorage.setItem('saucy_mobile_device_token', res.data.deviceToken)
        localStorage.setItem('saucy_lan_base_url', window.location.origin)
        if (res.data.serverInfo?.mdnsHost) {
          localStorage.setItem('saucy_lan_mdns_url', `http://${res.data.serverInfo.mdnsHost}:${res.data.serverInfo.port || 5000}`)
        }
        setDeviceId(res.data.deviceId)
        setDeviceToken(res.data.deviceToken)
        window.history.replaceState({}, '', '/mobile')
        toast.success('Device paired with Desktop POS!')
      }
    } catch (err) {
      setPairingError(err?.response?.data?.error || 'Pairing failed. Ask admin for a new QR code.')
    } finally {
      setPairingBusy(false)
    }
  }, [])

  // Handle ?pair=<token> from QR scan & mDNS recovery
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const pairTok = params.get('pair')
    const mdnsUrl = params.get('mdns')
    if (mdnsUrl) localStorage.setItem('saucy_lan_mdns_url', mdnsUrl)
    if (pairTok) {
      completePairing(pairTok)
    }
  }, [completePairing])

  // Auto-recover LAN host via mDNS if primary IP changed
  const tryRecoverLanHost = useCallback(async () => {
    const candidates = [
      window.location.origin,
      localStorage.getItem('saucy_lan_base_url'),
      localStorage.getItem('saucy_lan_mdns_url')
    ].filter(Boolean)

    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/mobile-access/status`, { signal: AbortSignal.timeout(2000) })
        if (res.ok) {
          localStorage.setItem('saucy_lan_base_url', base)
          axios.defaults.baseURL = base
          setConnected(true)
          return true
        }
      } catch (_) {}
    }
    setConnected(false)
    return false
  }, [])

  const loadPosData = useCallback(async () => {
    if (!user || !deviceId) return
    try {
      const [catRes, itemRes, tblRes, tblSelRes, imgRes, ordRes, prnRes, khRes] = await Promise.all([
        axios.get('/api/categories'),
        axios.get('/api/items'),
        axios.get('/api/settings/restaurant_tables').catch(() => null),
        axios.get('/api/settings/table_selection_settings').catch(() => null),
        axios.get('/api/settings/show_menu_images').catch(() => null),
        axios.get('/api/orders', { params: { status: 'Hold', limit: 60 } }).catch(() => ({ data: [] })),
        axios.get('/api/mobile-access/device-printer').catch(() => null),
        axios.get('/api/khata/customers').catch(() => ({ data: [] }))
      ])
      setCategories(Array.isArray(catRes.data) ? catRes.data : [])
      setItems(Array.isArray(itemRes.data) ? itemRes.data.filter(i => i.status === 'Active') : [])
      if (Array.isArray(tblRes?.data?.value)) setTables(tblRes.data.value)
      if (tblSelRes?.data?.value && typeof tblSelRes.data.value.enabled === 'boolean') {
        const enabled = tblSelRes.data.value.enabled
        setTableSelectionEnabled(enabled)
        localStorage.setItem('table_selection_settings', JSON.stringify({ enabled }))
        if (!enabled) {
          setShowTableSelection(false)
          setTableNumber('')
        }
      }
      if (typeof imgRes?.data?.value?.enabled === 'boolean') setShowMenuImages(imgRes.data.value.enabled)
      if (Array.isArray(ordRes?.data)) setLiveOrders(ordRes.data)
      if (prnRes?.data?.printerConfig) setPrinterCfg(prev => ({ ...prev, ...prnRes.data.printerConfig }))
      if (Array.isArray(khRes?.data)) setKhataCustomers(khRes.data)
      setConnected(true)
    } catch (err) {
      if (err?.response?.status === 401 && /revoked/i.test(err?.response?.data?.error || '')) {
        localStorage.removeItem('saucy_mobile_device_id')
        localStorage.removeItem('saucy_mobile_device_token')
        setDeviceId('')
        setDeviceToken('')
        toast.error('Device access revoked by administrator.')
        return
      }
      if (!err?.response) {
        await tryRecoverLanHost()
      }
    }
  }, [user, deviceId, tryRecoverLanHost])

  // Send device heartbeat + subscribe to real-time SSE from Desktop server
  useEffect(() => {
    if (!user || !deviceId || !deviceToken) return
    axios.post('/api/mobile-access/heartbeat').catch((err) => {
      if (err?.response?.status === 401 && /revoked/i.test(err?.response?.data?.error || '')) {
        localStorage.removeItem('saucy_mobile_device_id')
        localStorage.removeItem('saucy_mobile_device_token')
        setDeviceId('')
        setDeviceToken('')
      }
    })
    loadPosData()

    const hb = setInterval(() => {
      axios.post('/api/mobile-access/heartbeat').catch(() => {})
    }, 30000)
    const tick = setInterval(() => setNowTick(Date.now()), 30000)

    const base = localStorage.getItem('saucy_lan_base_url') || window.location.origin
    const es = new EventSource(`${base}/api/sync/events`)
    es.addEventListener('sync-pulled', () => {
      loadPosData()
    })
    es.onerror = () => {
      tryRecoverLanHost()
    }

    return () => {
      clearInterval(hb)
      clearInterval(tick)
      es.close()
    }
  }, [user, deviceId, deviceToken, loadPosData, tryRecoverLanHost])

  const handleLogin = async (e) => {
    e.preventDefault()
    setLoginBusy(true)
    try {
      const res = await axios.post('/api/auth/login', loginForm)
      login(res.data.user, res.data.token)
      setTab('menu')
      if (orderType === 'Dine-in' && tableSelectionEnabled && !tableNumber) {
        setShowTableSelection(true)
      }
      toast.success(`Signed in as ${res.data.user.username} (${res.data.user.role})`)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Login failed')
    } finally {
      setLoginBusy(false)
    }
  }

  const handleUnpair = () => {
    localStorage.removeItem('saucy_mobile_device_id')
    localStorage.removeItem('saucy_mobile_device_token')
    setDeviceId('')
    setDeviceToken('')
    logout()
  }

  const filteredItems = useMemo(() => {
    return items.filter(i => {
      const catOk = activeCategory === 'All' || i.category_name === activeCategory
      const searchOk = !search.trim() || i.name.toLowerCase().includes(search.trim().toLowerCase())
      return catOk && searchOk
    })
  }, [items, activeCategory, search])

  const addToCart = (item, sizeOpt) => {
    const key = `${item.id}_${sizeOpt.name}`
    const fullName = sizeOpt.name !== 'Regular' ? `${item.name} (${sizeOpt.name})` : item.name
    setCart(prev => {
      const existing = prev.find(c => c.key === key)
      if (existing) {
        return prev.map(c => c.key === key ? { ...c, qty: c.qty + 1 } : c)
      }
      return [...prev, { key, id: item.id, name: fullName, price: sizeOpt.price, qty: 1 }]
    })
    toast.success(`Added ${fullName}`, { duration: 1200 })
  }

  const updateCartQty = (key, delta) => {
    setCart(prev => prev.map(c => c.key === key ? { ...c, qty: c.qty + delta } : c).filter(c => c.qty > 0))
  }

  const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0)

  const formatThermalTicket = (orderObj, isKitchen = true) => {
    const lines = [
      `      ${BRAND_NAME.toUpperCase()}`,
      isKitchen ? '      *** KITCHEN TICKET ***' : '      *** ORDER RECEIPT ***',
      `Order: ${orderObj.order_number || orderObj.id}`,
      `Type: ${orderType}${tableNumber ? ` | Table: ${tableNumber}` : ''}`,
      `Staff: ${user?.username || 'Staff'} (${user?.role || ''})`,
      `Time: ${new Date().toLocaleTimeString()}`,
      '--------------------------------',
      ...cart.map(c => `${c.qty}x ${c.name}${isKitchen ? '' : `   ${CURRENCY}${(c.qty * c.price).toFixed(0)}`}`),
      '--------------------------------',
      ...(orderNote ? [`Note: ${orderNote}`] : []),
      ...(isKitchen ? [] : [`TOTAL: ${CURRENCY}${subtotal.toFixed(2)}`])
    ]
    return lines.join('\n')
  }

  const printToConfiguredPrinters = async (orderObj) => {
    if (printerCfg.kitchenEnabled && printerCfg.kitchenIp && printerCfg.autoPrintKitchen) {
      await axios.post('/api/mobile-access/print-ticket', {
        ip: printerCfg.kitchenIp,
        port: printerCfg.kitchenPort || 9100,
        text: formatThermalTicket(orderObj, true)
      }).catch(err => toast.error(`Kitchen print failed: ${err?.response?.data?.error || err.message}`))
    }
    if (printerCfg.receiptEnabled && printerCfg.receiptIp) {
      await axios.post('/api/mobile-access/print-ticket', {
        ip: printerCfg.receiptIp,
        port: printerCfg.receiptPort || 9100,
        text: formatThermalTicket(orderObj, false)
      }).catch(err => toast.error(`Receipt print failed: ${err?.response?.data?.error || err.message}`))
    }
  }

  const handleOrderTypeChange = (type) => {
    setOrderType(type)
    if (type === 'Dine-in') {
      if (tableSelectionEnabled && !tableNumber) {
        setShowTableSelection(true)
      }
    } else {
      setShowTableSelection(false)
      setTableNumber('')
    }
  }

  const handleEditOrder = (order) => {
    setEditingOrderId(order.id)
    const loadedCart = (order.items || []).map((item, idx) => ({
      key: `${item.item_id || item.item_name}_${idx}`,
      id: item.item_id,
      name: item.item_name,
      price: parseFloat(item.unit_price),
      qty: item.qty
    }))
    setCart(loadedCart)
    setOrderType(order.order_type || 'Dine-in')
    setTableNumber(tableSelectionEnabled ? (order.table_number || '') : '')
    setCustomerName(order.customer_name || '')
    setOrderNote(order.order_note || '')
    setSelectedKhataId(order.khata_customer_id ? String(order.khata_customer_id) : '')
    setShowTableSelection(false)
    setTab('menu')
  }

  const handleTableSelect = (tbl) => {
    const activeOrder = liveOrders.find(o => o.order_type === 'Dine-in' && o.table_number === tbl.name)
    if (activeOrder) {
      handleEditOrder(activeOrder)
      toast.success(`Reopened ${tbl.name} (Order #${activeOrder.order_number || activeOrder.slip_number || activeOrder.id})`)
    } else {
      setEditingOrderId(null)
      setCart([])
      setOrderType('Dine-in')
      setTableNumber(tbl.name)
      setCustomerName('')
      setOrderNote('')
      setSelectedKhataId('')
      setShowTableSelection(false)
      setTab('menu')
      toast.success(`Selected ${tbl.name}`)
    }
  }

  const resetCartStateAfterSubmit = (submittedType) => {
    setCart([])
    setEditingOrderId(null)
    setOrderNote('')
    setTableNumber('')
    setCustomerName('')
    setSelectedKhataId('')
    if (submittedType === 'Dine-in' && tableSelectionEnabled) {
      setTab('menu')
      setShowTableSelection(true)
    } else {
      setTab('orders')
      setShowTableSelection(false)
    }
  }

  const handlePlaceOrder = async () => {
    if (cart.length === 0 || placingOrder) return
    if (orderType === 'Dine-in' && tableSelectionEnabled && !tableNumber) {
      toast.error('Please select a table first.')
      setTab('menu')
      setShowTableSelection(true)
      return
    }
    setPlacingOrder(true)
    try {
      const submittedType = orderType
      const payload = {
        items: cart.map(c => ({ id: c.id, name: c.name, qty: c.qty, price: c.price })),
        subtotal: parseFloat(subtotal.toFixed(2)),
        tax: 0,
        discount: 0,
        grand_total: parseFloat(subtotal.toFixed(2)),
        payment_method: 'Hold',
        status: 'Hold',
        order_type: submittedType,
        table_number: (submittedType === 'Dine-in' && tableSelectionEnabled) ? tableNumber : '',
        customer_name: customerName,
        order_taker: user?.username || 'Mobile Staff',
        order_note: orderNote,
        khata_customer_id: selectedKhataId || null,
        client_order_id: generateUuid()
      }
      const res = editingOrderId
        ? await axios.put(`/api/orders/${editingOrderId}`, payload)
        : await axios.post('/api/orders', payload)
      if (res.data?.success) {
        toast.success(editingOrderId ? 'Table order updated!' : 'Order placed successfully!')
        if (res.data.order) {
          setLiveOrders(prev => {
            const enriched = {
              ...res.data.order,
              items: Array.isArray(res.data.order.items) && res.data.order.items.length > 0
                ? res.data.order.items
                : cart.map(c => ({ item_id: c.id, item_name: c.name, qty: c.qty, unit_price: c.price }))
            }
            const idx = prev.findIndex(o => String(o.id) === String(enriched.id))
            if (idx >= 0) {
              const next = [...prev]
              next[idx] = enriched
              return next
            }
            return [enriched, ...prev]
          })
        }
        await printToConfiguredPrinters(res.data.order)
        resetCartStateAfterSubmit(submittedType)
        loadPosData()
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || 'Failed to place order')
    } finally {
      setPlacingOrder(false)
    }
  }

  const handleConfirmPayAndSettle = async () => {
    if (!settleTarget || settling) return
    if (settleMethod === 'Khata') {
      const custId = settleTarget.mode === 'order'
        ? (selectedKhataId || settleTarget.order.khata_customer_id)
        : selectedKhataId
      if (!custId) {
        toast.error('Please select a registered Khata customer first.')
        return
      }
    }
    setSettling(true)
    try {
      if (settleTarget.mode === 'order') {
        const ord = settleTarget.order
        await axios.patch(`/api/orders/${ord.id}/pay`, {
          payment_method: settleMethod,
          khata_customer_id: settleMethod === 'Khata' ? (selectedKhataId || ord.khata_customer_id) : null
        })
        toast.success('Order settled & table released!')
        setLiveOrders(prev => prev.filter(o => String(o.id) !== String(ord.id)))
        if (String(editingOrderId) === String(ord.id)) {
          resetCartStateAfterSubmit(ord.order_type || orderType)
        }
        setSettleTarget(null)
        loadPosData()
      } else {
        const submittedType = orderType
        const payload = {
          items: cart.map(c => ({ id: c.id, name: c.name, qty: c.qty, price: c.price })),
          subtotal: parseFloat(subtotal.toFixed(2)),
          tax: 0,
          discount: 0,
          grand_total: parseFloat(subtotal.toFixed(2)),
          payment_method: settleMethod,
          status: 'Completed',
          order_type: submittedType,
          table_number: (submittedType === 'Dine-in' && tableSelectionEnabled) ? tableNumber : '',
          customer_name: customerName,
          order_taker: user?.username || 'Mobile Staff',
          order_note: orderNote,
          khata_customer_id: settleMethod === 'Khata' ? (selectedKhataId || null) : null,
          client_order_id: generateUuid()
        }
        const res = editingOrderId
          ? await axios.put(`/api/orders/${editingOrderId}`, payload)
          : await axios.post('/api/orders', payload)
        if (res.data?.success) {
          toast.success('Payment settled & order completed!')
          if (res.data.order) {
            setLiveOrders(prev => prev.filter(o => String(o.id) !== String(res.data.order.id)))
            await printToConfiguredPrinters(res.data.order)
          }
          setSettleTarget(null)
          resetCartStateAfterSubmit(submittedType)
          loadPosData()
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || 'Failed to settle order')
    } finally {
      setSettling(false)
    }
  }

  const handleDiscoverPrinters = async () => {
    setDiscovering(true)
    try {
      const res = await axios.get('/api/mobile-access/printers/discover')
      setDiscoveredPrinters(res.data?.printers || [])
      if ((res.data?.printers || []).length === 0) {
        toast('No port-9100 thermal printers auto-detected. You can enter IP & Port manually.')
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Printer discovery failed')
    } finally {
      setDiscovering(false)
    }
  }

  const handleSavePrinter = async (e) => {
    e.preventDefault()
    setSavingPrinter(true)
    try {
      await axios.put('/api/mobile-access/device-printer', printerCfg)
      toast.success('Mobile device printer settings saved!')
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save printer settings')
    } finally {
      setSavingPrinter(false)
    }
  }

  // 1. Device Pairing Screen
  if (!deviceId || !deviceToken) {
    return (
      <div style={{ minHeight: '100vh', background: '#0f172a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ background: '#fff', color: '#0f172a', borderRadius: 16, padding: 24, maxWidth: 400, width: '100%', boxShadow: '0 20px 50px rgba(0,0,0,0.35)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <Smartphone size={24} color="#e31837" />
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{BRAND_NAME} Mobile Pairing</h2>
          </div>
          <p style={{ fontSize: 13, color: '#475569', lineHeight: 1.5, margin: '0 0 14px' }}>
            {pairingBusy ? 'Pairing this device with Desktop POS...' : 'Scan the Admin QR code from Desktop Settings → Mobile Device Access, or paste the pairing token below.'}
          </p>
          {pairingError && (
            <div style={{ background: '#fef2f2', color: '#dc2626', padding: 10, borderRadius: 8, fontSize: 12.5, marginBottom: 12 }}>
              {pairingError}
            </div>
          )}
          <input
            type="text"
            className="form-control"
            placeholder="Paste pairing token (if not scanned)"
            value={manualPairToken}
            onChange={e => setManualPairToken(e.target.value)}
            style={{ marginBottom: 10 }}
          />
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={pairingBusy || !manualPairToken.trim()}
            onClick={() => completePairing(manualPairToken.trim())}
          >
            {pairingBusy ? 'Pairing...' : 'Pair Device'}
          </button>
        </div>
      </div>
    )
  }

  // 2. Staff Login Screen (preserves all existing POS roles & credentials)
  if (!user) {
    return (
      <div style={{ minHeight: '100vh', background: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <form onSubmit={handleLogin} style={{ background: '#fff', borderRadius: 16, padding: 24, maxWidth: 380, width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{BRAND_NAME} Staff Login</h2>
            <span className="badge badge-success">Paired</span>
          </div>
          <p style={{ margin: '0 0 14px', fontSize: 12.5, color: '#64748b' }}>
            Sign in with your POS username/email and password. Your role permissions apply automatically.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input
              type="text"
              className="form-control"
              placeholder="Username or Email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              required
              value={loginForm.usernameOrEmail}
              onChange={e => setLoginForm({ ...loginForm, usernameOrEmail: e.target.value })}
            />
            <input
              type="password"
              className="form-control"
              placeholder="Password"
              required
              value={loginForm.password}
              onChange={e => setLoginForm({ ...loginForm, password: e.target.value })}
            />
            <button type="submit" className="btn btn-primary" disabled={loginBusy}>
              {loginBusy ? 'Signing In...' : 'Sign In'}
            </button>
            <button type="button" className="btn btn-xs btn-secondary" onClick={handleUnpair}>
              Unpair This Device
            </button>
          </div>
        </form>
      </div>
    )
  }

  // 3. Authenticated Responsive Mobile POS
  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', display: 'flex', flexDirection: 'column', paddingBottom: 70 }}>
      {/* Top Bar */}
      <header style={{ background: '#0f172a', color: '#fff', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, zIndex: 20 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 15 }}>{BRAND_NAME} Mobile</div>
          <div style={{ fontSize: 11, color: '#cbd5e1' }}>
            {user.username} ({user.role}) • {connected ? <span style={{ color: '#4ade80' }}>LAN Connected</span> : <span style={{ color: '#f87171' }}>Reconnecting...</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {connected ? <Wifi size={16} color="#4ade80" /> : <WifiOff size={16} color="#f87171" />}
          <button type="button" className="btn btn-xs btn-secondary" onClick={loadPosData} title="Refresh">
            <RefreshCw size={13} />
          </button>
          <button type="button" className="btn btn-xs btn-danger" onClick={logout} title="Logout">
            <LogOut size={13} />
          </button>
        </div>
      </header>

      {/* Content */}
      <div style={{ flex: 1, padding: 12 }}>
        {tab === 'menu' && (
          <>
            {/* Order Type & Back to Tables Bar */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {orderType === 'Dine-in' && tableSelectionEnabled && !showTableSelection && (
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}
                    onClick={() => setShowTableSelection(true)}
                  >
                    <ArrowLeft size={13} /> Back to Tables{tableNumber ? ` (${tableNumber})` : ''}
                  </button>
                )}
                {orderType === 'Dine-in' && tableSelectionEnabled && showTableSelection && tableNumber && (
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    style={{ fontWeight: 700 }}
                    onClick={() => setShowTableSelection(false)}
                  >
                    Menu ({tableNumber}) →
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                {['Dine-in', 'Takeaway', 'Delivery'].map(t => (
                  <button
                    key={t}
                    type="button"
                    className={`btn btn-xs ${orderType === t ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handleOrderTypeChange(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {showTableSelection && orderType === 'Dine-in' && tableSelectionEnabled ? (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                  <span>Select Dine-In Table</span>
                  <span>
                    <span style={{ color: '#00b074' }}>● {tables.filter(tbl => !liveOrders.some(o => o.order_type === 'Dine-in' && o.table_number === tbl.name)).length} Free</span>
                    {' | '}
                    <span style={{ color: '#2563eb' }}>● {tables.filter(tbl => liveOrders.some(o => o.order_type === 'Dine-in' && o.table_number === tbl.name)).length} Booked</span>
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(115px, 1fr))', gap: 10 }}>
                  {[...tables]
                    .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
                    .map(tbl => {
                      const activeOrder = liveOrders.find(o => o.order_type === 'Dine-in' && o.table_number === tbl.name)
                      const isOccupied = !!activeOrder
                      const isSelected = tableNumber === tbl.name
                      return (
                        <div
                          key={tbl.id}
                          onClick={() => handleTableSelect(tbl)}
                          style={{
                            position: 'relative',
                            borderRadius: 12,
                            padding: '14px 8px',
                            cursor: 'pointer',
                            textAlign: 'center',
                            minHeight: 92,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: isOccupied ? '#2563eb' : '#00b074',
                            color: '#fff',
                            border: isSelected ? '2px solid #fff' : '2px solid transparent',
                            boxShadow: isOccupied ? '0 3px 10px rgba(37,99,235,0.28)' : '0 3px 10px rgba(0,176,116,0.22)'
                          }}
                        >
                          {isOccupied && activeOrder?.is_edited && (
                            <span
                              title="Order Edited"
                              style={{
                                position: 'absolute',
                                top: 6,
                                right: 6,
                                width: 19,
                                height: 19,
                                borderRadius: '50%',
                                background: '#facc15',
                                color: '#1e293b',
                                fontSize: 10.5,
                                fontWeight: 800,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                lineHeight: 1
                              }}
                            >
                              T
                            </span>
                          )}
                          <div style={{ fontWeight: 700, fontSize: 14 }}>{tbl.name}</div>
                          {isOccupied ? (
                            <>
                              <div style={{ background: 'rgba(255,255,255,0.22)', padding: '2px 8px', borderRadius: 6, fontSize: 10.5, fontWeight: 700, margin: '5px 0 3px' }}>
                                Booked
                              </div>
                              <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.95 }}>
                                {getElapsedTimeString(activeOrder.created_at)}
                              </div>
                            </>
                          ) : (
                            <div style={{ fontSize: 11, fontWeight: 600, marginTop: 6 }}>Available</div>
                          )}
                        </div>
                      )
                    })}
                </div>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  <div style={{ position: 'relative', flex: 1 }}>
                    <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: '#64748b' }} />
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Search menu items..."
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      style={{ paddingLeft: 32, fontSize: 13 }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 8, marginBottom: 10 }}>
                  {['All', ...categories.map(c => c.name)].map(cat => (
                    <button
                      key={cat}
                      type="button"
                      className={`btn btn-xs ${activeCategory === cat ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ whiteSpace: 'nowrap' }}
                      onClick={() => setActiveCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: 10 }}>
                  {filteredItems.map(item => {
                    const opts = (item.size_options && item.size_options.length > 0)
                      ? item.size_options.map(s => parseSizeOpt(s, item.price))
                      : [{ name: 'Regular', price: parseFloat(item.price) || 0 }]
                    const displayPrice = Math.min(...opts.map(o => o.price))
                    return (
                      <div
                        key={item.id}
                        onClick={() => opts.length > 1 ? setSizeModalItem({ ...item, opts }) : addToCart(item, opts[0])}
                        style={{ background: '#fff', borderRadius: 10, padding: 10, border: '1px solid #e2e8f0', cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 6 }}
                      >
                        {showMenuImages && item.image_url && (
                          <img
                            src={resolveProductImage(item.image_url)}
                            alt={item.name}
                            style={{ width: '100%', height: 85, objectFit: 'cover', borderRadius: 8 }}
                            onError={e => { e.currentTarget.style.display = 'none' }}
                          />
                        )}
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>{item.name}</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 700, fontSize: 12.5, color: '#e31837' }}>{CURRENCY}{displayPrice.toFixed(0)}</span>
                          <span style={{ background: '#e31837', color: '#fff', borderRadius: 6, width: 24, height: 24, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>+</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </>
        )}

        {tab === 'cart' && (
          <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                {editingOrderId ? 'Editing Order' : 'Current Order'} ({cart.reduce((s, c) => s + c.qty, 0)} items)
              </h3>
              {editingOrderId && (
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={() => resetCartStateAfterSubmit(orderType)}
                >
                  Cancel Edit
                </button>
              )}
            </div>

            {orderType === 'Dine-in' && tableSelectionEnabled && (
              <div style={{ background: tableNumber ? '#eff6ff' : '#fef2f2', color: tableNumber ? '#1d4ed8' : '#b91c1c', padding: '8px 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{tableNumber ? `Dine-In • ${tableNumber}` : 'No table selected'}</span>
                {!tableNumber && (
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    onClick={() => { setTab('menu'); setShowTableSelection(true) }}
                  >
                    Select Table
                  </button>
                )}
              </div>
            )}

            {cart.length === 0 ? (
              <p style={{ color: '#64748b', fontSize: 13 }}>Cart is empty. Add items from Menu.</p>
            ) : (
              <>
                {cart.map(c => (
                  <div key={c.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</div>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>{CURRENCY}{c.price} × {c.qty} = {CURRENCY}{(c.price * c.qty).toFixed(2)}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button type="button" className="btn btn-xs btn-secondary" onClick={() => updateCartQty(c.key, -1)}><Minus size={12} /></button>
                      <strong style={{ fontSize: 13 }}>{c.qty}</strong>
                      <button type="button" className="btn btn-xs btn-secondary" onClick={() => updateCartQty(c.key, 1)}><Plus size={12} /></button>
                      <button type="button" className="btn btn-xs btn-danger" onClick={() => updateCartQty(c.key, -c.qty)}><Trash2 size={12} /></button>
                    </div>
                  </div>
                ))}

                <div style={{ display: 'flex', gap: 6 }}>
                  {['Dine-in', 'Takeaway', 'Delivery'].map(t => (
                    <button key={t} type="button" className={`btn btn-xs ${orderType === t ? 'btn-primary' : 'btn-secondary'}`} onClick={() => handleOrderTypeChange(t)}>
                      {t}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  className="form-control"
                  placeholder="Customer Name (Optional)"
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  style={{ fontSize: 13 }}
                />
                {khataCustomers.length > 0 && (
                  <select className="form-control" value={selectedKhataId} onChange={e => setSelectedKhataId(e.target.value)} style={{ fontSize: 13 }}>
                    <option value="">No Khata Customer</option>
                    {khataCustomers.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
                  </select>
                )}
                <input
                  type="text"
                  className="form-control"
                  placeholder="Order Note (e.g. Less spicy)"
                  value={orderNote}
                  onChange={e => setOrderNote(e.target.value)}
                  style={{ fontSize: 13 }}
                />

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 800, paddingTop: 6 }}>
                  <span>Total:</span>
                  <span>{CURRENCY}{subtotal.toFixed(2)}</span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={placingOrder || settling} onClick={handlePlaceOrder}>
                    <CheckCircle2 size={15} /> {placingOrder ? 'Saving...' : 'Place Order'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-success"
                    style={{ flex: 1 }}
                    disabled={placingOrder || settling}
                    onClick={() => {
                      if (orderType === 'Dine-in' && tableSelectionEnabled && !tableNumber) {
                        toast.error('Please select a table first.')
                        setTab('menu')
                        setShowTableSelection(true)
                        return
                      }
                      setSettleMethod(selectedKhataId ? 'Khata' : 'Cash')
                      setSettleTarget({ mode: 'cart' })
                    }}
                  >
                    <Banknote size={15} /> Pay & Settle
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'orders' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Live Orders ({liveOrders.length})</h3>
              <button type="button" className="btn btn-xs btn-secondary" onClick={loadPosData}><RefreshCw size={12} /> Refresh</button>
            </div>
            {liveOrders.map(o => (
              <div key={o.id} style={{ background: '#fff', borderRadius: 10, padding: 12, border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 13.5 }}>
                  <span>
                    #{o.order_number || o.slip_number || String(o.id).slice(0, 6)} • {o.order_type}
                    {o.is_edited && <span style={{ marginLeft: 6, background: '#facc15', color: '#1e293b', borderRadius: 999, padding: '1px 6px', fontSize: 10, fontWeight: 800 }}>T</span>}
                  </span>
                  <span className="badge badge-warning">{o.status}</span>
                </div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                  {tableSelectionEnabled && o.table_number ? `Table: ${o.table_number} • ` : ''}Total: <strong>{CURRENCY}{parseFloat(o.grand_total || 0).toFixed(0)}</strong>
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  Staff: {o.order_taker || '—'} • {getElapsedTimeString(o.created_at)} ({new Date(o.created_at).toLocaleTimeString()})
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary"
                    style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                    onClick={() => handleEditOrder(o)}
                  >
                    <Edit size={12} /> Edit Order
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-success"
                    style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                    onClick={() => {
                      setSettleMethod(o.khata_customer_id ? 'Khata' : 'Cash')
                      setSettleTarget({ mode: 'order', order: o })
                    }}
                  >
                    <CheckCircle2 size={12} /> Pay & Settle
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'printer' && (
          <form onSubmit={handleSavePrinter} style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Network Thermal Printers</h3>
              <button type="button" className="btn btn-xs btn-secondary" disabled={discovering} onClick={handleDiscoverPrinters}>
                <RefreshCw size={12} className={discovering ? 'spin' : ''} /> {discovering ? 'Scanning LAN...' : 'Discover Printers'}
              </button>
            </div>

            {discoveredPrinters.length > 0 && (
              <div style={{ background: '#f8fafc', padding: 10, borderRadius: 8, fontSize: 12 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Discovered LAN Printers:</div>
                {discoveredPrinters.map(p => (
                  <div key={p.ip} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span>{p.name} ({p.ip}:{p.port})</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button type="button" className="btn btn-xs btn-secondary" onClick={() => setPrinterCfg(c => ({ ...c, kitchenEnabled: true, kitchenIp: p.ip, kitchenPort: p.port }))}>Use Kitchen</button>
                      <button type="button" className="btn btn-xs btn-secondary" onClick={() => setPrinterCfg(c => ({ ...c, receiptEnabled: true, receiptIp: p.ip, receiptPort: p.port }))}>Use Receipt</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                <input type="checkbox" checked={printerCfg.kitchenEnabled} onChange={e => setPrinterCfg({ ...printerCfg, kitchenEnabled: e.target.checked })} />
                Enable Kitchen Printer (ESC/POS LAN)
              </label>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <input type="text" className="form-control" placeholder="Kitchen Printer IP (e.g. 192.168.1.200)" value={printerCfg.kitchenIp} onChange={e => setPrinterCfg({ ...printerCfg, kitchenIp: e.target.value })} />
                <input type="number" className="form-control" style={{ maxWidth: 90 }} placeholder="Port" value={printerCfg.kitchenPort} onChange={e => setPrinterCfg({ ...printerCfg, kitchenPort: Number(e.target.value) || 9100 })} />
              </div>
            </div>

            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                <input type="checkbox" checked={printerCfg.receiptEnabled} onChange={e => setPrinterCfg({ ...printerCfg, receiptEnabled: e.target.checked })} />
                Enable Receipt Printer (ESC/POS LAN)
              </label>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <input type="text" className="form-control" placeholder="Receipt Printer IP (e.g. 192.168.1.201)" value={printerCfg.receiptIp} onChange={e => setPrinterCfg({ ...printerCfg, receiptIp: e.target.value })} />
                <input type="number" className="form-control" style={{ maxWidth: 90 }} placeholder="Port" value={printerCfg.receiptPort} onChange={e => setPrinterCfg({ ...printerCfg, receiptPort: Number(e.target.value) || 9100 })} />
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={savingPrinter}>
              {savingPrinter ? 'Saving...' : 'Save Device Printer Settings'}
            </button>
          </form>
        )}
      </div>

      {/* Size Modal */}
      {sizeModalItem && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, padding: 18, maxWidth: 340, width: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 15 }}>{sizeModalItem.name}</strong>
              <button type="button" className="btn btn-xs btn-secondary" onClick={() => setSizeModalItem(null)}><X size={14} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {sizeModalItem.opts.map(opt => (
                <button
                  key={opt.name}
                  type="button"
                  className="btn btn-secondary"
                  style={{ display: 'flex', justifyContent: 'space-between' }}
                  onClick={() => { addToCart(sizeModalItem, opt); setSizeModalItem(null) }}
                >
                  <span>{opt.name}</span>
                  <strong>{CURRENCY}{opt.price.toFixed(0)}</strong>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Pay & Settle Modal */}
      {settleTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, padding: 18, maxWidth: 360, width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15 }}>Pay & Settle Order</strong>
              <button type="button" className="btn btn-xs btn-secondary" onClick={() => setSettleTarget(null)}><X size={14} /></button>
            </div>
            <div style={{ background: '#f8fafc', padding: 10, borderRadius: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Amount Due:</span>
                <strong style={{ color: '#e31837' }}>
                  {CURRENCY}{parseFloat(settleTarget.mode === 'order' ? settleTarget.order.grand_total : subtotal).toFixed(2)}
                </strong>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {[
                { id: 'Cash', label: 'Cash', Icon: Banknote },
                { id: 'Online', label: 'Online', Icon: CreditCard },
                { id: 'Khata', label: 'Khata', Icon: BookOpen }
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`btn btn-xs ${settleMethod === id ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 4, padding: '8px 4px' }}
                  onClick={() => setSettleMethod(id)}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>
            {settleMethod === 'Khata' && (
              <select className="form-control" value={selectedKhataId} onChange={e => setSelectedKhataId(e.target.value)} style={{ fontSize: 13 }}>
                <option value="">Select Khata Customer...</option>
                {khataCustomers.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            )}
            <button type="button" className="btn btn-success" disabled={settling} onClick={handleConfirmPayAndSettle}>
              <CheckCircle2 size={15} /> {settling ? 'Settling...' : 'Confirm Pay & Release Table'}
            </button>
          </div>
        </div>
      )}

      {/* Bottom Mobile Navigation */}
      <nav style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff', borderTop: '1px solid #e2e8f0', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', zIndex: 30 }}>
        <button type="button" onClick={() => setTab('menu')} style={{ padding: '10px 4px', border: 'none', background: tab === 'menu' ? '#fef2f2' : '#fff', color: tab === 'menu' ? '#e31837' : '#475569', fontWeight: 700, fontSize: 11.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <UtensilsCrossed size={17} /> Menu
        </button>
        <button type="button" onClick={() => setTab('cart')} style={{ padding: '10px 4px', border: 'none', background: tab === 'cart' ? '#fef2f2' : '#fff', color: tab === 'cart' ? '#e31837' : '#475569', fontWeight: 700, fontSize: 11.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <ShoppingCart size={17} /> Cart ({cart.reduce((s, c) => s + c.qty, 0)})
        </button>
        <button type="button" onClick={() => setTab('orders')} style={{ padding: '10px 4px', border: 'none', background: tab === 'orders' ? '#fef2f2' : '#fff', color: tab === 'orders' ? '#e31837' : '#475569', fontWeight: 700, fontSize: 11.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <Clock size={17} /> Live ({liveOrders.length})
        </button>
        <button type="button" onClick={() => setTab('printer')} style={{ padding: '10px 4px', border: 'none', background: tab === 'printer' ? '#fef2f2' : '#fff', color: tab === 'printer' ? '#e31837' : '#475569', fontWeight: 700, fontSize: 11.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <Printer size={17} /> Printer
        </button>
      </nav>
    </div>
  )
}
