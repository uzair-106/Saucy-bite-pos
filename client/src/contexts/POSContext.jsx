import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import axios from '../api'
import { 
  getCategories as getCachedCategories, 
  saveCategories as saveCachedCategories,
  getMenuItems as getCachedMenuItems,
  saveMenuItems as saveCachedMenuItems
} from '../utils/db'
import { useAuth } from './AuthContext'

const POSContext = createContext()

const dedupeById = (rows) => {
  if (!Array.isArray(rows)) return []
  return Array.from(new Map(rows.filter(r => r && r.id != null).map(r => [r.id, r])).values())
}

export function POSProvider({ children }) {
  const { user } = useAuth()
  const [categories, setCategories] = useState([])
  const [items, setItems] = useState([])
  const [cart, setCart] = useState([])
  const [customerInfo, setCustomerInfo] = useState({ name: '', phone: '', address: '', discount: '', orderType: 'Dine-in', tableNumber: '', orderTaker: user?.username || user?.name || '', deliveryBoy: '', orderNote: '' })
  const [loading, setLoading] = useState(false)
  const [isDataLoaded, setIsDataLoaded] = useState(false)
  const [activeCategory, setActiveCategory] = useState('All')
  const [inventoryCategory, setInventoryCategory] = useState('All')
  const [search, setSearch] = useState('')
  const inFlightLoadRef = useRef(null)
  const isLoadedRef = useRef(false)

  const hydrateFromCache = useCallback(async () => {
    try {
      const [cachedCats, cachedItems] = await Promise.all([
        getCachedCategories().catch(() => []),
        getCachedMenuItems().catch(() => [])
      ])
      if (cachedCats?.length) setCategories(prev => (prev.length ? prev : dedupeById(cachedCats)))
      if (cachedItems?.length) setItems(prev => (prev.length ? prev : dedupeById(cachedItems)))
      return Boolean(cachedItems?.length)
    } catch (_) {
      return false
    }
  }, [])

  const loadData = useCallback(async (force = false) => {
    if (isLoadedRef.current && !force) return
    if (inFlightLoadRef.current) return inFlightLoadRef.current

    const run = (async () => {
      // Load cached products immediately so UI never flashes "No products found"
      const hadCache = await hydrateFromCache()
      if (!hadCache) setLoading(true)

      try {
        const [catRes, itemsRes] = await Promise.all([
          axios.get('/api/categories'),
          axios.get('/api/items')
        ])
        const freshCats = dedupeById(catRes.data)
        const freshItems = dedupeById(itemsRes.data)

        setCategories(freshCats)
        setItems(freshItems)
        if (freshCats.length > 0) saveCachedCategories(freshCats).catch(console.error)
        if (freshItems.length > 0) saveCachedMenuItems(freshItems).catch(console.error)

        isLoadedRef.current = true
        setIsDataLoaded(true)
      } catch (err) {
        console.warn('Network failed in POSContext, using persistent local cache:', err.message)
        await hydrateFromCache()
      } finally {
        setLoading(false)
        inFlightLoadRef.current = null
      }
    })()

    inFlightLoadRef.current = run
    return run
  }, [hydrateFromCache])

  // Initial load on user login + reconnect sync
  useEffect(() => {
    if (user) {
      loadData(true)
      setCustomerInfo(prev => ({
        ...prev,
        orderTaker: prev.orderTaker || user.username || user.name || ''
      }))
    } else {
      isLoadedRef.current = false
      setCategories([])
      setItems([])
      setCart([])
      setCustomerInfo({ name: '', phone: '', address: '', discount: '', orderType: 'Dine-in', tableNumber: '', orderTaker: '', deliveryBoy: '', orderNote: '' })
      setActiveCategory('All')
      setInventoryCategory('All')
      setSearch('')
      setIsDataLoaded(false)
    }
  }, [user, loadData])

  useEffect(() => {
    if (!user) return
    const onOnline = () => loadData(true)
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [user, loadData])

  const updateCart = (newCart) => setCart(newCart)
  const clearCart = () => {
    setCart([])
    setCustomerInfo({ name: '', phone: '', address: '', discount: '', orderType: 'Dine-in', tableNumber: '', orderTaker: user?.username || user?.name || '', deliveryBoy: '', orderNote: '' })
  }

  const value = {
    categories,
    setCategories,
    items,
    setItems,
    cart,
    setCart,
    customerInfo,
    setCustomerInfo,
    loading,
    loadData,
    isDataLoaded,
    activeCategory,
    setActiveCategory,
    inventoryCategory,
    setInventoryCategory,
    search,
    setSearch,
    clearCart,
    updateCart
  }

  return <POSContext.Provider value={value}>{children}</POSContext.Provider>
}

export function usePOS() {
  const context = useContext(POSContext)
  if (!context) throw new Error('usePOS must be used within a POSProvider')
  return context
}
