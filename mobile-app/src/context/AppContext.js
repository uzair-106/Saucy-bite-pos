import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  STORAGE_KEYS,
  apiRequest,
  setApiBaseUrl,
  registerApiHandlers,
  tryRecoverLanHost,
  getPendingOfflineOrders,
  savePendingOfflineOrder,
  setPendingOfflineOrders,
} from '../services/api'
import { DEFAULT_CLOUD_API_URL } from '../constants/theme'
import { generateUuid } from '../utils/helpers'

const AppContext = createContext(null)

export function AppProvider({ children }) {
  const [booting, setBooting] = useState(true)
  const [baseUrl, setBaseUrlState] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [deviceToken, setDeviceToken] = useState('')
  const [pairedMode, setPairedMode] = useState(true) // true = requires QR/pairing or direct server mode
  const [user, setUser] = useState(null)
  const [isLocked, setIsLocked] = useState(false)
  const [connected, setConnected] = useState(true)

  // Shared POS Data
  const [categories, setCategories] = useState([])
  const [items, setItems] = useState([])
  const [tables, setTables] = useState([])
  const [tableSelectionEnabled, setTableSelectionEnabled] = useState(true)
  const [showTableSelection, setShowTableSelection] = useState(true)
  const [showMenuImages, setShowMenuImages] = useState(true)
  const [holdOrders, setHoldOrders] = useState([])
  const [savedOrders, setSavedOrders] = useState([])
  const [khataCustomers, setKhataCustomers] = useState([])
  const [posSettings, setPosSettings] = useState({ allowDiscountEdit: true, enableSlipNumber: true })
  const [printSlipSettings, setPrintSlipSettings] = useState(null)
  const [singleItemBehavior, setSingleItemBehavior] = useState('direct')
  const [duplicateProtection, setDuplicateProtection] = useState(true)
  const [operatorItemPerms, setOperatorItemPerms] = useState({ allow_edit: false, allow_delete: false })
  const [stockManagerPerms, setStockManagerPerms] = useState({ allow_minus: false })
  const [printerCfg, setPrinterCfg] = useState({
    kitchenEnabled: false,
    kitchenIp: '',
    kitchenPort: 9100,
    receiptEnabled: false,
    receiptIp: '',
    receiptPort: 9100,
    autoPrintKitchen: true,
  })
  const [pendingCount, setPendingCount] = useState(0)

  // Active Order / Cart State
  const [cart, setCart] = useState([])
  const [editingOrderId, setEditingOrderId] = useState(null)
  const [orderType, setOrderType] = useState('Dine-in')
  const [tableNumber, setTableNumber] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerAddress, setCustomerAddress] = useState('')
  const [deliveryBoy, setDeliveryBoy] = useState('')
  const [orderNote, setOrderNote] = useState('')
  const [selectedKhataCustomer, setSelectedKhataCustomer] = useState(null)
  const [discountVal, setDiscountVal] = useState('')
  const [discountMode, setDiscountMode] = useState('amount') // 'amount' | 'percent'

  // Live timer tick
  const [nowTick, setNowTick] = useState(Date.now())
  // Toast notification banner state
  const [toastMsg, setToastMsg] = useState(null)
  const toastTimerRef = useRef(null)

  const showToast = useCallback((message, type = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToastMsg({ message, type, id: Date.now() })
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2800)
  }, [])

  const logout = useCallback(async () => {
    await AsyncStorage.multiRemove([STORAGE_KEYS.TOKEN, STORAGE_KEYS.USER])
    setUser(null)
    setCart([])
    setEditingOrderId(null)
    setTableNumber('')
    setSelectedKhataCustomer(null)
  }, [])

  useEffect(() => {
    registerApiHandlers({
      onUnauthorized: (msg) => {
        if (msg && /revoked/i.test(msg)) {
          setDeviceId('')
          setDeviceToken('')
        }
        logout()
      },
      onLocked: () => setIsLocked(true),
    })
  }, [logout])

  // Initial Hydrate from AsyncStorage
  useEffect(() => {
    ;(async () => {
      try {
        const [bUrl, dId, dTok, tok, usrRaw, tblSetRaw, tblsRaw, imgRaw, pending] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.BASE_URL),
          AsyncStorage.getItem(STORAGE_KEYS.DEVICE_ID),
          AsyncStorage.getItem(STORAGE_KEYS.DEVICE_TOKEN),
          AsyncStorage.getItem(STORAGE_KEYS.TOKEN),
          AsyncStorage.getItem(STORAGE_KEYS.USER),
          AsyncStorage.getItem(STORAGE_KEYS.TABLE_SEL_SETTING),
          AsyncStorage.getItem(STORAGE_KEYS.TABLES),
          AsyncStorage.getItem(STORAGE_KEYS.SHOW_IMAGES),
          getPendingOfflineOrders(),
        ])
        const resolvedBase = bUrl || DEFAULT_CLOUD_API_URL
        setApiBaseUrl(resolvedBase)
        setBaseUrlState(resolvedBase)
        if (dId && dTok) {
          setDeviceId(dId)
          setDeviceToken(dTok)
        }
        if (tok && usrRaw) {
          try {
            setUser(JSON.parse(usrRaw))
          } catch (_) {}
        }
        if (tblSetRaw) {
          try {
            const parsed = JSON.parse(tblSetRaw)
            const enabled = parsed.enabled !== false
            setTableSelectionEnabled(enabled)
            setShowTableSelection(enabled)
          } catch (_) {}
        }
        if (tblsRaw) {
          try {
            setTables(JSON.parse(tblsRaw))
          } catch (_) {}
        }
        if (imgRaw) {
          try {
            setShowMenuImages(JSON.parse(imgRaw).enabled !== false)
          } catch (_) {}
        }
        setPendingCount(pending.length)
      } finally {
        setBooting(false)
      }
    })()
  }, [])

  const updateServerUrl = useCallback(async (url) => {
    const clean = String(url || '').trim().replace(/\/+$/, '')
    await AsyncStorage.setItem(STORAGE_KEYS.BASE_URL, clean)
    setApiBaseUrl(clean)
    setBaseUrlState(clean)
  }, [])

  const pairWithDesktop = useCallback(async ({ baseUrl: targetBase, pairingToken, mdnsUrl }) => {
    const cleanBase = String(targetBase || baseUrl || '').trim().replace(/\/+$/, '')
    if (!cleanBase) throw new Error('Server URL is required (scan QR code or enter Desktop IP URL).')
    if (!pairingToken) throw new Error('Pairing token is required.')

    setApiBaseUrl(cleanBase)
    const res = await apiRequest('/api/mobile-access/pair', {
      method: 'POST',
      body: {
        pairingToken,
        deviceName: 'Saucy Bite Android App',
        deviceType: 'Android Native',
      },
      skipAuthCheck: true,
    })

    if (!res?.success) throw new Error(res?.error || 'Pairing failed')

    await AsyncStorage.setItem(STORAGE_KEYS.BASE_URL, cleanBase)
    if (mdnsUrl) {
      await AsyncStorage.setItem(STORAGE_KEYS.MDNS_URL, mdnsUrl)
    } else if (res.serverInfo?.mdnsHost) {
      await AsyncStorage.setItem(
        STORAGE_KEYS.MDNS_URL,
        `http://${res.serverInfo.mdnsHost}:${res.serverInfo.port || 5000}`
      )
    }
    await AsyncStorage.setItem(STORAGE_KEYS.DEVICE_ID, res.deviceId)
    await AsyncStorage.setItem(STORAGE_KEYS.DEVICE_TOKEN, res.deviceToken)
    setBaseUrlState(cleanBase)
    setDeviceId(res.deviceId)
    setDeviceToken(res.deviceToken)
    setPairedMode(true)
    setConnected(true)
    return res
  }, [baseUrl])

  const unpairDevice = useCallback(async () => {
    await AsyncStorage.multiRemove([
      STORAGE_KEYS.DEVICE_ID,
      STORAGE_KEYS.DEVICE_TOKEN,
      STORAGE_KEYS.TOKEN,
      STORAGE_KEYS.USER,
    ])
    setDeviceId('')
    setDeviceToken('')
    setUser(null)
    setCart([])
    setEditingOrderId(null)
    setTableNumber('')
  }, [])

  const loginUser = useCallback(async (usernameOrEmail, password) => {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { usernameOrEmail, password },
      skipAuthCheck: true,
    })
    if (!res?.token || !res?.user) throw new Error(res?.error || 'Invalid credentials')
    await AsyncStorage.setItem(STORAGE_KEYS.TOKEN, res.token)
    await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(res.user))
    setUser(res.user)
    setIsLocked(false)
    setOrderType('Dine-in')
    setTableNumber('')
    setEditingOrderId(null)
    setCart([])
    // Show table selection immediately after pairing/login if enabled
    if (tableSelectionEnabled) {
      setShowTableSelection(true)
    } else {
      setShowTableSelection(false)
    }
    return res
  }, [tableSelectionEnabled])

  const loadAllPosData = useCallback(async () => {
    if (!user) return
    try {
      const [
        catRes,
        itemRes,
        tblRes,
        tblSelRes,
        imgRes,
        ordRes,
        khRes,
        posSetRes,
        slipSetRes,
        clickRes,
        dupRes,
        opPermRes,
        smPermRes,
        savedRes,
        prnRes,
      ] = await Promise.all([
        apiRequest('/api/categories').catch(() => null),
        apiRequest('/api/items').catch(() => null),
        apiRequest('/api/settings/restaurant_tables').catch(() => null),
        apiRequest('/api/settings/table_selection_settings').catch(() => null),
        apiRequest('/api/settings/show_menu_images').catch(() => null),
        apiRequest('/api/orders', { params: { status: 'Hold', limit: 60 } }).catch(() => null),
        apiRequest('/api/khata/active-customers').catch(() => null),
        apiRequest('/api/settings/pos_discount').catch(() => null),
        apiRequest('/api/settings/print_slip_settings').catch(() => null),
        apiRequest('/api/settings/single_item_click_behavior').catch(() => null),
        apiRequest('/api/settings/duplicate_item_protection').catch(() => null),
        apiRequest('/api/settings/operator_item_permissions').catch(() => null),
        apiRequest('/api/settings/stock_manager_permissions').catch(() => null),
        apiRequest('/api/saved-orders').catch(() => null),
        deviceId ? apiRequest('/api/mobile-access/device-printer').catch(() => null) : Promise.resolve(null),
      ])

      if (Array.isArray(catRes)) setCategories(catRes)
      if (Array.isArray(itemRes)) setItems(itemRes.filter((i) => i.status === 'Active'))
      if (Array.isArray(tblRes?.value)) {
        setTables(tblRes.value)
        AsyncStorage.setItem(STORAGE_KEYS.TABLES, JSON.stringify(tblRes.value)).catch(() => {})
      }
      if (tblSelRes?.value && typeof tblSelRes.value.enabled === 'boolean') {
        const enabled = tblSelRes.value.enabled
        setTableSelectionEnabled(enabled)
        AsyncStorage.setItem(STORAGE_KEYS.TABLE_SEL_SETTING, JSON.stringify({ enabled })).catch(() => {})
        if (!enabled) {
          setShowTableSelection(false)
          setTableNumber('')
        }
      }
      if (typeof imgRes?.value?.enabled === 'boolean') {
        setShowMenuImages(imgRes.value.enabled)
        AsyncStorage.setItem(STORAGE_KEYS.SHOW_IMAGES, JSON.stringify({ enabled: imgRes.value.enabled })).catch(() => {})
      }
      if (Array.isArray(ordRes)) setHoldOrders(ordRes)
      if (Array.isArray(khRes)) setKhataCustomers(khRes)
      if (posSetRes?.value) setPosSettings((p) => ({ ...p, ...posSetRes.value }))
      if (slipSetRes?.value) setPrintSlipSettings(slipSetRes.value)
      if (clickRes?.value) setSingleItemBehavior(clickRes.value)
      if (typeof dupRes?.value === 'boolean') setDuplicateProtection(dupRes.value)
      if (opPermRes?.value) setOperatorItemPerms(opPermRes.value)
      if (smPermRes?.value) setStockManagerPerms(smPermRes.value)
      if (Array.isArray(savedRes)) setSavedOrders(savedRes)
      if (prnRes?.printerConfig) setPrinterCfg((prev) => ({ ...prev, ...prnRes.printerConfig }))
      setConnected(true)
    } catch (err) {
      setConnected(false)
      await tryRecoverLanHost()
    }
  }, [user, deviceId])

  const syncPendingOrders = useCallback(async () => {
    const queue = await getPendingOfflineOrders()
    if (!queue.length) return
    const remaining = []
    let synced = 0
    for (const payload of queue) {
      try {
        await apiRequest('/api/orders', { method: 'POST', body: payload })
        synced++
      } catch (_) {
        remaining.push(payload)
      }
    }
    await setPendingOfflineOrders(remaining)
    setPendingCount(remaining.length)
    if (synced > 0) {
      showToast(`Synced ${synced} offline order(s)!`, 'success')
      loadAllPosData()
    }
  }, [loadAllPosData, showToast])

  // Real-time background sync: 5s live table/order poll + 30s heartbeat + timer tick + AppState foreground refresh
  useEffect(() => {
    if (!user) return
    loadAllPosData()
    syncPendingOrders()

    const syncInterval = setInterval(() => {
      apiRequest('/api/orders', { params: { status: 'Hold', limit: 60 } })
        .then((res) => {
          if (Array.isArray(res)) {
            setHoldOrders(res)
            setConnected(true)
          }
        })
        .catch(() => {
          setConnected(false)
          tryRecoverLanHost()
        })
      apiRequest('/api/settings/table_selection_settings')
        .then((s) => {
          if (s?.value && typeof s.value.enabled === 'boolean') {
            setTableSelectionEnabled(s.value.enabled)
            if (!s.value.enabled) {
              setShowTableSelection(false)
              setTableNumber('')
            }
          }
        })
        .catch(() => {})
    }, 5000)

    const hbInterval = setInterval(() => {
      if (deviceId && deviceToken) {
        apiRequest('/api/mobile-access/heartbeat', { method: 'POST' }).catch(() => {})
      }
      syncPendingOrders()
    }, 30000)

    const tickInterval = setInterval(() => setNowTick(Date.now()), 30000)

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadAllPosData()
      }
    })

    return () => {
      clearInterval(syncInterval)
      clearInterval(hbInterval)
      clearInterval(tickInterval)
      sub.remove()
    }
  }, [user, deviceId, deviceToken, loadAllPosData, syncPendingOrders])

  // Cart & Table Actions (Parity with Desktop/Web/Mobile Web)
  const addToCart = useCallback((item, sizeOpt) => {
    const optName = sizeOpt?.name || 'Regular'
    const price = parseFloat(sizeOpt?.price ?? item.price) || 0
    const cartId = `${item.id}_${optName}`
    const fullName = optName !== 'Regular' ? `${item.name} (${optName})` : item.name
    let blockedDup = false
    setCart((prev) => {
      const existing = prev.find((c) => c.cartId === cartId)
      if (existing) {
        if (duplicateProtection) {
          blockedDup = true
          return prev
        }
        return prev.map((c) => (c.cartId === cartId ? { ...c, qty: c.qty + 1 } : c))
      }
      return [...prev, { id: item.id, cartId, name: fullName, price, qty: 1, category_name: item.category_name }]
    })
    if (blockedDup) {
      showToast(`"${fullName}" already in cart — adjust qty using +/-`, 'warning')
    } else {
      showToast(`Added ${fullName}`, 'success')
    }
  }, [duplicateProtection, showToast])

  const updateQty = useCallback((cartId, delta) => {
    setCart((prev) =>
      prev.map((c) => (c.cartId === cartId ? { ...c, qty: c.qty + delta } : c)).filter((c) => c.qty > 0)
    )
  }, [])

  const clearCart = useCallback(() => {
    setCart([])
    setEditingOrderId(null)
    setCustomerName('')
    setCustomerPhone('')
    setCustomerAddress('')
    setDeliveryBoy('')
    setOrderNote('')
    setDiscountVal('')
    setSelectedKhataCustomer(null)
    setTableNumber('')
    if (orderType === 'Dine-in' && tableSelectionEnabled) {
      setShowTableSelection(true)
    }
  }, [orderType, tableSelectionEnabled])

  const handleOrderTypeChange = useCallback((type) => {
    setOrderType(type)
    if (type === 'Dine-in') {
      if (tableSelectionEnabled && !tableNumber) {
        setShowTableSelection(true)
      }
    } else {
      setShowTableSelection(false)
      setTableNumber('')
    }
  }, [tableSelectionEnabled, tableNumber])

  const loadOrderForEdit = useCallback((order) => {
    setEditingOrderId(order.id)
    const loadedCart = (order.items || []).map((item, idx) => ({
      id: item.item_id,
      cartId: item.cartId || `${item.item_id || item.item_name}_${idx}`,
      name: item.item_name,
      price: parseFloat(item.unit_price),
      qty: item.qty,
    }))
    setCart(loadedCart)
    const oType = order.order_type || 'Dine-in'
    setOrderType(oType)
    setTableNumber(tableSelectionEnabled && oType === 'Dine-in' ? (order.table_number || '') : '')
    setCustomerName(order.customer_name || '')
    setCustomerPhone(order.customer_phone || '')
    setCustomerAddress(order.customer_address || '')
    setDeliveryBoy(order.delivery_boy || '')
    setOrderNote(order.order_note || '')
    setDiscountMode('amount')
    setDiscountVal(order.discount ? String(order.discount) : '')
    if (order.khata_customer_id) {
      const kh = khataCustomers.find((c) => Number(c.id) === Number(order.khata_customer_id))
      setSelectedKhataCustomer(kh || { id: order.khata_customer_id, name: 'Khata Customer' })
    } else {
      setSelectedKhataCustomer(null)
    }
    setShowTableSelection(false)
  }, [khataCustomers, tableSelectionEnabled])

  const selectTable = useCallback((tbl) => {
    const activeOrder = holdOrders.find((o) => o.order_type === 'Dine-in' && o.table_number === tbl.name)
    if (activeOrder) {
      loadOrderForEdit(activeOrder)
      showToast(`Reopened ${tbl.name} (#${activeOrder.order_number || activeOrder.slip_number || String(activeOrder.id).slice(0, 6)})`, 'info')
    } else {
      setEditingOrderId(null)
      setCart([])
      setOrderType('Dine-in')
      setTableNumber(tbl.name)
      setCustomerName('')
      setCustomerPhone('')
      setCustomerAddress('')
      setDeliveryBoy('')
      setOrderNote('')
      setDiscountVal('')
      setSelectedKhataCustomer(null)
      setShowTableSelection(false)
      showToast(`Selected ${tbl.name}`, 'success')
    }
  }, [holdOrders, loadOrderForEdit, showToast])

  const submitOrder = useCallback(async ({ status = 'Hold', paymentMethod = 'Hold', printTicket = false } = {}) => {
    if (cart.length === 0) throw new Error('Cart is empty')
    if (orderType === 'Dine-in' && tableSelectionEnabled && !tableNumber) {
      setShowTableSelection(true)
      throw new Error('Please select a table first.')
    }

    const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0)
    const rawDisc = parseFloat(discountVal) || 0
    const discountAmt = discountMode === 'percent' ? (subtotal * rawDisc) / 100 : rawDisc
    const safeDisc = Math.max(0, Math.min(subtotal, discountAmt))
    const finalTotal = Math.max(0, subtotal - safeDisc)

    const payload = {
      items: cart.map((c) => ({ id: c.id, name: c.name, qty: c.qty, price: c.price })),
      subtotal: parseFloat(subtotal.toFixed(2)),
      tax: 0,
      discount: parseFloat(safeDisc.toFixed(2)),
      grand_total: parseFloat(finalTotal.toFixed(2)),
      payment_method: paymentMethod,
      status,
      order_type: orderType,
      table_number: orderType === 'Dine-in' && tableSelectionEnabled ? tableNumber : '',
      customer_name: customerName,
      customer_phone: customerPhone,
      customer_address: customerAddress,
      order_taker: user?.username || 'Mobile Staff',
      delivery_boy: deliveryBoy,
      order_note: orderNote,
      khata_customer_id: selectedKhataCustomer?.id || null,
      client_order_id: generateUuid(),
    }

    let res
    try {
      res = editingOrderId
        ? await apiRequest(`/api/orders/${editingOrderId}`, { method: 'PUT', body: payload })
        : await apiRequest('/api/orders', { method: 'POST', body: payload })
    } catch (err) {
      if (!err.status && !editingOrderId) {
        const count = await savePendingOfflineOrder(payload)
        setPendingCount(count)
        showToast('Offline: Order queued for sync!', 'warning')
        clearCart()
        return { queuedOffline: true }
      }
      throw err
    }

    const resultOrder = res?.order
    if (resultOrder) {
      if (resultOrder.status === 'Hold') {
        setHoldOrders((prev) => {
          const enriched = {
            ...resultOrder,
            items:
              Array.isArray(resultOrder.items) && resultOrder.items.length > 0
                ? resultOrder.items
                : cart.map((c) => ({ item_id: c.id, item_name: c.name, qty: c.qty, unit_price: c.price })),
          }
          const idx = prev.findIndex((o) => String(o.id) === String(enriched.id))
          if (idx >= 0) {
            const next = [...prev]
            next[idx] = enriched
            return next
          }
          return [enriched, ...prev]
        })
      } else {
        setHoldOrders((prev) => prev.filter((o) => String(o.id) !== String(resultOrder.id)))
      }

      if (printTicket) {
        const lines = [
          '      SAUCY BITE',
          status === 'Hold' ? '    *** KITCHEN TICKET ***' : '    *** ORDER RECEIPT ***',
          `Order: #${resultOrder.order_number || resultOrder.slip_number || String(resultOrder.id).slice(0, 8)}`,
          `Type: ${orderType}${tableNumber ? ` | Table: ${tableNumber}` : ''}`,
          `Staff: ${user?.username || 'Staff'}`,
          '--------------------------------',
          ...cart.map((c) => `${c.qty}x ${c.name}  Rs.${(c.qty * c.price).toFixed(0)}`),
          '--------------------------------',
          ...(orderNote ? [`Note: ${orderNote}`] : []),
          `TOTAL: Rs.${finalTotal.toFixed(2)}`,
        ].join('\n')

        if (printerCfg.kitchenEnabled && printerCfg.kitchenIp) {
          apiRequest('/api/mobile-access/print-ticket', {
            method: 'POST',
            body: { ip: printerCfg.kitchenIp, port: printerCfg.kitchenPort || 9100, text: lines },
          }).catch(() => {})
        }
        if (status === 'Completed' && printerCfg.receiptEnabled && printerCfg.receiptIp) {
          apiRequest('/api/mobile-access/print-ticket', {
            method: 'POST',
            body: { ip: printerCfg.receiptIp, port: printerCfg.receiptPort || 9100, text: lines },
          }).catch(() => {})
        }
      }
    }

    const prevType = orderType
    setCart([])
    setEditingOrderId(null)
    setCustomerName('')
    setCustomerPhone('')
    setCustomerAddress('')
    setDeliveryBoy('')
    setOrderNote('')
    setDiscountVal('')
    setSelectedKhataCustomer(null)
    setTableNumber('')

    if (prevType === 'Dine-in' && tableSelectionEnabled) {
      setShowTableSelection(true)
    } else {
      setShowTableSelection(false)
    }

    loadAllPosData()
    return res
  }, [
    cart,
    orderType,
    tableSelectionEnabled,
    tableNumber,
    discountVal,
    discountMode,
    customerName,
    customerPhone,
    customerAddress,
    user,
    deliveryBoy,
    orderNote,
    selectedKhataCustomer,
    editingOrderId,
    printerCfg,
    loadAllPosData,
    clearCart,
    showToast,
  ])

  const settleHeldOrder = useCallback(async (orderId, paymentMethod, khataId = null) => {
    const res = await apiRequest(`/api/orders/${orderId}/pay`, {
      method: 'PATCH',
      body: { payment_method: paymentMethod, khata_customer_id: khataId },
    })
    setHoldOrders((prev) => prev.filter((o) => String(o.id) !== String(orderId)))
    if (String(editingOrderId) === String(orderId)) {
      clearCart()
    }
    loadAllPosData()
    return res
  }, [editingOrderId, clearCart, loadAllPosData])

  return (
    <AppContext.Provider
      value={{
        booting,
        baseUrl,
        updateServerUrl,
        deviceId,
        deviceToken,
        pairedMode,
        setPairedMode,
        user,
        isLocked,
        setIsLocked,
        connected,
        pairWithDesktop,
        unpairDevice,
        loginUser,
        logout,
        loadAllPosData,
        categories,
        items,
        tables,
        setTables,
        tableSelectionEnabled,
        setTableSelectionEnabled,
        showTableSelection,
        setShowTableSelection,
        showMenuImages,
        holdOrders,
        savedOrders,
        khataCustomers,
        posSettings,
        printSlipSettings,
        singleItemBehavior,
        duplicateProtection,
        operatorItemPerms,
        stockManagerPerms,
        printerCfg,
        setPrinterCfg,
        pendingCount,
        syncPendingOrders,
        cart,
        setCart,
        editingOrderId,
        setEditingOrderId,
        orderType,
        handleOrderTypeChange,
        tableNumber,
        setTableNumber,
        customerName,
        setCustomerName,
        customerPhone,
        setCustomerPhone,
        customerAddress,
        setCustomerAddress,
        deliveryBoy,
        setDeliveryBoy,
        orderNote,
        setOrderNote,
        selectedKhataCustomer,
        setSelectedKhataCustomer,
        discountVal,
        setDiscountVal,
        discountMode,
        setDiscountMode,
        addToCart,
        updateQty,
        clearCart,
        loadOrderForEdit,
        selectTable,
        submitOrder,
        settleHeldOrder,
        nowTick,
        toastMsg,
        showToast,
      }}
    >
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  return useContext(AppContext)
}
