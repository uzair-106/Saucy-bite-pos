import { useEffect, useState, useCallback, useRef } from 'react'
import axios, { resolveProductImage } from '../api'
import toast from 'react-hot-toast'
import { CURRENCY } from '../config'
import ManageCategoriesModal from '../components/ManageCategoriesModal'
import AddCategoryModal from '../components/AddCategoryModal'
import OrderDetailModal from '../components/OrderDetailModal'
import {
  Search,
  ShoppingCart,
  Trash2,
  ClipboardList,
  CheckCircle2,
  Banknote,
  CreditCard,
  MoreVertical,
  Wifi,
  WifiOff,
  RefreshCw,
  Clock,
  X,
  ShoppingBag,
  Edit,
  Printer,
  Utensils,
  Users,
  ArrowUpDown,
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  Check,
  Plus,
  Settings as SettingsIcon,
  GripVertical,
  BookOpen,
  Lock,
  Save,
  Bookmark
} from 'lucide-react'
import {
  savePendingOrder,
  getAllPendingOrders,
  removePendingOrder
} from '../utils/db'

import {
  BRAND_NAME,
  BRAND_TAGLINE,
  BRAND_ADDRESS,
  BRAND_PHONE_DISPLAY,
  BRAND_PHONE_DISPLAY1,
  BRAND_WEBSITE,
  BRAND_LOGO as logo,
  BRAND_RECEIPT_FOOTER
} from '../branding'
import { DEFAULT_PRINT_SETTINGS } from './PrintSlipSettings'

import { usePOS } from '../contexts/POSContext'
import { useAuth } from '../contexts/AuthContext'

const TAX_RATE = 0

const parseSizeOpt = (str, defaultPrice) => {
  const numDefault = parseFloat(defaultPrice) || 0;
  if (typeof str !== 'string') return { name: '', price: numDefault };
  if (str.includes(':')) {
    const [name, p] = str.split(':');
    return { name, price: parseFloat(p) || 0 };
  }
  return { name: str, price: numDefault };
};

export default function POS() {
  const { user } = useAuth()
  const {
    categories,
    setCategories,
    items,
    setItems,
    cart,
    setCart,
    customerInfo,
    setCustomerInfo,
    loading,
    activeCategory,
    setActiveCategory,
    search,
    setSearch,
    clearCart
  } = usePOS()

  const [paymentMethod, setPaymentMethod] = useState('Cash')
  const [holdPaymentMethod, setHoldPaymentMethod] = useState('Cash')
  const isKhataActive = (paymentMethod === 'Hold' && holdPaymentMethod === 'Khata') || paymentMethod === 'Khata'
  const [khataCustomers, setKhataCustomers] = useState([])
  const [selectedKhataCustomer, setSelectedKhataCustomer] = useState(null)
  const [khataCustomerSearch, setKhataCustomerSearch] = useState('')
  const [calculatedDiscountDetails, setCalculatedDiscountDetails] = useState(null)
  const [sizeModalItem, setSizeModalItem] = useState(null)
  const [sizeModalSelected, setSizeModalSelected] = useState(null)
  const [confirmModal, setConfirmModal] = useState(false)
  const [discountMode, setDiscountMode] = useState('percent')
  const [discountVal, setDiscountVal] = useState('')
  const [receivedAmount, setReceivedAmount] = useState('')
  const [completeReceivedAmount, setCompleteReceivedAmount] = useState('')
  const [showManageCategories, setShowManageCategories] = useState(false)
  const [showAddCategory, setShowAddCategory] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [activeAction, setActiveAction] = useState(null)
  const [savedOrders, setSavedOrders] = useState([])
  const [savingOrder, setSavingOrder] = useState(false)
  const [isSavedOrdersModalOpen, setIsSavedOrdersModalOpen] = useState(false)
  const [resumingConflictOrder, setResumingConflictOrder] = useState(null)
  const [resumingOrderId, setResumingOrderId] = useState(null)
  const [addressPickerModal, setAddressPickerModal] = useState(null) // { customerName, addresses: [] }
  const cartItemsRef = useRef(null)
  const prevCartStatsRef = useRef({ length: 0, totalQty: 0 })
  const [posSettings, setPosSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('pos_discount_settings')
      return saved ? JSON.parse(saved) : { 
        enableAutoDiscount: false, 
        defaultDiscountPercent: 0, 
        defaultType: 'percent', 
        allowDiscountEdit: true,
        enableSlipNumber: true,
        nextSlipNumber: ''
      }
    } catch {
      return { 
        enableAutoDiscount: false, 
        defaultDiscountPercent: 0, 
        defaultType: 'percent', 
        allowDiscountEdit: true,
        enableSlipNumber: true,
        nextSlipNumber: ''
      }
    }
  })
  const [printSlipSettings, setPrintSlipSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('print_slip_settings')
      return saved ? { ...DEFAULT_PRINT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_PRINT_SETTINGS
    } catch {
      return DEFAULT_PRINT_SETTINGS
    }
  })
  const [editingOrderId, setEditingOrderId] = useState(null)
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [pendingCount, setPendingCount] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [isCartOpen, setIsCartOpen] = useState(false)
  const [isTakeawayOpen, setIsTakeawayOpen] = useState(false)
  const [isDineInOpen, setIsDineInOpen] = useState(false)
  const [isDeliveryOpen, setIsDeliveryOpen] = useState(false)
  const [showMobileMenu, setShowMobileMenu] = useState(false)
  const [holdOrders, setHoldOrders] = useState([])
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [showOrderDetails, setShowOrderDetails] = useState(false)
  const [orderToComplete, setOrderToComplete] = useState(null)
  const [completePaymentMethod, setCompletePaymentMethod] = useState('Cash')
  const receiptRef = useRef(null)

  // Developer Settings for POS: Single item click & Duplicate protection
  const [singleItemClickBehavior, setSingleItemClickBehavior] = useState(() => {
    try {
      return localStorage.getItem('single_item_click_behavior') || 'direct'
    } catch {
      return 'direct'
    }
  })
  const [duplicateProtectionEnabled, setDuplicateProtectionEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('duplicate_item_protection')
      return saved !== null ? saved === 'true' : true
    } catch {
      return true
    }
  })
  const recentAddClicksRef = useRef(new Map())

  useEffect(() => {
    axios.get('/api/settings/single_item_click_behavior')
      .then(res => {
        if (res.data?.value) {
          setSingleItemClickBehavior(res.data.value)
          localStorage.setItem('single_item_click_behavior', res.data.value)
        }
      })
      .catch(() => {})

    axios.get('/api/settings/duplicate_item_protection')
      .then(res => {
        if (typeof res.data?.value === 'boolean') {
          setDuplicateProtectionEnabled(res.data.value)
          localStorage.setItem('duplicate_item_protection', String(res.data.value))
        }
      })
      .catch(() => {})
  }, [])

  const fetchSavedOrders = useCallback(async () => {
    if (!user) return
    try {
      const res = await axios.get('/api/saved-orders')
      setSavedOrders(Array.isArray(res.data) ? res.data : [])
    } catch (err) {
      console.warn('Could not load saved orders:', err.message)
    }
  }, [user])

  useEffect(() => {
    fetchSavedOrders()
  }, [fetchSavedOrders])

  // Auto-scroll cart items list downward when items are added, qty increases, or saved order is restored
  useEffect(() => {
    const currentTotalQty = cart.reduce((s, c) => s + (c.qty || 0), 0)
    const prev = prevCartStatsRef.current
    if (cart.length > prev.length || currentTotalQty > prev.totalQty) {
      requestAnimationFrame(() => {
        if (cartItemsRef.current) {
          cartItemsRef.current.scrollTo({
            top: cartItemsRef.current.scrollHeight,
            behavior: 'smooth'
          })
        }
      })
    }
    prevCartStatsRef.current = { length: cart.length, totalQty: currentTotalQty }
  }, [cart])

  const saveCurrentCartToDraft = async () => {
    const idemKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `saved-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

    const res = await axios.post('/api/saved-orders', {
      items: cart,
      customer_info: customerInfo,
      discount_mode: discountMode,
      discount_val: discountVal,
      payment_method: paymentMethod,
      hold_payment_method: holdPaymentMethod,
      selected_khata_customer: selectedKhataCustomer,
      total_amount: total,
      idempotency_key: idemKey
    })
    return res.data
  }

  const handleSaveOrder = async () => {
    if (cart.length === 0) return toast.error('Cart is empty!')
    if (savingOrder) return

    setSavingOrder(true)
    try {
      const data = await saveCurrentCartToDraft()
      toast.success(data.message || 'Order saved to drafts!')
      // Clear active cart only after backend confirms successful save
      clearCart()
      setDiscountVal('')
      setDiscountMode('percent')
      setSelectedKhataCustomer(null)
      setCalculatedDiscountDetails(null)
      setPaymentMethod('Cash')
      setHoldPaymentMethod('Cash')
      setEditingOrderId(null)
      await fetchSavedOrders()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save order')
    } finally {
      setSavingOrder(false)
    }
  }

  const performResumeSavedOrder = async (savedOrder) => {
    if (!savedOrder || resumingOrderId) return
    setResumingOrderId(savedOrder.id)
    try {
      const res = await axios.post(`/api/saved-orders/${savedOrder.id}/resume`)
      const d = res.data?.savedOrder || savedOrder
      const restoredItems = Array.isArray(d.items) ? d.items : []
      const restoredCust = d.customer_info || {}

      setCart(restoredItems)
      setCustomerInfo({
        name: restoredCust.name || '',
        phone: restoredCust.phone || '',
        address: restoredCust.address || '',
        discount: restoredCust.discount || '',
        orderType: restoredCust.orderType || 'Dine-in',
        tableNumber: restoredCust.tableNumber || '',
        orderTaker: restoredCust.orderTaker || user?.username || user?.name || '',
        deliveryBoy: restoredCust.deliveryBoy || '',
        orderNote: restoredCust.orderNote || ''
      })
      setDiscountMode(d.discount_mode || 'percent')
      setDiscountVal(d.discount_val !== undefined && d.discount_val !== null ? String(d.discount_val) : '')
      setPaymentMethod(d.payment_method || 'Cash')
      setHoldPaymentMethod(d.hold_payment_method || 'Cash')
      setSelectedKhataCustomer(d.selected_khata_customer || null)
      setEditingOrderId(null)

      setSavedOrders(prev => prev.filter(o => o.id !== savedOrder.id))
      setResumingConflictOrder(null)
      setIsSavedOrdersModalOpen(false)
      setIsCartOpen(true)
      toast.success(`Resumed ${d.reference_no || 'saved order'}`)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to resume saved order')
    } finally {
      setResumingOrderId(null)
    }
  }

  const handleSelectSavedOrder = (savedOrder) => {
    if (cart.length > 0) {
      setResumingConflictOrder(savedOrder)
    } else {
      performResumeSavedOrder(savedOrder)
    }
  }

  const handleSaveCurrentAndResume = async () => {
    if (!resumingConflictOrder || savingOrder || resumingOrderId) return
    setSavingOrder(true)
    try {
      await saveCurrentCartToDraft()
      await fetchSavedOrders()
      await performResumeSavedOrder(resumingConflictOrder)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save current cart')
    } finally {
      setSavingOrder(false)
    }
  }

  const handleDeleteSavedOrder = async (e, savedOrder) => {
    e.stopPropagation()
    if (!window.confirm(`Delete ${savedOrder.reference_no}? This cannot be undone.`)) return
    try {
      const res = await axios.delete(`/api/saved-orders/${savedOrder.id}`)
      setSavedOrders(prev => prev.filter(o => o.id !== savedOrder.id))
      toast.success(res.data?.message || 'Saved order deleted')
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to delete saved order')
    }
  }

  // --- Dine-In Table Management State ---
  const DEFAULT_TABLES = [
    { id: 't-1', name: 'Table 1', capacity: 4, floor: 'Main Hall', orderIndex: 1 },
    { id: 't-2', name: 'Table 2', capacity: 4, floor: 'Main Hall', orderIndex: 2 },
    { id: 't-3', name: 'Table 3', capacity: 2, floor: 'Main Hall', orderIndex: 3 },
    { id: 't-4', name: 'Table 4', capacity: 6, floor: 'Main Hall', orderIndex: 4 },
    { id: 't-5', name: 'Table 5', capacity: 4, floor: 'Main Hall', orderIndex: 5 },
    { id: 't-6', name: 'Table 6', capacity: 4, floor: 'Main Hall', orderIndex: 6 },
    { id: 't-7', name: 'Table 7', capacity: 8, floor: 'Family Section', orderIndex: 7 },
    { id: 't-8', name: 'Table 8', capacity: 2, floor: 'Main Hall', orderIndex: 8 },
    { id: 't-9', name: 'Table 9', capacity: 4, floor: 'Main Hall', orderIndex: 9 },
    { id: 't-10', name: 'Table 10', capacity: 6, floor: 'Family Section', orderIndex: 10 }
  ];

  const [tables, setTables] = useState(() => {
    try {
      const saved = localStorage.getItem('restaurant_tables');
      return saved ? JSON.parse(saved) : DEFAULT_TABLES;
    } catch {
      return DEFAULT_TABLES;
    }
  });

  const [tableSelectionEnabled, setTableSelectionEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('table_selection_settings');
      return saved ? JSON.parse(saved).enabled !== false : true;
    } catch {
      return true;
    }
  });
  const [showMenuImages, setShowMenuImages] = useState(() => {
    try {
      const saved = localStorage.getItem('show_menu_images');
      return saved ? JSON.parse(saved).enabled !== false : true;
    } catch {
      return true;
    }
  });

  const [showTableSelection, setShowTableSelection] = useState(() => {
    try {
      const savedSettings = localStorage.getItem('table_selection_settings');
      const isEnabled = savedSettings ? JSON.parse(savedSettings).enabled !== false : true;
      return isEnabled && customerInfo.orderType === 'Dine-in' && !customerInfo.tableNumber;
    } catch {
      return false;
    }
  });

  const [currentTime, setCurrentTime] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const getElapsedTimeString = (createdAt) => {
    if (!createdAt) return '';
    const start = new Date(createdAt).getTime();
    if (isNaN(start)) return '';
    const elapsedMinutes = Math.max(0, Math.floor((currentTime - start) / 60000));
    const hours = Math.floor(elapsedMinutes / 60);
    const mins = elapsedMinutes % 60;
    if (hours > 0) {
      if (mins === 0) return `Running for ${hours} hour${hours > 1 ? 's' : ''}`;
      return `Running for ${hours} hour${hours > 1 ? 's' : ''} ${mins} minute${mins > 1 ? 's' : ''}`;
    }
    return `Running for ${elapsedMinutes} minute${elapsedMinutes !== 1 ? 's' : ''}`;
  };

  // Table Management State
  const [showTableManageModal, setShowTableManageModal] = useState(false);
  const [manageList, setManageList] = useState([]);
  const [draggedManageIdx, setDraggedManageIdx] = useState(null);
  const [editingTableId, setEditingTableId] = useState(null);
  const [editTableForm, setEditTableForm] = useState({ name: '', capacity: 4, floor: 'Main Hall' });
  const [showNewTableForm, setShowNewTableForm] = useState(false);
  const [newTableForm, setNewTableForm] = useState({ name: '', capacity: 4, floor: 'Main Hall' });

  const openTableManager = () => {
    setManageList([...tables].sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0)));
    setShowNewTableForm(false);
    setEditingTableId(null);
    setShowTableManageModal(true);
  };

  const handleMoveManageItem = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= manageList.length) return;
    const updated = [...manageList];
    const [moved] = updated.splice(fromIdx, 1);
    updated.splice(toIdx, 0, moved);
    setManageList(updated);
  };

  const handleSaveManageInline = (tblId) => {
    if (!editTableForm.name.trim()) return toast.error('Table name is required');
    const updated = manageList.map(t =>
      t.id === tblId ? { ...t, name: editTableForm.name.trim(), capacity: parseInt(editTableForm.capacity, 10) || 4, floor: editTableForm.floor || 'Main Hall' } : t
    );
    setManageList(updated);
    setEditingTableId(null);
    toast.success('Table updated in list');
  };

  const handleDeleteManageItem = (tblId, tblName) => {
    if (window.confirm(`Are you sure you want to delete "${tblName}"?`)) {
      const updated = manageList.filter(t => t.id !== tblId);
      setManageList(updated);
      if (customerInfo.tableNumber === tblName) {
        setCustomerInfo(prev => ({ ...prev, tableNumber: '' }));
      }
      toast.success(`Removed ${tblName}`);
    }
  };

  const handleAddNewTableToManage = (e) => {
    e.preventDefault();
    if (!newTableForm.name.trim()) return toast.error('Table name is required');
    const newTbl = {
      id: 't-' + Date.now(),
      name: newTableForm.name.trim(),
      capacity: parseInt(newTableForm.capacity, 10) || 4,
      floor: newTableForm.floor || 'Main Hall',
      orderIndex: manageList.length + 1
    };
    setManageList(prev => [...prev, newTbl]);
    setNewTableForm({ name: '', capacity: 4, floor: 'Main Hall' });
    setShowNewTableForm(false);
    toast.success(`Added ${newTbl.name}`);
  };

  const handleSaveAllTableManager = () => {
    const reordered = manageList.map((t, idx) => ({ ...t, orderIndex: idx + 1 }));
    saveTables(reordered);
    setShowTableManageModal(false);
  };

  const handleTableSelect = (tbl) => {
    const activeOrder = holdOrders.find(
      o => o.order_type === 'Dine-in' && o.table_number === tbl.name
    );

    if (activeOrder) {
      // Reopen active order for this occupied table
      handleEditOrder(activeOrder);
      setCustomerInfo(prev => ({
        ...prev,
        orderType: 'Dine-in',
        tableNumber: tbl.name
      }));
      setShowTableSelection(false);
      toast.success(`Reopened ${tbl.name} (Order #${activeOrder.order_number || activeOrder.slip_number || activeOrder.id})`);
    } else {
      // Select available table
      setCustomerInfo(prev => ({
        ...prev,
        orderType: 'Dine-in',
        tableNumber: tbl.name
      }));
      if (editingOrderId) {
        setEditingOrderId(null);
      }
      setShowTableSelection(false);
      toast.success(`Selected ${tbl.name}`);
    }
  };

  const fetchTableData = useCallback(async () => {
    try {
      const [tRes, sRes, imgRes] = await Promise.all([
        axios.get('/api/settings/restaurant_tables').catch(() => null),
        axios.get('/api/settings/table_selection_settings').catch(() => null),
        axios.get('/api/settings/show_menu_images').catch(() => null)
      ]);
      if (tRes?.data?.value && Array.isArray(tRes.data.value) && tRes.data.value.length > 0) {
        setTables(tRes.data.value);
        localStorage.setItem('restaurant_tables', JSON.stringify(tRes.data.value));
      }
      if (sRes?.data?.value && typeof sRes.data.value.enabled === 'boolean') {
        setTableSelectionEnabled(sRes.data.value.enabled);
        localStorage.setItem('table_selection_settings', JSON.stringify(sRes.data.value));
      }
      if (imgRes?.data?.value && typeof imgRes.data.value.enabled === 'boolean') {
        setShowMenuImages(imgRes.data.value.enabled);
        localStorage.setItem('show_menu_images', JSON.stringify(imgRes.data.value));
      }
    } catch (err) {
      console.warn('Could not fetch table settings from server, using cached', err);
    }
  }, []);

  useEffect(() => {
    fetchTableData();
    const syncImgSetting = () => {
      try {
        const saved = localStorage.getItem('show_menu_images');
        if (saved) setShowMenuImages(JSON.parse(saved).enabled !== false);
      } catch {}
    };
    window.addEventListener('menu_images_settings_updated', syncImgSetting);
    window.addEventListener('app_global_refresh', fetchTableData);
    return () => {
      window.removeEventListener('menu_images_settings_updated', syncImgSetting);
      window.removeEventListener('app_global_refresh', fetchTableData);
    };
  }, [fetchTableData]);

  const saveTables = async (newTables) => {
    setTables(newTables);
    localStorage.setItem('restaurant_tables', JSON.stringify(newTables));
    try {
      await axios.post('/api/settings/restaurant_tables', newTables);
      toast.success('Table configuration saved');
    } catch (err) {
      console.error('Failed to save tables on server:', err);
    }
  };

  const saveTableSettings = async (enabled) => {
    setTableSelectionEnabled(enabled);
    localStorage.setItem('table_selection_settings', JSON.stringify({ enabled }));
    try {
      await axios.post('/api/settings/table_selection_settings', { enabled });
      toast.success(`Table selection interface ${enabled ? 'enabled' : 'disabled'}`);
    } catch (err) {
      console.error('Failed to save table settings on server:', err);
    }
  };

  const handleOrderTypeChange = (type) => {
    setCustomerInfo(prev => ({
      ...prev,
      orderType: type,
      tableNumber: type === 'Dine-in' ? prev.tableNumber : ''
    }));

    if (type === 'Dine-in') {
      if (tableSelectionEnabled && !customerInfo.tableNumber) {
        setShowTableSelection(true);
      }
    } else {
      setShowTableSelection(false);
    }
  };



  const handleCompleteOrder = async (shouldPrint = true) => {
    if (!orderToComplete) return
    if (completePaymentMethod === 'Pending') {
      setOrderToComplete(null)
      setCompleteReceivedAmount('')
      return
    }
    const targetCustId = completePaymentMethod === 'Khata' ? (selectedKhataCustomer?.id || orderToComplete.khata_customer_id) : null
    if (completePaymentMethod === 'Khata' && !targetCustId) {
      toast.error('Please select a registered Khata customer to complete on Khata.')
      return
    }
    setProcessing(true)
    setActiveAction(shouldPrint ? 'complete_print' : 'complete')
    try {
      await axios.patch(`/api/orders/${orderToComplete.id}/pay`, { 
        payment_method: completePaymentMethod,
        khata_customer_id: targetCustId
      })
      toast.success('Order Completed successfully')
      
      // Print thermal slip if requested
      if (isOnline && shouldPrint) {
        printThermalSlip(completePaymentMethod, orderToComplete.id, orderToComplete.order_number || orderToComplete.slip_number, completeReceivedAmount, orderToComplete)
      }

      setOrderToComplete(null)
      setCompleteReceivedAmount('')
      loadHeldOrders()
    } catch (err) {
      toast.error(err.response?.data?.error || err.message)
    } finally {
      setProcessing(false)
      setActiveAction(null)
    }
  }

  const loadHeldOrders = useCallback(() => {
    axios.get('/api/orders', { params: { status: 'Hold', limit: 50 } })
      .then(res => setHoldOrders(res.data))
      .catch(err => console.error('Error fetching hold orders for pos:', err))
  }, [])

  useEffect(() => {
    loadHeldOrders()
    const interval = setInterval(loadHeldOrders, 30000)

    let es = null
    if (typeof window !== 'undefined' && window.electronAPI?.isElectron) {
      const base = window.electronAPI.backendUrl || 'http://127.0.0.1:5000'
      try {
        es = new EventSource(`${base}/api/sync/events`)
        es.addEventListener('sync-pulled', () => {
          loadHeldOrders()
        })
      } catch (_) {}
    }

    return () => {
      clearInterval(interval)
      if (es) es.close()
    }
  }, [loadHeldOrders])

  // Auto-open sections based on holdOrders is removed to prevent forced re-opening

  // Check for edit parameter in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const editId = params.get('edit')
    if (editId) {
      setEditingOrderId(editId)
      // Fetch order details to populate cart
      axios.get(`/api/orders/${editId}`)
        .then(res => {
          const order = res.data
          // Map order items to cart format
          const loadedCart = order.items.map(item => ({
            id: item.item_id,
            cartId: item.cartId || item.item_id.toString(), // We might need to handle size-based cartIds
            name: item.item_name,
            price: parseFloat(item.unit_price),
            qty: item.qty
          }))
          setCart(loadedCart)
          setCustomerInfo({
            name: order.customer_name || '',
            phone: order.customer_phone || '',
            address: order.customer_address || '',
            discount: order.discount || '',
            orderType: order.order_type || 'Dine-in',
            tableNumber: order.table_number || '',
            orderTaker: order.order_taker || '',
            deliveryBoy: order.delivery_boy || '',
            orderNote: order.order_note || ''
          })
          setPaymentMethod(order.status === 'Hold' ? 'Hold' : 'Cash')
        })
        .catch(err => {
          console.error('Error loading order for edit:', err)
          toast.error('Failed to load order for editing')
        })
    }
  }, [])

  const handleEditOrder = (order) => {
    setEditingOrderId(order.id)
    const loadedCart = (order.items || []).map(item => ({
      id: item.item_id,
      cartId: item.cartId || item.item_id.toString(),
      name: item.item_name,
      price: parseFloat(item.unit_price),
      qty: item.qty
    }))
    setCart(loadedCart)
    setCustomerInfo({
      name: order.customer_name || '',
      phone: order.customer_phone || '',
      address: order.customer_address || '',
      discount: order.discount || '',
      orderType: order.order_type || 'Dine-in',
      tableNumber: order.table_number || '',
      orderTaker: order.order_taker || '',
      deliveryBoy: order.delivery_boy || '',
      orderNote: order.order_note || ''
    })
    setPaymentMethod(order.status === 'Hold' ? 'Hold' : 'Cash')
    setIsCartOpen(true) // Open the cart/cart-slider
  }

  // Network status monitoring
  useEffect(() => {
    const online = () => setIsOnline(true)
    const offline = () => setIsOnline(false)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [])

  // Sync pending orders when coming online
  useEffect(() => {
    if (isOnline) {
      syncPendingOrders()
    }
    // Update pending count
    getAllPendingOrders().then(orders => setPendingCount(orders.length))
  }, [isOnline])

  const syncPendingOrders = async () => {
    const orders = await getAllPendingOrders()
    if (orders.length === 0) return

    setSyncing(true)
    let successCount = 0
    for (const order of orders) {
      try {
        await axios.post('/api/orders', order)
        await removePendingOrder(order.client_order_id)
        successCount++
      } catch (err) {
        console.error('Failed to sync order:', order.client_order_id, err)
      }
    }
    if (successCount > 0) {
      toast.success(`Synced ${successCount} offline orders!`)
    }
    setSyncing(false)
    const remaining = await getAllPendingOrders()
    setPendingCount(remaining.length)
  }

  // Filter items locally based on activeCategory and search
  const filteredItems = items.filter(item => {
    const matchesCategory = activeCategory === 'All' || item.category_name === activeCategory || item.category === activeCategory;
    const matchesSearch = !search ||
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      (item.category_name && item.category_name.toLowerCase().includes(search.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  // Cart computations
  const subtotal = cart.reduce((sum, i) => sum + i.price * i.qty, 0)
  const tax = subtotal * TAX_RATE
  const total = subtotal + tax

  // Auto-fill orderTaker if empty
  useEffect(() => {
    if (!customerInfo.orderTaker && (user?.username || user?.name)) {
      setCustomerInfo(prev => ({ ...prev, orderTaker: user?.username || user?.name || '' }))
    }
  }, [user, customerInfo.orderTaker, setCustomerInfo])

  const handleDiscountChange = useCallback((val, mode = discountMode) => {
    let num = parseFloat(val) || 0
    if (num < 0) {
      toast.error('Discount cannot be negative')
      setDiscountVal('')
      setCustomerInfo(prev => ({ ...prev, discount: '' }))
      return
    }

    if (mode === 'percent') {
      if (num > 100) {
        toast.error('Discount percentage cannot exceed 100%')
        num = 100
        val = '100'
      }
      setDiscountVal(val)
      const calculatedAmount = (subtotal * num) / 100
      setCustomerInfo(prev => ({ ...prev, discount: calculatedAmount > 0 ? calculatedAmount.toFixed(2) : '' }))
    } else {
      if (num > subtotal && subtotal > 0) {
        toast.error(`Discount cannot exceed order total (${CURRENCY}${subtotal.toFixed(2)})`)
        num = subtotal
        val = subtotal.toFixed(2)
      }
      setDiscountVal(val)
      setCustomerInfo(prev => ({ ...prev, discount: num > 0 ? num.toFixed(2) : '' }))
    }
  }, [subtotal, discountMode, setCustomerInfo])

  const fetchPosSettings = useCallback(async () => {
    try {
      const res = await axios.get('/api/settings/pos_discount')
      if (res.data?.value) {
        const merged = {
          enableSlipNumber: true,
          nextSlipNumber: '',
          ...res.data.value
        }
        setPosSettings(merged)
        localStorage.setItem('pos_discount_settings', JSON.stringify(merged))
        return merged
      }
    } catch (err) {
      console.error('Error fetching POS settings from server:', err)
    }
    const saved = localStorage.getItem('pos_discount_settings')
    const parsed = saved ? JSON.parse(saved) : null
    if (parsed) setPosSettings(parsed)
    return parsed
  }, [])

  useEffect(() => {
    fetchPosSettings()
    const fetchPrintSettings = async () => {
      try {
        const res = await axios.get('/api/settings/print_slip_settings')
        if (res.data?.value) {
          const merged = { ...DEFAULT_PRINT_SETTINGS, ...res.data.value }
          setPrintSlipSettings(merged)
          localStorage.setItem('print_slip_settings', JSON.stringify(merged))
        }
      } catch (err) {
        console.error('Error fetching print slip settings in POS:', err)
      }
    }
    fetchPrintSettings()
  }, [fetchPosSettings])

  // Handle system-wide auto-discount settings & active Khata customers when opening confirm modal
  useEffect(() => {
    if (confirmModal) {
      fetchKhataCustomers()

      const applySettings = (settings) => {
        if (!settings) return
        if (settings.enableAutoDiscount && settings.defaultDiscountPercent > 0) {
          const pct = settings.defaultDiscountPercent
          const mode = settings.defaultType || 'percent'
          setDiscountMode(mode)
          setDiscountVal(pct.toString())
          if (mode === 'percent') {
            const calcAmt = (subtotal * pct) / 100
            setCustomerInfo(prev => ({ ...prev, discount: calcAmt > 0 ? calcAmt.toFixed(2) : '' }))
          } else {
            setCustomerInfo(prev => ({ ...prev, discount: pct > 0 ? pct.toFixed(2) : '' }))
          }
        } else if (settings.defaultType) {
          setDiscountMode(settings.defaultType)
        }
      }

      fetchPosSettings().then(settings => {
        if (settings) applySettings(settings)
      })
    }
  }, [confirmModal, subtotal, setCustomerInfo, fetchPosSettings])

  useEffect(() => {
    fetchKhataCustomers()
  }, [])

  const fetchKhataCustomers = async () => {
    try {
      const res = await axios.get('/api/khata/active-customers')
      setKhataCustomers(Array.isArray(res.data) ? res.data : [])
    } catch (err) {
      console.error('Failed to load active khata customers:', err)
    }
  }

  const removeKhataDiscount = () => {
    const hadKhata = selectedKhataCustomer != null || calculatedDiscountDetails != null
    setSelectedKhataCustomer(null)
    setKhataCustomerSearch('')
    if (hadKhata) {
      setCalculatedDiscountDetails(null)
      setDiscountMode('percent')
      setDiscountVal('')
      setCustomerInfo(prev => ({
        ...prev,
        name: '',
        phone: '',
        discount: ''
      }))
      toast.info('Khata customer and discount cleared.')
    }
  }

  const handleSelectKhataCustomer = async (cust) => {
    setSelectedKhataCustomer(cust)
    if (!cust) {
      setCalculatedDiscountDetails(null)
      setDiscountMode('percent')
      setDiscountVal('')
      setCustomerInfo(prev => ({ ...prev, name: '', phone: '', discount: '' }))
      toast.info('Khata customer cleared.')
      return
    }

    const rawAddresses = Array.isArray(cust.addresses)
      ? cust.addresses
      : typeof cust.address === 'string'
        ? cust.address.split(/[|\n;]+/)
        : []
    const uniqueAddresses = [...new Set(rawAddresses.map(a => String(a || '').trim()).filter(Boolean))]

    setCustomerInfo(prev => ({
      ...prev,
      name: cust.name,
      phone: cust.phone || '',
      address: uniqueAddresses.length === 1 ? uniqueAddresses[0] : (uniqueAddresses.length === 0 ? (prev.address || '') : prev.address)
    }))

    if (uniqueAddresses.length > 1) {
      setAddressPickerModal({
        customerName: cust.name,
        addresses: uniqueAddresses
      })
    }

    try {
      const payload = {
        customer_id: cust.id,
        items: cart.map(c => ({ id: c.id, name: c.name, qty: c.qty, price: c.price }))
      }
      const res = await axios.post('/api/khata/calculate-discount', payload)
      if (res.data?.success && res.data.totalDiscount > 0) {
        setCalculatedDiscountDetails(res.data)
        setDiscountMode('amount')
        setDiscountVal(res.data.totalDiscount.toString())
        setCustomerInfo(prev => ({ ...prev, discount: res.data.totalDiscount.toString() }))
        toast.success(`Applied ${res.data.overallDiscountType} Discount: -${CURRENCY}${res.data.totalDiscount.toFixed(2)}`)
      } else {
        setCalculatedDiscountDetails(res.data || null)
        setDiscountMode('amount')
        setDiscountVal('0')
        setCustomerInfo(prev => ({ ...prev, discount: '0' }))
      }
    } catch (err) {
      console.error('Error calculating khata customer discount:', err)
    }
  }

  const filteredKhataCustomers = (khataCustomers || []).filter(c => {
    if (!khataCustomerSearch) return true
    const term = khataCustomerSearch.toLowerCase()
    return (c.name && c.name.toLowerCase().includes(term)) || (c.phone && c.phone.includes(term))
  })

  // Keep percentage discount updated if subtotal changes while modal is open (NON-KHATA ONLY)
  useEffect(() => {
    if (confirmModal && !isKhataActive && discountMode === 'percent' && discountVal) {
      const num = parseFloat(discountVal) || 0
      const calculatedAmount = (subtotal * num) / 100
      setCustomerInfo(prev => ({ ...prev, discount: calculatedAmount > 0 ? calculatedAmount.toFixed(2) : '' }))
    }
  }, [subtotal, discountMode, discountVal, confirmModal, isKhataActive, setCustomerInfo])

  const addToCart = useCallback((item, sizeOpt = null) => {
    let cartId = item.id.toString()
    let finalName = item.name
    let finalPrice = parseFloat(item.price)

    if (sizeOpt) {
      cartId = sizeOpt.name === 'Regular' ? item.id.toString() : `${item.id}-${sizeOpt.name}`
      finalName = sizeOpt.name === 'Regular' ? item.name : `${item.name} (${sizeOpt.name})`
      finalPrice = sizeOpt.price
    }

    // 1. Rapid double-click protection (5 seconds window)
    if (duplicateProtectionEnabled) {
      const now = Date.now()
      const lastClick = recentAddClicksRef.current.get(cartId) || 0
      if (now - lastClick < 5000) {
        toast.error(`Please wait. Double-click protection active for "${finalName}".`, { id: `protect-${cartId}` })
        return
      }
      recentAddClicksRef.current.set(cartId, now)
    }

    setIsCartOpen(true)
    setCart(prev => {
      const ex = prev.find(c => c.cartId === cartId)
      if (ex) {
        if (duplicateProtectionEnabled) {
          toast.error(`"${finalName}" is already in the cart. Use +/- to adjust quantity.`, { id: `dup-${cartId}` })
          return prev // Do not automatically increase quantity
        }
        return prev.map(c => c.cartId === cartId ? { ...c, qty: c.qty + 1 } : c)
      }
      return [...prev, { ...item, cartId, name: finalName, price: finalPrice, qty: 1 }]
    })
  }, [duplicateProtectionEnabled])

  const updateQty = (cartId, delta) => {
    setCart(prev => prev
      .map(c => c.cartId === cartId ? { ...c, qty: c.qty + delta } : c)
      .filter(c => c.qty > 0)
    )
  }

  // clearCart is now handled by POSContext

  const handlePayClick = (method = paymentMethod) => {
    if (cart.length === 0) return toast.error('Cart is empty!')
    setPaymentMethod(method)
    setConfirmModal(true)
  }

  const submitOrder = async (method = paymentMethod, shouldPrint = true) => {
    if (cart.length === 0) return

    const effectiveMethod = method === 'Hold' ? holdPaymentMethod : method;
    if (effectiveMethod === 'Khata' && !selectedKhataCustomer) {
      toast.error('Please select a registered Khata customer to confirm order on Khata.')
      setProcessing(false)
      setActiveAction(null)
      return
    }

    const finalDiscount = parseFloat(customerInfo.discount) || 0;
    if (finalDiscount < 0) {
      toast.error('Discount cannot be negative.');
      return;
    }
    if (finalDiscount > subtotal && subtotal > 0) {
      toast.error(`Invalid discount! Discount (${CURRENCY}${finalDiscount.toFixed(2)}) cannot exceed order subtotal (${CURRENCY}${subtotal.toFixed(2)}).`);
      return;
    }
    const finalTotal = total - finalDiscount;
    if (finalTotal < 0) {
      toast.error('Payable total cannot be negative.');
      return;
    }

    setProcessing(true)
    setActiveAction(shouldPrint ? 'place_print' : 'place')

    try {
      const orderData = {
        items: cart.map(c => ({ id: c.id, name: c.name, qty: c.qty, price: c.price })),
        subtotal: parseFloat(subtotal.toFixed(2)),
        tax: parseFloat(tax.toFixed(2)),
        grand_total: parseFloat(finalTotal.toFixed(2)),
        payment_method: method === 'Hold' ? holdPaymentMethod : method,
        status: method === 'Hold' ? 'Hold' : 'Completed',
        customer_name: customerInfo.name,
        customer_phone: customerInfo.phone,
        customer_address: customerInfo.address,
        discount: finalDiscount,
        client_order_id: crypto.randomUUID(),
        order_type: customerInfo.orderType,
        table_number: customerInfo.tableNumber,
        order_taker: customerInfo.orderTaker,
        delivery_boy: customerInfo.deliveryBoy,
        order_note: customerInfo.orderNote,
        khata_customer_id: selectedKhataCustomer ? selectedKhataCustomer.id : null,
        discount_details: calculatedDiscountDetails
      }

      let res;
      let queuedInBrowser = false;
      const isElectronApp = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);

      if (editingOrderId) {
        res = await axios.put(`/api/orders/${editingOrderId}`, orderData)
      } else if (!isOnline && !isElectronApp) {
        // Web browser without network -> queue locally in IndexedDB
        await savePendingOrder(orderData)
        setPendingCount(prev => prev + 1)
        queuedInBrowser = true
        toast.success('Order placed successfully! Sync pending — order will sync when internet is restored.', { duration: 4500 })
        if (shouldPrint) {
          printThermalSlip(method, 'OFFLINE-' + orderData.client_order_id.slice(0, 8), '-', receivedAmount)
        }
      } else {
        try {
          res = await axios.post('/api/orders', orderData)
        } catch (netErr) {
          // ONLY save to browser queue if it's a real network error (no server response)
          if (!netErr.response) {
            console.error('Network error during order submission, queueing locally:', netErr)
            await savePendingOrder(orderData)
            setPendingCount(prev => prev + 1)
            queuedInBrowser = true
            toast.success('Order placed successfully! Sync pending — order will sync when internet is restored.', { duration: 4500 })
            if (shouldPrint) {
              printThermalSlip(method, 'OFFLINE-' + orderData.client_order_id.slice(0, 8), '-', receivedAmount)
            }
          } else {
            throw netErr
          }
        }
      }

      const orderId = res?.data?.order?.id || editingOrderId || 'N/A'
      const slipNumber = res?.data?.order?.order_number || res?.data?.order?.slip_number || '-'
      if (!queuedInBrowser && res?.data) {
        const { appMode, synced, syncPending } = res.data;
        if (appMode === 'desktop_only') {
          toast.success('Order placed successfully!', { duration: 3000 });
        } else if (syncPending || synced === false) {
          toast.success('Order placed successfully! Sync pending — order will sync when internet is restored.', { duration: 4500 });
        } else {
          toast.success('Order placed successfully!', { duration: 3000 });
        }
        if (shouldPrint) {
          printThermalSlip(method, orderId, slipNumber, receivedAmount)
        }
      }

      // Cleanup
      setCart([])
      setEditingOrderId(null)
      setIsCartOpen(false)
      window.history.replaceState({}, '', '/pos')
      setPaymentMethod('Cash')
      setSelectedKhataCustomer(null)
      setKhataCustomerSearch('')
      setCalculatedDiscountDetails(null)
      setConfirmModal(false)
      setDiscountVal('')
      setReceivedAmount('')
      setCustomerInfo({ name: '', phone: '', address: '', discount: '', orderType: 'Dine-in', tableNumber: '', orderTaker: user?.username || user?.name || '', deliveryBoy: '', orderNote: '' })
      
      if (customerInfo.orderType === 'Takeaway') setIsTakeawayOpen(true)
      if (customerInfo.orderType === 'Delivery') setIsDeliveryOpen(true)

      // Instantly load new orders
      loadHeldOrders()
      window.dispatchEvent(new Event('order_placed'))
    } catch (err) {
      if (isOnline) {
        console.error('Order failed:', err)
        toast.error('Order error: ' + (err?.response?.data?.error || err.message || 'Please try again'))
      } else {
        // Silently handle if we already saved offline
      }
    } finally {
      setProcessing(false)
      setActiveAction(null)
    }
  }

  const printThermalSlip = (method, orderId, slipNumber, cashPaid = receivedAmount, customOrderData = null) => {
    const now2 = customOrderData?.created_at ? new Date(customOrderData.created_at) : new Date()
    const paymentLabel = method === 'Hold' ? `Hold (${holdPaymentMethod})` : method;
    const paidNum = parseFloat(cashPaid) || 0;

    const itemsList = customOrderData?.items || cart;
    const subTotalVal = customOrderData ? parseFloat(customOrderData.subtotal || 0) : subtotal;
    const discountValAmt = customOrderData ? parseFloat(customOrderData.discount || 0) : (parseFloat(customerInfo.discount) || 0);
    const totalVal = customOrderData ? parseFloat(customOrderData.grand_total || 0) : (total - discountValAmt);

    const custName = customOrderData ? customOrderData.customer_name : customerInfo.name;
    const custPhone = customOrderData ? customOrderData.customer_phone : customerInfo.phone;
    const custAddress = customOrderData ? customOrderData.customer_address : customerInfo.address;
    const custOrderTaker = customOrderData ? customOrderData.order_taker : customerInfo.orderTaker;
    const custDeliveryBoy = customOrderData ? customOrderData.delivery_boy : customerInfo.deliveryBoy;
    const custOrderNote = customOrderData ? customOrderData.order_note : customerInfo.orderNote;
    const custOrderType = customOrderData ? customOrderData.order_type : customerInfo.orderType;
    const custTableNumber = customOrderData ? customOrderData.table_number : customerInfo.tableNumber;

    const changeNum = Math.max(0, paidNum - totalVal);

    let discountBreakdownHtml = '';
    const details = customOrderData?.discount_details || calculatedDiscountDetails;
    if (details?.appliedRules && details.appliedRules.length > 0) {
      discountBreakdownHtml = `
        <div class="divider"></div>
        <div style="font-size: 10px; font-weight: 700; text-align: left; margin: 2px 0; text-transform: uppercase; letter-spacing: 0.5px;">APPLIED DISCOUNTS (${details.overallDiscountType || 'Khata'})</div>
        ${details.appliedRules.map(r => `
          <div class="discount-rule-row">
            <span style="font-weight: 400; color: #222;">${r.description}</span>
            <span style="font-weight: 600;">${r.discountType === 'percent' ? `${r.rateFormatted} (-${CURRENCY}${parseFloat(r.totalAmount || 0).toFixed(2)})` : `-${CURRENCY}${parseFloat(r.totalAmount || 0).toFixed(2)}`}</span>
          </div>
        `).join('')}
        <div class="total-row" style="font-weight: 700; border-top: 1px dotted #000; padding-top: 2px; margin-top: 2px;">
          <span>Total Discount</span>
          <span style="font-weight: 700;">-${CURRENCY}${discountValAmt.toFixed(2)}</span>
        </div>
      `;
    } else if (discountValAmt > 0) {
      discountBreakdownHtml = `
        <div class="total-row"><span>Discount ${subTotalVal > 0 ? `(${parseFloat(((discountValAmt / subTotalVal) * 100).toFixed(2))}%)` : ''}</span><span>-${CURRENCY}${discountValAmt.toFixed(2)}</span></div>
      `;
    }

    const itemRows = itemsList.map((item, index) => `
      <div class="item-row">
        <span class="col-name">${index + 1}. ${item.name || item.item_name}</span>
        <span class="col-qty">${item.qty}</span>
        <span class="col-price">${CURRENCY}${parseFloat((item.price || item.unit_price) * item.qty).toFixed(2)}</span>
      </div>`).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${BRAND_NAME} Receipt</title>
  <style>
    /* 80mm thermal roll standard (~72mm printable width) */
    @page {
      size: 80mm auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    html, body {
      width: 100%;
      max-width: 100%;
      margin: 0;
      padding: 0;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, Tahoma, sans-serif;
      font-size: 12px;
      font-weight: 400;
      line-height: 1.35;
      color: #000;
      margin: 0;
      padding: 0;
    }
    .slip-container {
      width: 65mm;
      max-width: 65mm;
      box-sizing: border-box;
      margin: 0;
      padding: 2px 2mm 10px 1mm;
      overflow: hidden;
    }
    .center {
      text-align: center;
    }
    .restaurant-name {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.5px;
      margin-bottom: 2px;
      text-transform: uppercase;
    }
    .tagline {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 2px;
    }
    .sub {
      font-size: 11px;
      font-weight: 500;
      color: #000;
      margin-bottom: 2px;
    }
    .order-title {
      margin: 4px 0 2px 0;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.5px;
    }
    .table-title {
      font-size: 15px;
      font-weight: 700;
      margin-bottom: 2px;
    }
    .order-type-badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      margin: 2px 0;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .divider {
      border-top: 1px dashed #000;
      margin: 5px 0;
    }
    .dotted {
      border-top: 1px dotted #444;
      margin: 5px 0;
    }
    .meta-section {
      text-align: left;
      font-size: 11px;
      line-height: 1.4;
      padding: 2px 0;
    }
    .meta-line {
      margin: 1.5px 0;
      text-align: left;
    }
    .meta-line strong {
      font-weight: 600;
      color: #000;
      margin-right: 4px;
    }
    .meta-line span {
      font-weight: 500;
      color: #000;
    }
    /* Items Table */
    .table-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 3px 0;
      font-size: 11px;
      font-weight: 700;
      border-bottom: 1px dotted #000;
      margin-bottom: 3px;
      text-transform: uppercase;
    }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      padding: 2.5px 0;
      font-size: 12px;
      width: 100%;
    }
    .col-name {
      flex: 1 1 auto;
      text-align: left;
      padding-right: 4px;
      word-break: break-word;
      font-weight: 400;
      line-height: 1.3;
    }
    .col-qty {
      width: 26px;
      flex: 0 0 26px;
      text-align: center;
      font-weight: 600;
    }
    .col-price {
      width: 62px;
      flex: 0 0 62px;
      text-align: right;
      font-weight: 500;
      color: #000;
      white-space: nowrap;
    }
    /* Totals */
    .total-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 2px 0;
      font-size: 12px;
      font-weight: 400;
    }
    .total-row span:last-child {
      font-weight: 600;
      text-align: right;
      white-space: nowrap;
    }
    .total-row.grand {
      font-size: 14px;
      font-weight: 700;
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 3px 0;
      margin: 4px 0;
    }
    .total-row.grand span:first-child {
      font-weight: 700;
    }
    .total-row.grand span:last-child {
      font-weight: 700;
      font-size: 15px;
    }
    .discount-rule-row {
      display: flex;
      justify-content: space-between;
      padding: 1.5px 0;
      font-size: 11px;
    }
    .footer {
      margin-top: 10px;
      font-size: 11px;
      font-weight: 500;
      color: #000;
      line-height: 1.4;
    }
    .footer p {
      color: #000;
      font-weight: 500;
    }
  </style>
</head>
<body>
<div class="slip-container">
  <div class="center">
    ${printSlipSettings?.show_logo !== false ? `<img src="${logo}" style="width: 48%; max-height: 80px; object-fit: contain; margin: 0 auto 3px auto; display: block;" />` : ''}
    ${printSlipSettings?.show_name_top !== false ? `<div class="restaurant-name">${printSlipSettings?.restaurant_name || BRAND_NAME}</div>` : ''}
    ${printSlipSettings?.show_tagline && printSlipSettings?.restaurant_tagline ? `<div class="tagline">${printSlipSettings.restaurant_tagline}</div>` : ''}
    ${printSlipSettings?.show_opening_time && printSlipSettings?.opening_time ? `<p class="sub">Open: ${printSlipSettings.opening_time}</p>` : ''}
    ${printSlipSettings?.show_address_top && printSlipSettings?.restaurant_address ? `<p class="sub">${printSlipSettings.restaurant_address}</p>` : ''}
    ${posSettings?.enableSlipNumber !== false ? `
    <div class="order-title">
      Order #${slipNumber && slipNumber !== '-' ? slipNumber : orderId}
    </div>
    ` : ''}
    ${custOrderType === 'Dine-in' && custTableNumber ? `<div class="table-title">Table: ${custTableNumber}</div>` : ''}
    <p class="sub">${now2.toLocaleDateString()} ${now2.toLocaleTimeString()}</p>
    <div class="order-type-badge">
      ${custOrderType}
    </div>
  </div>
  ${custName || custPhone || custAddress || custOrderTaker || custDeliveryBoy || custOrderNote ? `
  <div class="divider"></div>
  <div class="meta-section">
    ${custName ? `<div class="meta-line"><strong>Customer:</strong> <span>${custName}</span></div>` : ''}
    ${custPhone ? `<div class="meta-line"><strong>Phone:</strong> <span>${custPhone}</span></div>` : ''}
    ${custAddress ? `<div class="meta-line"><strong>Address:</strong> <span>${custAddress}</span></div>` : ''}
    ${custOrderTaker ? `<div class="meta-line"><strong>Order Taker:</strong> <span>${custOrderTaker}</span></div>` : ''}
    ${custDeliveryBoy ? `<div class="meta-line"><strong>Delivery Boy:</strong> <span>${custDeliveryBoy}</span></div>` : ''}
    ${custOrderNote ? `<div class="meta-line"><strong>Notes:</strong> <span>${custOrderNote}</span></div>` : ''}
  </div>
  ` : ''}
  <div class="divider"></div>
  <div class="table-header">
    <span class="col-name">Item</span>
    <span class="col-qty">QTY</span>
    <span class="col-price">Amount</span>
  </div>
  ${itemRows}
  <div class="divider"></div>
  <div class="total-row"><span>Total Items</span><span>${itemsList.reduce((s, c) => s + c.qty, 0)}</span></div>
  <div class="total-row"><span>Subtotal</span><span>${CURRENCY}${subTotalVal.toFixed(2)}</span></div>
  ${discountBreakdownHtml}
  <div class="total-row grand"><span>TOTAL</span><span>${CURRENCY}${totalVal.toFixed(2)}</span></div>
  <div class="total-row"><span>Payment</span><span>${paymentLabel}</span></div>
  ${paidNum > 0 ? `
  <div class="total-row"><span>Cash Received</span><span>${CURRENCY}${paidNum.toFixed(2)}</span></div>
  <div class="total-row"><span>Change Return</span><span>${CURRENCY}${changeNum.toFixed(2)}</span></div>
  ` : ''}
  <div class="dotted"></div>
  <div class="center footer">
    <p>Thank you for your order!</p>
    <p>Come back soon 🍕</p>
    ${printSlipSettings?.show_name_bottom !== false && printSlipSettings?.restaurant_name ? `<p style="margin-top: 4px; font-weight: 700;">${printSlipSettings.restaurant_name}</p>` : ''}
    ${printSlipSettings?.show_address_bottom && printSlipSettings?.restaurant_address ? `<p class="sub">${printSlipSettings.restaurant_address}</p>` : ''}
    ${printSlipSettings?.show_contact_number && printSlipSettings?.restaurant_phone ? `<p class="sub">Tel: ${printSlipSettings.restaurant_phone}</p>` : ''}
    ${printSlipSettings?.show_additional_contact && printSlipSettings?.additional_contact ? `<p class="sub">Mobile: ${printSlipSettings.additional_contact}</p>` : ''}
    ${(printSlipSettings?.show_company_website || printSlipSettings?.show_company_phone) ? `
      <div style="margin-top: 8px; padding-top: 4px; border-top: 1px dotted #000; font-size: 10px; color: #000; font-weight: 500;">
        ${printSlipSettings.show_company_website && printSlipSettings.company_website ? `<div>Powered by: ${printSlipSettings.company_website}</div>` : ''}
        ${printSlipSettings.show_company_phone && printSlipSettings.company_phone ? `<div>Support: ${printSlipSettings.company_phone}</div>` : ''}
      </div>
    ` : ''}
  </div>
</div>
</body>
</html>`

    // Check printer connection mode
    let printerCfg = { printer_type: 'usb' }
    try {
      const savedP = localStorage.getItem('printer_settings')
      if (savedP) printerCfg = JSON.parse(savedP)
    } catch (e) {}

    const triggerIframePrint = () => {
      if (typeof window !== 'undefined' && window.electronAPI?.printSilent) {
        window.electronAPI.printSilent({ html, silent: true }).catch(err => {
          console.warn('Electron silent print failed:', err);
        });
        return;
      }
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = 'none';
      document.body.appendChild(iframe);

      try {
        const doc = iframe.contentWindow.document;
        doc.open();
        doc.write(html);
        doc.close();

        setTimeout(() => {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          }, 1000);
        }, 500);
      } catch (err) {
        console.warn('Iframe printing failed:', err);
        toast.error('Printing failed! Please check browser settings.', { duration: 4000 });
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }
    };

    if (printerCfg.printer_type === 'network' && printerCfg.printer_ip) {
      const rawLines = []
      const center = (str) => ' '.repeat(Math.max(0, Math.floor((32 - str.length) / 2))) + str
      const row = (l, r) => l + ' '.repeat(Math.max(1, 32 - l.length - r.length)) + r

      if (printSlipSettings?.show_name_top !== false) rawLines.push(center(printSlipSettings?.restaurant_name || BRAND_NAME))
      if (printSlipSettings?.show_tagline && printSlipSettings?.restaurant_tagline) rawLines.push(center(printSlipSettings.restaurant_tagline))
      if (printSlipSettings?.show_opening_time && printSlipSettings?.opening_time) rawLines.push(center('Open: ' + printSlipSettings.opening_time))
      if (printSlipSettings?.show_address_top && printSlipSettings?.restaurant_address) rawLines.push(center(printSlipSettings.restaurant_address))
      rawLines.push('-'.repeat(32))
      rawLines.push(row('Order #' + (slipNumber && slipNumber !== '-' ? slipNumber : orderId), custOrderType || ''))
      if (custTableNumber) rawLines.push('Table: ' + custTableNumber)
      rawLines.push(now2.toLocaleDateString() + ' ' + now2.toLocaleTimeString())
      if (custName) rawLines.push('Customer: ' + custName)
      if (custPhone) rawLines.push('Phone: ' + custPhone)
      rawLines.push('-'.repeat(32))
      rawLines.push(row('Item', 'Qty   Amount'))
      rawLines.push('-'.repeat(32))
      itemsList.forEach((it, idx) => {
        const iName = `${idx + 1}. ${it.name || it.item_name}`.slice(0, 18)
        const iAmt = `${it.qty}  ${parseFloat((it.price || it.unit_price) * it.qty).toFixed(0)}`
        rawLines.push(row(iName, iAmt))
      })
      rawLines.push('-'.repeat(32))
      rawLines.push(row('Subtotal:', CURRENCY + subTotalVal.toFixed(2)))
      if (discountValAmt > 0) rawLines.push(row('Discount:', '-' + CURRENCY + discountValAmt.toFixed(2)))
      rawLines.push(row('TOTAL:', CURRENCY + totalVal.toFixed(2)))
      rawLines.push(row('Payment:', paymentLabel))
      rawLines.push('-'.repeat(32))
      rawLines.push(center('Thank you for your order!'))
      if (printSlipSettings?.show_name_bottom !== false && printSlipSettings?.restaurant_name) rawLines.push(center(printSlipSettings.restaurant_name))
      if (printSlipSettings?.show_contact_number && printSlipSettings?.restaurant_phone) rawLines.push(center('Tel: ' + printSlipSettings.restaurant_phone))
      if (printSlipSettings?.show_company_website && printSlipSettings?.company_website) rawLines.push(center(printSlipSettings.company_website))

      axios.post('/api/settings/print/network', {
        ip: printerCfg.printer_ip,
        port: printerCfg.printer_port || 9100,
        text: rawLines.join('\n')
      }).then(() => {
        toast.success(`Slip printed via Network Printer (${printerCfg.printer_ip})`)
      }).catch(err => {
        console.warn('Network printing failed, falling back to USB/local print:', err)
        toast.error(`Network printer (${printerCfg.printer_ip}) unreachable. Falling back to USB print.`)
        triggerIframePrint()
      })
    } else {
      triggerIframePrint();
    }
  }

  // Keyboard shortcuts
  useEffect(() => {
    const handler = e => {
      if (e.key === 'Enter') {
        if (confirmModal && !e.target.matches('textarea')) {
          e.preventDefault()
          submitOrder()
        } else if (!confirmModal && !e.target.matches('input,textarea,select')) {
          e.preventDefault()
          handlePayClick('Hold')
        }
      }
      if (e.key === 'Escape') {
        if (confirmModal) setConfirmModal(false)
        else clearCart()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }) // Runs after every render to ensure closures (submitOrder/state) are always perfectly fresh

  const now = new Date()

  return (
    <>
      <div className="pos-layout">
        {/* Left: Products */}
        <div className="pos-left" style={{ position: 'relative', overflow: 'hidden' }}>
          {/* Category Tabs */}
          <div className="category-tabs">
            <button
              className={`cat-tab${activeCategory === 'All' ? ' active' : ''}`}
              onClick={() => setActiveCategory('All')}
            >All</button>
            {categories.map(cat => (
              <button
                key={cat.id}
                className={`cat-tab${activeCategory === cat.name ? ' active' : ''}`}
                onClick={() => setActiveCategory(cat.name)}
              >{cat.name}</button>
            ))}
          </div>

          {/* Top Controls Bar: Search & Back on LEFT, Table Controls & Order Modes on RIGHT */}
          <div className="pos-top-controls-bar">
            {/* LEFT SIDE: Back Arrow/Button + Search Bar */}
            <div className="top-controls-left">
              {/* If in Takeaway or Delivery: Back-arrow icon beside search bar to return to Dine-In table selection */}
              {customerInfo.orderType !== 'Dine-in' ? (
                <button
                  type="button"
                  className="btn-back-arrow"
                  onClick={() => {
                    handleOrderTypeChange('Dine-in');
                    setShowTableSelection(true);
                  }}
                  title="Back to Dine-In / Tables"
                >
                  <ArrowLeft size={16} />
                </button>
              ) : (
                /* If in Dine-In and viewing Menu Items: Back to Tables button */
                !showTableSelection && tableSelectionEnabled && (
                  <button
                    type="button"
                    className="btn-back-tables"
                    onClick={() => setShowTableSelection(true)}
                    title="Return to Table Selection"
                  >
                    <ArrowLeft size={14} />
                    <span>Tables {customerInfo.tableNumber ? `(${customerInfo.tableNumber})` : ''}</span>
                  </button>
                )
              )}

              {/* Search Bar on the Left Side - Completely hidden during table selection mode */}
              {(!showTableSelection || customerInfo.orderType !== 'Dine-in' || !tableSelectionEnabled) && (
                <div className="compact-search-box">
                  <Search className="si" size={15} style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    placeholder="Search menu items..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="clear-search-btn"
                      onClick={() => setSearch('')}
                    >
                      ✕
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT SIDE: Table Selection Controls & Order Modes */}
            <div className="top-controls-right">
              {/* Existing Table Selection Controls on the Right Side */}
              {showTableSelection && customerInfo.orderType === 'Dine-in' && tableSelectionEnabled && (
                <div className="table-selection-controls-inline">
                  <div className="table-summary-text">
                    <span className="dot-available">●</span> {tables.filter(tbl => !holdOrders.some(o => o.order_type === 'Dine-in' && o.table_number === tbl.name)).length} Available
                    <span style={{ margin: '0 4px', opacity: 0.4 }}>|</span>
                    <span className="dot-occupied">●</span> {tables.filter(tbl => holdOrders.some(o => o.order_type === 'Dine-in' && o.table_number === tbl.name)).length} Booked
                  </div>

                  {customerInfo.tableNumber && (
                    <button
                      type="button"
                      className="btn-return-menu"
                      onClick={() => setShowTableSelection(false)}
                      title="Return to Menu"
                    >
                      Menu ({customerInfo.tableNumber}) →
                    </button>
                  )}

                  {/* Three-Dot Menu (⋮) for Table Management */}
                  <button
                    type="button"
                    className="btn-table-menu-icon"
                    onClick={openTableManager}
                    title="Table Management"
                  >
                    <MoreVertical size={16} />
                  </button>
                </div>
              )}

              {/* Dine-In, Takeaway, and Delivery Radio Options on the Right Side */}
              <div className="compact-order-type-group">
                {[
                  { id: 'Dine-in', label: 'Dine-In' },
                  { id: 'Takeaway', label: 'Takeaway' },
                  { id: 'Delivery', label: 'Delivery' }
                ].map(t => {
                  const isSelected = customerInfo.orderType === t.id;
                  return (
                    <label
                      key={t.id}
                      className={`compact-order-chip ${isSelected ? 'active' : ''}`}
                      onClick={() => handleOrderTypeChange(t.id)}
                    >
                      <input
                        type="radio"
                        name="posCompactOrderType"
                        value={t.id}
                        checked={isSelected}
                        onChange={() => handleOrderTypeChange(t.id)}
                      />
                      <span>{t.label}</span>
                    </label>
                  );
                })}
              </div>

              {/* Mobile / Category Menu Button when viewing menu */}
              {(!showTableSelection || customerInfo.orderType !== 'Dine-in') && (
                <div className="mobile-menu-wrapper" style={{ position: 'relative' }}>
                  <button 
                    className="btn btn-secondary btn-icon" 
                    onClick={() => setShowMobileMenu(!showMobileMenu)}
                    style={{ width: 32, height: 32, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <MoreVertical size={16} />
                  </button>
                  {showMobileMenu && (
                    <div className="notif-dropdown" style={{ right: 0, top: '100%', width: 200, zIndex: 1000, position: 'absolute' }}>
                      <button className="dropdown-item" onClick={() => { setShowAddCategory(true); setShowMobileMenu(false); }}>
                        <span style={{ color: 'var(--red)', fontWeight: 'bold' }}>+ New Type</span>
                      </button>
                      <button className="dropdown-item" onClick={() => { setShowManageCategories(true); setShowMobileMenu(false); }}>
                        Manage Categories
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {showTableSelection && customerInfo.orderType === 'Dine-in' && tableSelectionEnabled ? (
            /* Dine-In Table Selection Section (Clean Grid, Minimal, No Seat Count) */
            <div className="table-selection-container">
              <div className="table-grid">
                {[...tables]
                  .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
                  .map(tbl => {
                    const isSelected = customerInfo.tableNumber === tbl.name;
                    const activeOrder = holdOrders.find(o => o.order_type === 'Dine-in' && o.table_number === tbl.name);
                    const isOccupied = !!activeOrder;

                    return (
                      <div
                        key={tbl.id}
                        className={`table-card ${isOccupied ? 'occupied-card' : 'available-card'} ${isSelected ? 'current-selected' : ''}`}
                        onClick={() => handleTableSelect(tbl)}
                        title={isOccupied ? `Click to reopen active Order #${activeOrder.slip_number || activeOrder.id}` : `Click to select ${tbl.name}`}
                      >
                        <div className="table-card-title">{tbl.name}</div>

                        {isOccupied ? (
                          <>
                            <div className="table-booked-pill">Booked</div>
                            <div className="table-elapsed-time">
                              {getElapsedTimeString(activeOrder.created_at)}
                            </div>
                          </>
                        ) : (
                          <div className="table-card-status-available">
                            Available
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          ) : (
            <>

              {/* Product grid */}
              <div className={`product-grid ${!showMenuImages ? 'product-grid--no-images' : ''}`}>
                {!loading && filteredItems.filter(i => i.status === 'Active').length === 0 && (
                  <div style={{ gridColumn: '1 / -1', padding: '60px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    <Search size={48} style={{ marginBottom: 16, opacity: 0.2 }} />
                    <p style={{ fontSize: 16, fontWeight: 600 }}>No products found</p>
                    <p style={{ fontSize: 13 }}>Try a different category or search term</p>
                  </div>
                )}
                {loading
                  ? Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="skeleton" style={{ height: 260, borderRadius: 12 }} />
                  ))
                  : filteredItems.filter(i => i.status === 'Active').map(item => {
                    let sizeOptionsParsed = (item.size_options || []).map(s => parseSizeOpt(s, item.price));
                    if (sizeOptionsParsed.length === 0) {
                      sizeOptionsParsed = [{ name: 'Regular', price: parseFloat(item.price) || 0 }];
                    }

                    const smallOpt = sizeOptionsParsed.find(x => x.name.toUpperCase() === 'S');
                    const displayPrice = smallOpt 
                      ? smallOpt.price 
                      : Math.min(...sizeOptionsParsed.map(x => x.price));

                    const handleItemCardClick = () => {
                      if (sizeOptionsParsed.length > 1) {
                        // Multi-size item: Always open size selection modal
                        setSizeModalItem({ ...item, sizeOptionsParsed });
                        setSizeModalSelected(sizeOptionsParsed[0].name);
                      } else {
                        // Single-size item: Check developer setting
                        const singleOpt = sizeOptionsParsed[0] || { name: 'Regular', price: parseFloat(item.price) || 0 };
                        if (singleItemClickBehavior === 'ask') {
                          setSizeModalItem({ ...item, sizeOptionsParsed });
                          setSizeModalSelected(singleOpt.name);
                        } else {
                          // Direct Add to Cart
                          addToCart(item, singleOpt);
                        }
                      }
                    };

                    const hasImage = showMenuImages && Boolean(item.image_url);
                    return (
                      <div
                        key={item.id}
                        className={`product-card ${hasImage ? 'product-card--with-img' : 'product-card--no-img'}`}
                        title={item.name}
                        onClick={handleItemCardClick}
                      >
                        {hasImage && (
                          <img
                            src={resolveProductImage(item.image_url)}
                            alt={item.name}
                            onError={e => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='90' viewBox='0 0 120 90'><rect width='120' height='90' fill='%23f1f5f9'/><text x='50%' y='52%' dominant-baseline='middle' text-anchor='middle' fill='%2394a3b8' font-family='sans-serif' font-size='11'>No Image</text></svg>";
                            }}
                          />
                        )}
                        <div className="product-card-info">
                          <h4>{item.name}</h4>
                          {sizeOptionsParsed.length > 0 && (
                            <div style={{ display: 'flex', gap: 3, marginBottom: 4, flexWrap: 'wrap' }}>
                              {sizeOptionsParsed.map(sz => (
                                <span
                                  key={sz.name}
                                  style={{
                                    fontSize: 9.5,
                                    background: 'var(--surface-2)',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    color: 'var(--text-secondary)',
                                    fontWeight: 600,
                                  }}
                                >
                                  {sz.name}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="product-card-bottom">
                            <span className="product-price">
                              {item.size_options && item.size_options.length > 0 && (
                                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>From </span>
                              )}
                              {CURRENCY}{displayPrice.toFixed(2)}
                            </span>
                            <button className="add-btn">+</button>
                          </div>
                        </div>
                      </div>
                    )
                  })
                }
              </div>
            </>
          )}
        </div>

        {/* Right: Cart & Punching Orders */}
        <div className="pos-right">
          
          {/* Always visible Punching Orders Background */}
          <div className="pos-punching-orders" style={{ overflowY: 'auto' }}>
            <div className="punching-section dine-in" style={{ flexShrink: 0 }}>
              <h3><CheckCircle2 size={18}/> Dine-in Orders
                {holdOrders.filter(o => o.order_type === 'Dine-in').length > 0 && 
                  <span style={{fontSize: 12, background: 'var(--red)', color: 'white', padding: '2px 8px', borderRadius: 10, marginLeft: 'auto', marginRight: 45}}>{holdOrders.filter(o => o.order_type === 'Dine-in').length} Orders</span>
                }
              </h3>
              <div className="punching-orders-list">
                {holdOrders.filter(o => o.order_type === 'Dine-in').map(order => (
                  <div key={order.id} className="punching-card">
                    <div className="punching-card-header">
                      <strong>Order #{order.order_number || order.slip_number || order.id}</strong>
                      <span style={{color: 'var(--red)', fontWeight: 'bold'}}>{CURRENCY}{parseFloat(order.grand_total).toFixed(2)}</span>
                    </div>
                    
                    {order.items && order.items.length > 0 && (
                      <div className="punching-card-items">
                        {order.items.map((item, idx) => (
                          <div key={idx} className="punching-card-item-row">
                            <span className="punching-card-item-name">{item.qty}x {item.item_name}</span>
                            <span className="punching-card-item-price">{CURRENCY}{parseFloat(item.qty * item.unit_price).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    
                    <div className="punching-card-footer">
                      <div className="punching-card-meta">
                        {order.table_number && <span>Table: {order.table_number}</span>}
                        {order.order_taker && <span>Taker: {order.order_taker}</span>}
                      </div>
                      <div style={{display: 'flex', gap: 6}}>
                        <button className="btn btn-secondary btn-sm" style={{fontSize: 11, padding: '4px 6px', display: 'flex', alignItems: 'center', justifyContent: 'center'}} onClick={() => handleEditOrder(order)} title="Edit Order">
                          <Edit size={14} />
                        </button>
                        <button className="btn btn-secondary btn-sm" style={{fontSize: 11, padding: '4px 8px'}} onClick={() => { setSelectedOrder(order); setShowOrderDetails(true); }}>
                          Detail View
                        </button>
                        <button className="btn btn-success btn-sm" style={{fontSize: 11, padding: '4px 8px'}} onClick={() => { setOrderToComplete(order); setCompletePaymentMethod('Cash'); }}>
                          Complete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {holdOrders.filter(o => o.order_type === 'Dine-in').length === 0 && <p style={{fontSize: 13, color: 'var(--text-muted)'}}>No active Dine-in orders</p>}
              </div>
            </div>
            
            {/* Takeaway Section - Collapsible */}
            <div className="punching-section takeaway" style={{ flex: isTakeawayOpen ? 1.5 : 'none', minHeight: isTakeawayOpen ? 0 : 'auto', borderBottom: '2px dashed #ddd', paddingBottom: 10, flexShrink: 0 }}>
              <h3 onClick={() => setIsTakeawayOpen(!isTakeawayOpen)} style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ShoppingBag size={18}/> Takeaway Orders</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 45 }}>
                  {holdOrders.filter(o => o.order_type === 'Takeaway').length > 0 && 
                    <span style={{fontSize: 12, background: 'var(--red)', color: 'white', padding: '2px 8px', borderRadius: 10}}>{holdOrders.filter(o => o.order_type === 'Takeaway').length} Orders</span>
                  }
                  {isTakeawayOpen && <X size={18} />}
                </div>
              </h3>
              {isTakeawayOpen && (
                <div className="punching-orders-list" style={{ overflowY: 'auto', flex: 1 }}>
                  {holdOrders.filter(o => o.order_type === 'Takeaway').map(order => (
                    <div key={order.id} className="punching-card">
                      <div className="punching-card-header">
                        <strong>Order #{order.order_number || order.slip_number || order.id}</strong>
                        <span style={{color: 'var(--red)', fontWeight: 'bold'}}>{CURRENCY}{parseFloat(order.grand_total).toFixed(2)}</span>
                      </div>
                      
                      {order.items && order.items.length > 0 && (
                        <div className="punching-card-items">
                          {order.items.map((item, idx) => (
                            <div key={idx} className="punching-card-item-row">
                              <span className="punching-card-item-name">{item.qty}x {item.item_name}</span>
                              <span className="punching-card-item-price">{CURRENCY}{parseFloat(item.qty * item.unit_price).toFixed(2)}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="punching-card-footer">
                        <div className="punching-card-meta">
                          {order.customer_name && <span>Name: {order.customer_name}</span>}
                          {order.customer_phone && <span>Phone: {order.customer_phone}</span>}
                        </div>
                        <div style={{display: 'flex', gap: 6}}>
                          <button className="btn btn-secondary btn-sm" style={{fontSize: 11, padding: '4px 6px', display: 'flex', alignItems: 'center', justifyContent: 'center'}} onClick={() => handleEditOrder(order)} title="Edit Order">
                            <Edit size={14} />
                          </button>
                          <button className="btn btn-secondary btn-sm" style={{fontSize: 11, padding: '4px 8px'}} onClick={() => { setSelectedOrder(order); setShowOrderDetails(true); }}>
                            Detail View
                          </button>
                          <button className="btn btn-success btn-sm" style={{fontSize: 11, padding: '4px 8px'}} onClick={() => { setOrderToComplete(order); setCompletePaymentMethod('Cash'); }}>
                            Complete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {holdOrders.filter(o => o.order_type === 'Takeaway').length === 0 && <p style={{fontSize: 13, color: 'var(--text-muted)'}}>No active Takeaway orders</p>}
                </div>
              )}
            </div>

            {/* Delivery Section - Collapsible */}
            <div className="punching-section delivery" style={{ flex: isDeliveryOpen ? 1.5 : 'none', minHeight: isDeliveryOpen ? 0 : 'auto', paddingBottom: 10, flexShrink: 0 }}>
              <h3 onClick={() => setIsDeliveryOpen(!isDeliveryOpen)} style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Clock size={18}/> Delivery Orders</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 45 }}>
                  {holdOrders.filter(o => o.order_type === 'Delivery').length > 0 && 
                    <span style={{fontSize: 12, background: 'var(--red)', color: 'white', padding: '2px 8px', borderRadius: 10}}>{holdOrders.filter(o => o.order_type === 'Delivery').length} Orders</span>
                  }
                  {isDeliveryOpen && <X size={18} />}
                </div>
              </h3>
              {isDeliveryOpen && (
                <div className="punching-orders-list" style={{ overflowY: 'auto', flex: 1 }}>
                {holdOrders.filter(o => o.order_type === 'Delivery').map(order => (
                  <div key={order.id} className="punching-card">
                    <div className="punching-card-header">
                      <strong>Order #{order.order_number || order.slip_number || order.id}</strong>
                      <span style={{color: 'var(--red)', fontWeight: 'bold'}}>{CURRENCY}{parseFloat(order.grand_total).toFixed(2)}</span>
                    </div>
                    
                    {order.items && order.items.length > 0 && (
                      <div className="punching-card-items">
                        {order.items.map((item, idx) => (
                          <div key={idx} className="punching-card-item-row">
                            <span className="punching-card-item-name">{item.qty}x {item.item_name}</span>
                            <span className="punching-card-item-price">{CURRENCY}{parseFloat(item.qty * item.unit_price).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="punching-card-footer">
                      <div className="punching-card-meta">
                        {order.customer_name && <span>Name: {order.customer_name}</span>}
                      </div>
                      <div style={{display: 'flex', gap: 6}}>
                        <button className="btn btn-secondary btn-sm" style={{fontSize: 11, padding: '4px 6px', display: 'flex', alignItems: 'center', justifyContent: 'center'}} onClick={() => handleEditOrder(order)} title="Edit Order">
                          <Edit size={14} />
                        </button>
                        <button className="btn btn-secondary btn-sm" style={{fontSize: 11, padding: '4px 8px'}} onClick={() => { setSelectedOrder(order); setShowOrderDetails(true); }}>
                          Detail View
                        </button>
                        <button className="btn btn-success btn-sm" style={{fontSize: 11, padding: '4px 8px'}} onClick={() => { setOrderToComplete(order); setCompletePaymentMethod('Cash'); }}>
                          Complete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {holdOrders.filter(o => o.order_type === 'Delivery').length === 0 && <p style={{fontSize: 13, color: 'var(--text-muted)'}}>No active Delivery orders</p>}
              </div>
              )}
            </div>
          </div>

          {/* Cart toggle button */}
          <button className="cart-toggle-btn" onClick={() => setIsCartOpen(!isCartOpen)}>
            <ShoppingCart size={22} />
            {cart.length > 0 && <span className="cart-badge">{cart.reduce((s, c) => s + c.qty, 0)}</span>}
          </button>

          {/* Cart Sliding Panel */}
          <div className={`cart-slide-panel ${isCartOpen ? 'open' : 'closed'} ${cart.length === 0 ? 'empty-cart' : ''}`}>
            <div className="cart-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShoppingCart size={20} />
                {editingOrderId ? <span style={{ color: 'var(--red)' }}>Editing Order #{editingOrderId}</span> : 'Cart'}
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 52 }}>
                {editingOrderId && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => { clearCart(); setEditingOrderId(null); setIsCartOpen(false); }}
                    style={{ fontSize: 11, padding: '4px 8px' }}
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (savedOrders.length === 1) {
                      if (cart.length > 0) {
                        setResumingConflictOrder(savedOrders[0])
                        setIsSavedOrdersModalOpen(true)
                      } else {
                        performResumeSavedOrder(savedOrders[0])
                      }
                    } else {
                      setIsSavedOrdersModalOpen(true)
                    }
                  }}
                  title="Open Saved Orders"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    background: savedOrders.length > 0 ? '#eff6ff' : '#f1f5f9',
                    color: savedOrders.length > 0 ? '#1d4ed8' : '#64748b',
                    border: `1px solid ${savedOrders.length > 0 ? '#93c5fd' : '#e2e8f0'}`,
                    borderRadius: 20,
                    padding: '4px 9px',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <Bookmark size={12} />
                  <span>Saved</span>
                  <span style={{
                    background: savedOrders.length > 0 ? '#2563eb' : '#94a3b8',
                    color: '#fff',
                    borderRadius: 999,
                    padding: '0 5px',
                    fontSize: 10,
                    fontWeight: 800,
                    minWidth: 16,
                    textAlign: 'center',
                    lineHeight: '16px'
                  }}>
                    {savedOrders.length}
                  </span>
                </button>
                <span className="cart-count">{cart.reduce((s, c) => s + c.qty, 0)} items</span>
                <button onClick={() => setIsCartOpen(false)} style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', marginLeft: 4 }}>✕</button>
              </div>
            </div>

            {/* Offline/Sync indicators */}
            <div style={{ padding: '0 20px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: isOnline ? 'var(--green)' : 'var(--red)' }}>
                {isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </div>
              {pendingCount > 0 && (
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--orange)', cursor: 'pointer' }}
                  onClick={() => isOnline && syncPendingOrders()}
                >
                  {syncing ? <RefreshCw size={14} className="spin" /> : <RefreshCw size={14} />}
                  <span>{pendingCount} Pending Sync</span>
                </div>
              )}
            </div>

            <div className="cart-items" ref={cartItemsRef}>
              {cart.length === 0
                ? (
                  <div className="cart-empty">
                    <ShoppingCart size={48} className="empty-icon" color="var(--surface-2)" />
                    <p>No items yet</p>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Click a product to add</p>
                  </div>
                )
                : cart.map((item, index) => (
                  <div key={item.cartId} className="cart-item">
                    <div className="cart-item-info">
                      <h4>
                        <span style={{ color: '#94a3b8', fontWeight: 500, fontSize: '0.85em', marginRight: 5 }}>
                          {index + 1} &ndash;
                        </span>
                        {item.name}
                      </h4>
                      <p>{CURRENCY}{parseFloat(item.price).toFixed(2)} each</p>
                    </div>
                    <div className="qty-controls">
                      <button className="qty-btn" onClick={() => updateQty(item.cartId, -1)}>−</button>
                      <span className="qty-num">{item.qty}</span>
                      <button className="qty-btn" onClick={() => updateQty(item.cartId, +1)}>+</button>
                    </div>
                    <span className="item-total">{CURRENCY}{(item.price * item.qty).toFixed(2)}</span>
                    <button className="remove-btn" onClick={() => updateQty(item.cartId, -item.qty)}>✕</button>
                  </div>
                ))
              }
            </div>

            {cart.length > 0 && (
              <div style={{ padding: '0 20px', display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: '8px' }}>
                <button
                  type="button"
                  onClick={handleSaveOrder}
                  disabled={savingOrder}
                  style={{
                    flex: 1,
                    background: '#eff6ff',
                    color: '#2563eb',
                    padding: '6px 14px',
                    borderRadius: '20px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    border: '1px solid #bfdbfe',
                    cursor: savingOrder ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <Save size={14} /> {savingOrder ? 'Saving...' : 'Save Order'}
                </button>
                <button
                  type="button"
                  onClick={clearCart}
                  style={{
                    flex: 1,
                    background: '#fee2e2',
                    color: '#ef4444',
                    padding: '6px 14px',
                    borderRadius: '20px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <Trash2 size={14} /> Clear Cart
                </button>
              </div>
            )}

            {/* Totals */}
            <div className="cart-totals">
              <div className="total-row">
                <span>Subtotal</span>
                <span>{CURRENCY}{subtotal.toFixed(2)}</span>
              </div>

              <div className="grand-total-row">
                <span>TOTAL</span>
                <span style={{ color: 'var(--red)' }}>{CURRENCY}{total.toFixed(2)}</span>
              </div>
            </div>

            {/* Actions */}
            <div className="cart-actions" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  className={`btn ${paymentMethod === 'Hold' ? 'btn-primary' : 'btn-warning'}`}
                  onClick={() => handlePayClick('Hold')}
                  style={{ flex: 1, justifyContent: 'center', gap: 6 }}
                  title="Place Order into Live Orders"
                >
                  <ClipboardList size={16} /> Place Order
                </button>
                <button
                  className="btn btn-success btn-lg"
                  style={{ flex: 2, justifyContent: 'center', gap: 6, margin: 0 }}
                  onClick={() => handlePayClick(paymentMethod === 'Hold' ? 'Cash' : paymentMethod)}
                  disabled={cart.length === 0 || processing}
                  title="Settle Payment & Complete Order"
                >
                  <CheckCircle2 size={20} /> Pay & Settle
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Thermal Receipt - hidden, printing is done via printThermalSlip() popup */}
      <div className="receipt-section" ref={receiptRef} style={{ width: '80mm', padding: '2px 10px 6px 15px' }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          {printSlipSettings?.show_logo !== false && (
            <img src={logo} alt="Logo" style={{ width: '50%', maxHeight: 80, objectFit: 'contain', marginTop: 0, marginBottom: 2 }} />
          )}
          {printSlipSettings?.show_name_top !== false && (
            <div style={{ fontSize: 16, fontWeight: 900, marginBottom: 2 }}>{printSlipSettings?.restaurant_name || BRAND_NAME}</div>
          )}
          {printSlipSettings?.show_opening_time && printSlipSettings?.opening_time && (
            <p style={{ margin: '2px 0', fontSize: 11 }}>Open: {printSlipSettings.opening_time}</p>
          )}
          {printSlipSettings?.show_address_top && printSlipSettings?.restaurant_address && (
            <p style={{ margin: '2px 0', fontSize: 11 }}>{printSlipSettings.restaurant_address}</p>
          )}
          {posSettings?.enableSlipNumber !== false && (
            <div style={{ margin: '10px 0', fontSize: 18, fontWeight: 900 }}>
              Order #... | ...
            </div>
          )}
          <p>{now.toLocaleDateString()} {now.toLocaleTimeString()}</p>
        </div>
        <div className="receipt-items">
          {cart.map((item, idx) => (
            <div key={item.cartId} className="receipt-item">
              <span>{idx + 1}. {item.name} x{item.qty}</span>
              <span>{CURRENCY}{parseFloat(item.price * item.qty).toFixed(2)}</span>
            </div>
          ))}
        </div>
        <div className="receipt-totals">
          <div className="receipt-item"><span>Subtotal</span><span>{CURRENCY}{parseFloat(subtotal).toFixed(2)}</span></div>
          <div className="receipt-item receipt-grand"><span>TOTAL</span><span>{CURRENCY}{parseFloat(total).toFixed(2)}</span></div>
          <div className="receipt-item"><span>Payment</span><span>{paymentMethod}</span></div>
        </div>
        <div className="receipt-footer">
          <p>Thank you for your order!</p>
          <p>Come back soon 🍕</p>
          <p>{BRAND_RECEIPT_FOOTER}</p>
        </div>
      </div >

      {/* Size Selection Modal */}
      {
        sizeModalItem && (
          <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setSizeModalItem(null) }}>
            <div className="modal" style={{ maxWidth: 440, padding: 24 }}>
              <div className="modal-header" style={{ marginBottom: 16 }}>
                <h3 style={{ fontSize: 18 }}>Select Size</h3>
                <button className="modal-close" onClick={() => setSizeModalItem(null)}>✕</button>
              </div>

              <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 24 }}>
                {showMenuImages && sizeModalItem.image_url && (
                  <img src={resolveProductImage(sizeModalItem.image_url)} alt={sizeModalItem.name} style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover' }} onError={e => { e.target.style.display = 'none' }} />
                )}
                <div>
                  <h4 style={{ fontSize: 16, margin: 0, color: 'var(--text-primary)' }}>{sizeModalItem.name}</h4>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 0' }}>Choose your preferred option</p>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginBottom: 28 }}>
                {sizeModalItem.sizeOptionsParsed.map(sz => {
                  const isSelected = sizeModalSelected === sz.name;
                  return (
                    <div
                      key={sz.name}
                      onClick={() => setSizeModalSelected(sz.name)}
                      style={{
                        border: isSelected ? '2px solid var(--red)' : '2px solid var(--surface-2)',
                        background: isSelected ? 'rgba(227,24,55,0.04)' : 'white',
                        borderRadius: 10,
                        padding: '14px 16px',
                        cursor: 'pointer',
                        textAlign: 'center',
                        transition: 'all 0.2s ease',
                        boxShadow: isSelected ? '0 4px 12px rgba(227,24,55,0.1)' : 'none'
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6, color: isSelected ? 'var(--red)' : 'var(--text-primary)' }}>{sz.name}</div>
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>{CURRENCY}{parseFloat(sz.price).toFixed(2)}</div>
                    </div>
                  )
                })}
              </div>

              {(() => {
                const activeSize = sizeModalItem.sizeOptionsParsed.find(s => s.name === sizeModalSelected);
                if (!activeSize) return null;

                return (
                  <button
                    className="btn btn-primary"
                    style={{ width: '100%', padding: '16px', fontSize: 16, justifyContent: 'center', borderRadius: 10 }}
                    onClick={() => {
                      addToCart(sizeModalItem, { name: activeSize.name, price: activeSize.price });
                      setSizeModalItem(null);
                    }}
                  >
                    <span>Add <span style={{ fontWeight: 800 }}>{activeSize.name}</span> to Cart</span>
                    <span style={{ margin: '0 8px', opacity: 0.5 }}>|</span>
                    <span>{CURRENCY}{parseFloat(activeSize.price).toFixed(2)}</span>
                  </button>
                )
              })()}
            </div>
          </div>
        )
      }
      {/* Confirm Order Modal */}
      {
        confirmModal && (
          <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setConfirmModal(false) }}>
            <div className="modal confirm-order-modal">
              <div className="modal-header">
                <h3>{paymentMethod === 'Hold' ? 'Confirm Place Order' : 'Pay & Settle Order'}</h3>
                <button className="modal-close" onClick={() => setConfirmModal(false)}>✕</button>
              </div>
              <div className="confirm-order-container">
                {/* Left Column: Order Summary / Bill Preview */}
                <div className="confirm-order-left">
                  <h4 style={{ marginBottom: 12, fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-main)' }}>
                    <ClipboardList size={16} color="var(--primary)" /> Order Slip Preview
                  </h4>
                  <div className="slip-preview-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', marginBottom: 8, borderBottom: '1px solid #cbd5e1', paddingBottom: 4 }}>
                      <span style={{ flex: 2, transform: 'translateX(-4px)' }}>Item</span>
                      <span style={{ flex: 1, textAlign: 'center' }}>QTY</span>
                      <span style={{ flex: 1, textAlign: 'right' }}>Amount</span>
                    </div>
                    <div style={{ maxHeight: '35vh', overflowY: 'auto', marginBottom: 6 }}>
                      {cart.map((c, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                          <span style={{ flex: 2, paddingRight: 4, wordBreak: 'break-word', fontWeight: 500 }}>{i + 1}. {c.name}</span>
                          <span style={{ flex: 1, textAlign: 'center', color: '#475569' }}>{c.qty}</span>
                          <span style={{ flex: 1, textAlign: 'right', fontWeight: 600 }}>{(c.price * c.qty).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                    <div style={{ borderTop: '1px dashed #cbd5e1', margin: '8px 0' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569', fontSize: 12, marginBottom: 2 }}>
                      <span>Total Items</span>
                      <span>{cart.reduce((s, c) => s + c.qty, 0)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>
                      <span>Subtotal</span>
                      <span>{CURRENCY}{subtotal.toFixed(2)}</span>
                    </div>

                    {/* Applied Discounts Breakdown Table */}
                    {isKhataActive && calculatedDiscountDetails?.appliedRules?.length > 0 ? (
                      <div style={{ margin: '6px 0', padding: '6px 0', borderTop: '1px dashed #cbd5e1', borderBottom: '1px dashed #cbd5e1' }}>
                        <div style={{ fontSize: 11, fontWeight: 'bold', color: '#166534', marginBottom: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>Applied Discounts:</span>
                          <span style={{ background: '#dcfce7', color: '#15803d', padding: '1px 6px', borderRadius: 4, fontSize: 10, textTransform: 'uppercase' }}>
                            {calculatedDiscountDetails.overallDiscountType}
                          </span>
                        </div>
                        <table className="slip-discount-table">
                          <tbody>
                            {calculatedDiscountDetails.appliedRules.map((r, idx) => (
                              <tr key={idx} style={{ color: '#166534' }}>
                                <td style={{ fontWeight: 500, paddingRight: 6 }}>{r.description}</td>
                                <td style={{ textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                  {r.discountType === 'percent' ? `${r.rateFormatted} (-${CURRENCY}${parseFloat(r.totalAmount || 0).toFixed(2)})` : `-${CURRENCY}${parseFloat(r.totalAmount || 0).toFixed(2)}`}
                                </td>
                              </tr>
                            ))}
                            <tr style={{ fontWeight: 'bold', color: '#dc2626', borderTop: '1px solid #e2e8f0' }}>
                              <td style={{ paddingTop: 4 }}>Total Discount</td>
                              <td style={{ textAlign: 'right', paddingTop: 4 }}>
                                -{CURRENCY}{parseFloat(customerInfo.discount || calculatedDiscountDetails.totalDiscount || 0).toFixed(2)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    ) : parseFloat(customerInfo.discount || 0) > 0 ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626', fontWeight: 600, margin: '4px 0' }}>
                        <span>Discount {discountMode === 'percent' && discountVal ? `(${discountVal}%)` : ''}</span>
                        <span>-{CURRENCY}{parseFloat(customerInfo.discount).toFixed(2)}</span>
                      </div>
                    ) : null}

                    <div style={{ borderTop: '1px dashed #cbd5e1', margin: '8px 0 6px 0' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: 16, color: 'var(--text-main)' }}>
                      <span>Payable Total</span>
                      <span style={{ color: 'var(--primary)' }}>{CURRENCY}{(total - (parseFloat(customerInfo.discount || 0))).toFixed(2)}</span>
                    </div>

                    {/* Cash Received & Change Return in slip preview if Cash is selected */}
                    {((paymentMethod === 'Hold' && holdPaymentMethod === 'Cash') || paymentMethod === 'Cash') && parseFloat(receivedAmount || 0) > 0 && (
                      <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dotted #cbd5e1', fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                          <span>Cash Received</span>
                          <span>{CURRENCY}{parseFloat(receivedAmount).toFixed(2)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: (parseFloat(receivedAmount) - (total - (parseFloat(customerInfo.discount) || 0))) >= 0 ? '#16a34a' : '#dc2626' }}>
                          <span>{(parseFloat(receivedAmount) - (total - (parseFloat(customerInfo.discount) || 0))) >= 0 ? 'Change Return' : 'Due Balance'}</span>
                          <span>{CURRENCY}{Math.abs(parseFloat(receivedAmount) - (total - (parseFloat(customerInfo.discount) || 0))).toFixed(2)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Compact Form & Sticky Actions */}
                <div className="confirm-order-right">
                  {/* Order Type Radios */}
                  <div style={{ display: 'flex', gap: 16, background: 'var(--surface-2, #f8f9fa)', padding: '6px 12px', borderRadius: 8 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 13, fontWeight: 'bold' }}>
                      <input type="radio" name="confirmOrderType" value="Dine-in" checked={customerInfo.orderType === 'Dine-in'} onChange={e => handleOrderTypeChange(e.target.value)} />
                      Dine-In
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 13, fontWeight: 'bold' }}>
                      <input type="radio" name="confirmOrderType" value="Takeaway" checked={customerInfo.orderType === 'Takeaway'} onChange={e => handleOrderTypeChange(e.target.value)} />
                      Takeaway
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 13, fontWeight: 'bold' }}>
                      <input type="radio" name="confirmOrderType" value="Delivery" checked={customerInfo.orderType === 'Delivery'} onChange={e => handleOrderTypeChange(e.target.value)} />
                      Delivery
                    </label>
                  </div>

                  {/* Compact Form Fields */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {customerInfo.orderType === 'Delivery' ? (
                      <>
                        {/* Row 1: Customer Name & Phone */}
                        <div style={{ display: 'flex', gap: 10 }}>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: isKhataActive ? '#166534' : 'var(--text-secondary)', fontWeight: isKhataActive ? 'bold' : 'normal' }}>
                              Customer Name {isKhataActive && <span style={{ color: '#16a34a' }}>* (Khata Account)</span>}
                            </label>
                            {isKhataActive ? (
                              <input 
                                className="form-control" 
                                readOnly 
                                disabled 
                                value={selectedKhataCustomer ? `${selectedKhataCustomer.name} (Khata)` : 'Select Khata Customer below'} 
                                style={{ padding: '6px 10px', fontSize: 13, background: '#f0fdf4', borderColor: '#86efac', color: '#166534', fontWeight: 600 }} 
                              />
                            ) : (
                              <input autoFocus className="form-control" placeholder="Customer Name" value={customerInfo.name} onChange={e => setCustomerInfo({ ...customerInfo, name: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                            )}
                          </div>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Phone</label>
                            <input className="form-control" placeholder="0300-1234567" value={customerInfo.phone} onChange={e => {
                              let val = e.target.value.replace(/\D/g, '');
                              if (val.length > 11) val = val.substring(0, 11);
                              if (val.length > 4) val = val.substring(0, 4) + '-' + val.substring(4);
                              setCustomerInfo({ ...customerInfo, phone: val });
                            }} style={{ padding: '6px 10px', fontSize: 13 }} />
                          </div>
                        </div>
                        {/* Row 2: Address & Delivery Boy */}
                        <div style={{ display: 'flex', gap: 10 }}>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Address</label>
                            <input className="form-control" placeholder="123 Main St" value={customerInfo.address} onChange={e => setCustomerInfo({ ...customerInfo, address: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                          </div>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Delivery Boy Name</label>
                            <input className="form-control" placeholder="e.g. Ali" value={customerInfo.deliveryBoy} onChange={e => setCustomerInfo({ ...customerInfo, deliveryBoy: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                          </div>
                        </div>
                        {/* Row 3: Note/Comment */}
                        <div>
                          <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Note/Comment</label>
                          <input className="form-control" placeholder="e.g. Extra spicy" value={customerInfo.orderNote} onChange={e => setCustomerInfo({ ...customerInfo, orderNote: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                        </div>
                      </>
                    ) : customerInfo.orderType === 'Takeaway' ? (
                      <>
                        {/* Row 1: Customer Name & Phone */}
                        <div style={{ display: 'flex', gap: 10 }}>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: isKhataActive ? '#166534' : 'var(--text-secondary)', fontWeight: isKhataActive ? 'bold' : 'normal' }}>
                              Customer Name {isKhataActive && <span style={{ color: '#16a34a' }}>* (Khata Account)</span>}
                            </label>
                            {isKhataActive ? (
                              <input 
                                className="form-control" 
                                readOnly 
                                disabled 
                                value={selectedKhataCustomer ? `${selectedKhataCustomer.name} (Khata)` : 'Select Khata Customer below'} 
                                style={{ padding: '6px 10px', fontSize: 13, background: '#f0fdf4', borderColor: '#86efac', color: '#166534', fontWeight: 600 }} 
                              />
                            ) : (
                              <input autoFocus className="form-control" placeholder="Customer Name" value={customerInfo.name} onChange={e => setCustomerInfo({ ...customerInfo, name: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                            )}
                          </div>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Phone</label>
                            <input className="form-control" placeholder="0300-1234567" value={customerInfo.phone} onChange={e => {
                              let val = e.target.value.replace(/\D/g, '');
                              if (val.length > 11) val = val.substring(0, 11);
                              if (val.length > 4) val = val.substring(0, 4) + '-' + val.substring(4);
                              setCustomerInfo({ ...customerInfo, phone: val });
                            }} style={{ padding: '6px 10px', fontSize: 13 }} />
                          </div>
                        </div>
                        {/* Row 2: Note/Comment */}
                        <div>
                          <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Note/Comment</label>
                          <input className="form-control" placeholder="e.g. Extra spicy" value={customerInfo.orderNote} onChange={e => setCustomerInfo({ ...customerInfo, orderNote: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                        </div>
                      </>
                    ) : (
                      <>
                        {/* Dine-in Row 1: Customer Name & Table Number */}
                        <div style={{ display: 'flex', gap: 10 }}>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: isKhataActive ? '#166534' : 'var(--text-secondary)', fontWeight: isKhataActive ? 'bold' : 'normal' }}>
                              Customer Name {isKhataActive && <span style={{ color: '#16a34a' }}>* (Khata Account)</span>}
                            </label>
                            {isKhataActive ? (
                              <input 
                                className="form-control" 
                                readOnly 
                                disabled 
                                value={selectedKhataCustomer ? `${selectedKhataCustomer.name} (Khata)` : 'Select Khata Customer below'} 
                                style={{ padding: '6px 10px', fontSize: 13, background: '#f0fdf4', borderColor: '#86efac', color: '#166534', fontWeight: 600 }} 
                              />
                            ) : (
                              <input autoFocus className="form-control" placeholder="Customer Name" value={customerInfo.name} onChange={e => setCustomerInfo({ ...customerInfo, name: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                            )}
                          </div>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Table Number</label>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <input className="form-control" placeholder="e.g. Table 1" value={customerInfo.tableNumber} onChange={e => setCustomerInfo({ ...customerInfo, tableNumber: e.target.value })} style={{ padding: '6px 10px', fontSize: 13, flex: 1 }} />
                              {tables && tables.length > 0 && (
                                <select
                                  className="form-control"
                                  style={{ padding: '6px 6px', fontSize: 12, maxWidth: 110 }}
                                  value={customerInfo.tableNumber}
                                  onChange={e => setCustomerInfo({ ...customerInfo, tableNumber: e.target.value })}
                                >
                                  <option value="">Select</option>
                                  {tables.map(t => (
                                    <option key={t.id} value={t.name}>{t.name}</option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </div>
                        </div>
                        {/* Dine-in Row 2: Note/Comment */}
                        <div>
                          <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Note/Comment</label>
                          <input className="form-control" placeholder="e.g. Extra spicy" value={customerInfo.orderNote} onChange={e => setCustomerInfo({ ...customerInfo, orderNote: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                        </div>
                      </>
                    )}

                    {/* LAST ROW FOR ALL ORDER TYPES: Discount & Order Taker */}
                    {(() => {
                      const userRole = user?.role?.toLowerCase();
                      const isAdminOrDev = userRole === 'admin' || userRole === 'developer';
                      const isDiscountEditable = !isKhataActive && (isAdminOrDev || posSettings?.allowDiscountEdit !== false);

                      return (
                        <div style={{ display: 'flex', gap: 10 }}>
                          <div style={{ flex: 1 }}>
                            {isKhataActive ? (
                              <div>
                                <label style={{ fontSize: 12, color: '#166534', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                                  <Lock size={12} color="#166534" /> Khata Discount (Locked)
                                </label>
                                <div style={{ 
                                  padding: '6px 10px', 
                                  fontSize: 13, 
                                  fontWeight: 600, 
                                  background: '#f0fdf4', 
                                  border: '1px solid #86efac', 
                                  borderRadius: 6, 
                                  color: '#15803d',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center'
                                }}>
                                  <span>-{CURRENCY}{parseFloat(customerInfo.discount || calculatedDiscountDetails?.totalDiscount || 0).toFixed(2)}</span>
                                  <span style={{ fontSize: 10, background: '#dcfce7', padding: '1px 6px', borderRadius: 4, textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: 700 }}>
                                    {calculatedDiscountDetails?.overallDiscountType || 'Rule-Based'}
                                  </span>
                                </div>
                                <div style={{ fontSize: 10, color: '#16a34a', marginTop: 2, display: 'flex', alignItems: 'center', gap: 3 }}>
                                  <Lock size={10} /> Auto-calculated from customer discount rules
                                </div>
                              </div>
                            ) : (
                              <>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                                  <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                    Discount {discountMode === 'percent' ? '(%)' : `(${CURRENCY})`}
                                  </label>
                                  <div style={{ display: 'flex', gap: 2 }}>
                                    <button
                                      type="button"
                                      disabled={!isDiscountEditable}
                                      className={`btn btn-xs ${discountMode === 'percent' ? 'btn-primary' : 'btn-secondary'}`}
                                      style={{ padding: '0 5px', fontSize: 10, borderRadius: '4px 0 0 4px', cursor: !isDiscountEditable ? 'not-allowed' : 'pointer', opacity: !isDiscountEditable ? 0.6 : 1 }}
                                      onClick={() => {
                                        if (isDiscountEditable) {
                                          setDiscountMode('percent')
                                          handleDiscountChange(discountVal, 'percent')
                                        }
                                      }}
                                    >
                                      %
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!isDiscountEditable}
                                      className={`btn btn-xs ${discountMode === 'amount' ? 'btn-primary' : 'btn-secondary'}`}
                                      style={{ padding: '0 5px', fontSize: 10, borderRadius: '0 4px 4px 0', cursor: !isDiscountEditable ? 'not-allowed' : 'pointer', opacity: !isDiscountEditable ? 0.6 : 1 }}
                                      onClick={() => {
                                        if (isDiscountEditable) {
                                          setDiscountMode('amount')
                                          handleDiscountChange(discountVal, 'amount')
                                        }
                                      }}
                                    >
                                      {CURRENCY}
                                    </button>
                                  </div>
                                </div>
                                <input 
                                  className="form-control" 
                                  type="number" 
                                  step="any" 
                                  disabled={!isDiscountEditable}
                                  readOnly={!isDiscountEditable}
                                  placeholder={discountMode === 'percent' ? 'e.g. 10' : '0.00'} 
                                  value={discountVal} 
                                  onChange={e => isDiscountEditable && handleDiscountChange(e.target.value, discountMode)} 
                                  style={{ 
                                    padding: '6px 10px', 
                                    fontSize: 13, 
                                    backgroundColor: !isDiscountEditable ? '#f1f3f5' : 'inherit',
                                    cursor: !isDiscountEditable ? 'not-allowed' : 'text'
                                  }}
                                  title={!isDiscountEditable ? "Discount field is locked by Admin" : ""}
                                />
                              </>
                            )}
                          </div>

                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: 12, marginBottom: 2, color: 'var(--text-secondary)' }}>Order Taker</label>
                            <input className="form-control" placeholder="Operator Name" value={customerInfo.orderTaker} onChange={e => setCustomerInfo({ ...customerInfo, orderTaker: e.target.value })} style={{ padding: '6px 10px', fontSize: 13 }} />
                          </div>
                        </div>
                      )
                    })()}
                  </div>

                  {/* Sticky Footer: Payment Method & Place & Print Action */}
                  <div style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--surface-2)', background: 'white', position: 'sticky', bottom: 0, zIndex: 10 }}>
                    {paymentMethod === 'Hold' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                        <label style={{ fontSize: 12, fontWeight: 'bold', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Hold Type:</label>
                        <div style={{ display: 'flex', gap: 6, flex: 1, overflowX: 'auto', paddingBottom: 2 }}>
                          <button 
                            type="button"
                            className={`btn btn-sm ${holdPaymentMethod === 'Cash' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ flex: '0 0 auto', minWidth: 70, justifyContent: 'center', gap: 4, padding: '4px 8px', fontSize: 12 }} 
                            onClick={() => { setHoldPaymentMethod('Cash'); removeKhataDiscount(); }}
                          >
                            <Banknote size={14} /> Cash
                          </button>
                          <button 
                            type="button"
                            className={`btn btn-sm ${holdPaymentMethod === 'Online' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ flex: '0 0 auto', minWidth: 70, justifyContent: 'center', gap: 4, padding: '4px 8px', fontSize: 12 }} 
                            onClick={() => { setHoldPaymentMethod('Online'); removeKhataDiscount(); }}
                          >
                            <CreditCard size={14} /> Online
                          </button>
                          <button 
                            type="button"
                            className={`btn btn-sm ${holdPaymentMethod === 'Pending' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ flex: '0 0 auto', minWidth: 70, justifyContent: 'center', gap: 4, padding: '4px 8px', fontSize: 12 }} 
                            onClick={() => { setHoldPaymentMethod('Pending'); removeKhataDiscount(); }}
                          >
                            <Clock size={14} /> Pending
                          </button>
                          <button 
                            type="button"
                            className={`btn btn-sm ${holdPaymentMethod === 'Khata' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ flex: '0 0 auto', minWidth: 70, justifyContent: 'center', gap: 4, padding: '4px 8px', fontSize: 12 }} 
                            onClick={() => { setHoldPaymentMethod('Khata'); fetchKhataCustomers(); }}
                          >
                            <BookOpen size={14} /> Khata
                          </button>
                        </div>
                      </div>
                    )}
                    
                    {paymentMethod !== 'Hold' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                        <label style={{ fontSize: 12, fontWeight: 'bold', color: 'var(--text-secondary)' }}>Payment Method:</label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                          <button 
                            type="button" 
                            className={`btn btn-sm ${paymentMethod === 'Cash' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} 
                            onClick={() => { setPaymentMethod('Cash'); removeKhataDiscount(); }}
                          >
                            <Banknote size={14} /> Cash
                          </button>
                          <button 
                            type="button" 
                            className={`btn btn-sm ${paymentMethod === 'Card' || paymentMethod === 'Online' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} 
                            onClick={() => { setPaymentMethod('Card'); removeKhataDiscount(); }}
                          >
                            <CreditCard size={14} /> Card
                          </button>
                          <button 
                            type="button" 
                            className={`btn btn-sm ${paymentMethod === 'Credit' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} 
                            onClick={() => { setPaymentMethod('Credit'); removeKhataDiscount(); }}
                          >
                            <CreditCard size={14} /> Credit
                          </button>
                          <button 
                            type="button" 
                            className={`btn btn-sm ${paymentMethod === 'Khata' ? 'btn-primary' : 'btn-secondary'}`} 
                            style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} 
                            onClick={() => { setPaymentMethod('Khata'); fetchKhataCustomers(); }}
                          >
                            <BookOpen size={14} /> Khata
                          </button>
                        </div>
                      </div>
                    )}

                    {((paymentMethod === 'Hold' && holdPaymentMethod === 'Khata') || paymentMethod === 'Khata') && (
                      <div style={{ marginBottom: 10, background: '#f0fdf4', padding: '10px 12px', borderRadius: 8, border: '1px solid #bbf7d0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 'bold', color: '#166534', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <BookOpen size={14} /> Select Khata Customer *
                          </span>
                          {selectedKhataCustomer && (
                            <span style={{ fontSize: 11, background: '#dcfce7', color: '#15803d', padding: '2px 6px', borderRadius: 4, fontWeight: 'bold' }}>
                              Balance: {CURRENCY}{parseFloat(selectedKhataCustomer.balance ?? selectedKhataCustomer.current_balance ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>

                        {/* Customer Search / Dropdown */}
                        <div style={{ marginBottom: 6 }}>
                          <input
                            type="text"
                            className="form-control"
                            placeholder="Type to search name or mobile..."
                            value={khataCustomerSearch}
                            onChange={(e) => setKhataCustomerSearch(e.target.value)}
                            style={{ padding: '4px 8px', fontSize: 12, marginBottom: 4 }}
                          />
                          <select
                            className="form-control"
                            value={selectedKhataCustomer?.id || ''}
                            onChange={(e) => {
                              const found = khataCustomers.find(c => c.id === parseInt(e.target.value))
                              handleSelectKhataCustomer(found || null)
                            }}
                            style={{ padding: '6px 8px', fontSize: 12, fontWeight: 500 }}
                          >
                            <option value="">-- Choose Khata Customer ({filteredKhataCustomers.length}) --</option>
                            {filteredKhataCustomers.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.phone}) - Bal: {CURRENCY}{parseFloat(c.balance ?? c.current_balance ?? 0).toFixed(0)} {c.package_name ? `[${c.package_name}]` : (c.default_discount > 0 ? `[${c.default_discount}%]` : '')}
                              </option>
                            ))}
                          </select>
                        </div>

                        {selectedKhataCustomer ? (
                          <div style={{ fontSize: 11, color: '#166534', background: '#ffffff', padding: '8px 10px', borderRadius: 6, border: '1px solid #bbf7d0' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #dcfce7', paddingBottom: 4 }}>
                              <div><strong>Linked Account:</strong> {selectedKhataCustomer.name} {selectedKhataCustomer.phone ? `(${selectedKhataCustomer.phone})` : ''}</div>
                              <button 
                                type="button" 
                                className="btn btn-xs btn-secondary" 
                                style={{ padding: '1px 6px', fontSize: 10, color: '#b91c1c' }}
                                onClick={() => handleSelectKhataCustomer(null)}
                              >
                                Clear
                              </button>
                            </div>
                            {calculatedDiscountDetails && (
                              <div style={{ marginTop: 6 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                                  <span style={{ fontWeight: 700, color: '#047857' }}>
                                    Discount: {calculatedDiscountDetails.rule_name || calculatedDiscountDetails.packageName || 'Khata Discount'}
                                  </span>
                                  <span style={{ 
                                    padding: '2px 6px', 
                                    borderRadius: 4, 
                                    fontSize: 10, 
                                    fontWeight: 700, 
                                    color: calculatedDiscountDetails.overallDiscountType === 'Both' ? '#6b21a8' : calculatedDiscountDetails.overallDiscountType === 'Fixed Amount' ? '#047857' : '#1d4ed8',
                                    background: calculatedDiscountDetails.overallDiscountType === 'Both' ? '#f3e8ff' : calculatedDiscountDetails.overallDiscountType === 'Fixed Amount' ? '#d1fae5' : '#dbeafe'
                                  }}>
                                    {calculatedDiscountDetails.overallDiscountType}
                                  </span>
                                </div>

                                {calculatedDiscountDetails.appliedRules?.length > 0 ? (
                                  <div style={{ fontSize: 11, background: '#f8fafc', padding: '6px 8px', borderRadius: 4, border: '1px solid #e2e8f0' }}>
                                    {calculatedDiscountDetails.appliedRules.map((rule, rIdx) => (
                                      <div key={rIdx} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                                        <span style={{ color: '#334155' }}>• {rule.description}</span>
                                        <span style={{ fontWeight: 600, color: '#047857' }}>
                                          {rule.discountType === 'percent' ? `${rule.rateFormatted} (-${CURRENCY}${parseFloat(rule.totalAmount || 0).toFixed(2)})` : `-${CURRENCY}${parseFloat(rule.totalAmount || 0).toFixed(2)}`}
                                        </span>
                                      </div>
                                    ))}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #cbd5e1', marginTop: 4, paddingTop: 3, fontWeight: 700, color: '#dc2626' }}>
                                      <span>Total Discount:</span>
                                      <span>-{CURRENCY}{parseFloat(customerInfo.discount || calculatedDiscountDetails.totalDiscount || 0).toFixed(2)}</span>
                                    </div>
                                  </div>
                                ) : (
                                  <div style={{ color: '#047857', fontWeight: 600 }}>
                                    Total Discount: -{CURRENCY}{parseFloat(calculatedDiscountDetails.totalDiscount || 0).toFixed(2)}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{ fontSize: 11, color: '#b91c1c', fontWeight: 500 }}>
                            * Select an active Khata customer before confirming this credit order.
                          </div>
                        )}
                      </div>
                    )}

                    {!((paymentMethod === 'Hold' && holdPaymentMethod === 'Khata') || paymentMethod === 'Khata') && (paymentMethod !== 'Hold' || (paymentMethod === 'Hold' && (holdPaymentMethod === 'Cash' || holdPaymentMethod === 'Online'))) && (
                      <>
                        {/* Cash Received & Change Calculator */}
                        <div style={{ marginBottom: 8, background: 'var(--surface-2, #f8f9fa)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color, #e0e0e0)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                            <label style={{ fontSize: 12, fontWeight: 'bold', color: 'var(--text-secondary)' }}>
                              Cash Received ({CURRENCY})
                            </label>
                            {parseFloat(receivedAmount || 0) > 0 && (
                              <span style={{ fontSize: 11, fontWeight: 'bold', color: (parseFloat(receivedAmount) - (total - (parseFloat(customerInfo.discount) || 0))) >= 0 ? '#137333' : '#c5221f' }}>
                                {(parseFloat(receivedAmount) - (total - (parseFloat(customerInfo.discount) || 0))) >= 0 
                                  ? `Change: ${CURRENCY}${(parseFloat(receivedAmount) - (total - (parseFloat(customerInfo.discount) || 0))).toFixed(2)}` 
                                  : `Due: ${CURRENCY}${Math.abs(parseFloat(receivedAmount) - (total - (parseFloat(customerInfo.discount) || 0))).toFixed(2)}`
                                }
                              </span>
                            )}
                          </div>
                          <input 
                            className="form-control" 
                            type="number" 
                            step="any" 
                            placeholder={`e.g. ${Math.ceil(total - (parseFloat(customerInfo.discount) || 0))}`} 
                            value={receivedAmount} 
                            onChange={e => setReceivedAmount(e.target.value)} 
                            style={{ padding: '4px 8px', fontSize: 13 }}
                          />
                          <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                            <button 
                              type="button" 
                              className="btn btn-xs btn-secondary" 
                              style={{ padding: '1px 6px', fontSize: 10 }}
                              onClick={() => setReceivedAmount((total - (parseFloat(customerInfo.discount) || 0)).toFixed(0))}
                            >
                              Exact ({CURRENCY}{(total - (parseFloat(customerInfo.discount) || 0)).toFixed(0)})
                            </button>
                            {[500, 1000, 2000, 5000].map(val => (
                              val >= (total - (parseFloat(customerInfo.discount) || 0)) && (
                                <button 
                                  key={val} 
                                  type="button" 
                                  className="btn btn-xs btn-secondary" 
                                  style={{ padding: '1px 6px', fontSize: 10 }}
                                  onClick={() => setReceivedAmount(val.toString())}
                                >
                                  {CURRENCY}{val}
                                </button>
                              )
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button 
                        type="button" 
                        className="btn btn-secondary" 
                        style={{ flex: 1, fontSize: 14, padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} 
                        onClick={() => submitOrder(paymentMethod, false)} 
                        disabled={processing}
                      >
                        {activeAction === 'place' ? 'Processing...' : (paymentMethod === 'Hold' ? <><ClipboardList size={16} /> Place Order</> : <><CheckCircle2 size={16} /> Pay & Settle</>)}
                      </button>
                      <button 
                        type="button" 
                        className="btn btn-primary" 
                        style={{ flex: 1.2, fontSize: 14, padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} 
                        onClick={() => submitOrder(paymentMethod, true)} 
                        disabled={processing}
                      >
                        {activeAction === 'place_print' ? 'Placing & Printing...' : <><Printer size={16} /> Place & Print</>}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      }
      {
        showManageCategories && (
          <ManageCategoriesModal
            categories={categories}
            setCategories={setCategories}
            onClose={() => setShowManageCategories(false)}
            onCategoryChange={() => {
              // Re-fetch items if categories were deleted/edited (as category names might have changed on items)
              const params = {}
              if (activeCategory !== 'All') params.category = activeCategory
              if (search) params.search = search
              axios.get('/api/items', { params }).then(r => setItems(r.data))
            }}
          />
        )
      }
      {
        showAddCategory && (
          <AddCategoryModal
            categories={categories}
            setCategories={setCategories}
            onClose={() => setShowAddCategory(false)}
            onCategoryAdded={(cat) => setActiveCategory(cat.name)}
          />
        )
      }
      {
        showOrderDetails && selectedOrder && (
          <OrderDetailModal
            order={selectedOrder}
            onClose={() => {
              setShowOrderDetails(false)
              setSelectedOrder(null)
            }}
            onEdit={() => {
              setShowOrderDetails(false)
              handleEditOrder(selectedOrder)
              setSelectedOrder(null)
            }}
          />
        )
      }
      {
        orderToComplete && (
          <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) { setOrderToComplete(null); setCompleteReceivedAmount(''); } }}>
            <div className="modal" style={{ maxWidth: 420, padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ margin: 0, fontSize: 18 }}>Complete Order #{orderToComplete.order_number || orderToComplete.slip_number || orderToComplete.id}</h3>
                <button onClick={() => { setOrderToComplete(null); setCompleteReceivedAmount(''); }} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#666' }}><X size={20} /></button>
              </div>

              <div style={{ background: 'var(--surface-2, #f8f9fa)', padding: 12, borderRadius: 8, marginBottom: 16, border: '1px solid var(--border-color, #e0e0e0)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 4 }}>
                  <span>Order Total:</span>
                  <strong style={{ fontSize: 16, color: 'var(--red)' }}>{CURRENCY}{parseFloat(orderToComplete.grand_total).toFixed(2)}</strong>
                </div>
                {orderToComplete.customer_name && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Customer: {orderToComplete.customer_name}</div>}
              </div>
              
              <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 'bold', color: 'var(--text-secondary)' }}>Payment Method:</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 16 }}>
                <button type="button" className={`btn btn-sm ${completePaymentMethod === 'Cash' ? 'btn-primary' : 'btn-secondary'}`} style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} onClick={() => setCompletePaymentMethod('Cash')}>
                  <Banknote size={14} /> Cash
                </button>
                <button type="button" className={`btn btn-sm ${completePaymentMethod === 'Online' ? 'btn-primary' : 'btn-secondary'}`} style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} onClick={() => setCompletePaymentMethod('Online')}>
                  <CreditCard size={14} /> Online
                </button>
                <button type="button" className={`btn btn-sm ${completePaymentMethod === 'Pending' ? 'btn-primary' : 'btn-secondary'}`} style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} onClick={() => setCompletePaymentMethod('Pending')}>
                  <Clock size={14} /> Pending
                </button>
                <button type="button" className={`btn btn-sm ${completePaymentMethod === 'Khata' ? 'btn-primary' : 'btn-secondary'}`} style={{ justifyContent: 'center', gap: 4, padding: '6px 4px', fontSize: 12 }} onClick={() => { setCompletePaymentMethod('Khata'); fetchKhataCustomers(); }}>
                  <BookOpen size={14} /> Khata
                </button>
              </div>

              {completePaymentMethod === 'Khata' && (
                <div style={{ marginBottom: 16, background: '#f0fdf4', padding: 12, borderRadius: 8, border: '1px solid #bbf7d0' }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 'bold', color: '#166534', marginBottom: 6 }}>
                    Select Khata Customer:
                  </label>
                  <select
                    className="form-control"
                    value={selectedKhataCustomer?.id || orderToComplete.khata_customer_id || ''}
                    onChange={(e) => {
                      const found = khataCustomers.find(c => c.id === parseInt(e.target.value))
                      setSelectedKhataCustomer(found || null)
                    }}
                    style={{ fontSize: 13 }}
                  >
                    <option value="">-- Choose Khata Customer --</option>
                    {khataCustomers.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone}) - Bal: {CURRENCY}{parseFloat(c.balance ?? c.current_balance ?? 0).toFixed(0)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {completePaymentMethod !== 'Pending' && completePaymentMethod !== 'Khata' && (
                <div style={{ marginBottom: 16, background: '#f0f4f9', padding: 12, borderRadius: 8, border: '1px solid #d0e0f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 'bold' }}>Cash Received ({CURRENCY}):</label>
                    {parseFloat(completeReceivedAmount || 0) > 0 && (
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: (parseFloat(completeReceivedAmount) - parseFloat(orderToComplete.grand_total)) >= 0 ? '#137333' : '#c5221f' }}>
                        {(parseFloat(completeReceivedAmount) - parseFloat(orderToComplete.grand_total)) >= 0
                          ? `Change: ${CURRENCY}${(parseFloat(completeReceivedAmount) - parseFloat(orderToComplete.grand_total)).toFixed(2)}`
                          : `Due: ${CURRENCY}${Math.abs(parseFloat(completeReceivedAmount) - parseFloat(orderToComplete.grand_total)).toFixed(2)}`
                        }
                      </span>
                    )}
                  </div>
                  <input 
                    className="form-control" 
                    type="number" 
                    step="any" 
                    placeholder={`e.g. ${Math.ceil(parseFloat(orderToComplete.grand_total))}`} 
                    value={completeReceivedAmount} 
                    onChange={e => setCompleteReceivedAmount(e.target.value)} 
                  />
                  <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    <button 
                      type="button" 
                      className="btn btn-xs btn-secondary" 
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setCompleteReceivedAmount(parseFloat(orderToComplete.grand_total).toFixed(0))}
                    >
                      Exact ({CURRENCY}{parseFloat(orderToComplete.grand_total).toFixed(0)})
                    </button>
                    {[500, 1000, 2000, 5000].map(val => (
                      val >= parseFloat(orderToComplete.grand_total) && (
                        <button 
                          key={val} 
                          type="button" 
                          className="btn btn-xs btn-secondary" 
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => setCompleteReceivedAmount(val.toString())}
                        >
                          {CURRENCY}{val}
                        </button>
                      )
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-success" style={{ flex: 1, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} onClick={() => handleCompleteOrder(false)} disabled={processing}>
                  {activeAction === 'complete' ? 'Completing...' : <><CheckCircle2 size={16} style={{ flexShrink: 0 }} /> <span>Complete</span></>}
                </button>
                <button className="btn btn-primary" style={{ flex: 1, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} onClick={() => handleCompleteOrder(true)} disabled={processing}>
                  {activeAction === 'complete_print' ? 'Completing & Printing...' : <><Printer size={16} style={{ flexShrink: 0 }} /> <span>Complete & Print</span></>}
                </button>
              </div>
            </div>
          </div>
        )
      }

      {/* Table Management Modal (Accessible via Three-Dot Menu only) */}
      {showTableManageModal && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setShowTableManageModal(false) }}>
          <div className="modal table-manage-modal">
            <div className="modal-header" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Utensils size={18} style={{ color: 'var(--primary, #9A2127)' }} />
                <h3 style={{ fontSize: 17, margin: 0 }}>Table Management ({manageList.length} Tables)</h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ fontSize: 12, padding: '4px 10px' }}
                  onClick={() => setShowNewTableForm(!showNewTableForm)}
                >
                  <Plus size={14} /> Add Table
                </button>
                <button className="modal-close" onClick={() => setShowTableManageModal(false)}>✕</button>
              </div>
            </div>

            {/* Table Selection Enabled/Disabled Setting */}
            <div style={{ background: 'var(--surface-2)', padding: '10px 14px', borderRadius: 8, marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>Enable Dine-In Table Selection</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {tableSelectionEnabled ? 'Tables appear first when Dine-In is chosen.' : 'Dine-In opens Menu Items directly.'}
                </div>
              </div>
              <input
                type="checkbox"
                style={{ width: 18, height: 18, cursor: 'pointer', accentColor: 'var(--primary, #9A2127)' }}
                checked={tableSelectionEnabled}
                onChange={e => saveTableSettings(e.target.checked)}
              />
            </div>

            {/* Add New Table Form if expanded */}
            {showNewTableForm && (
              <form onSubmit={handleAddNewTableToManage} style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 8, marginBottom: 12, border: '1px solid var(--primary)' }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: 'var(--primary)' }}>Add New Table</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    autoFocus
                    required
                    className="form-control"
                    placeholder="Table Name (e.g. Table 16)"
                    value={newTableForm.name}
                    onChange={e => setNewTableForm({ ...newTableForm, name: e.target.value })}
                    style={{ flex: 2, minWidth: 130, padding: '4px 8px', fontSize: 12 }}
                  />
                  <input
                    type="number"
                    min="1"
                    max="100"
                    className="form-control"
                    placeholder="Seats (e.g. 4)"
                    value={newTableForm.capacity}
                    onChange={e => setNewTableForm({ ...newTableForm, capacity: e.target.value })}
                    style={{ flex: 1, minWidth: 70, padding: '4px 8px', fontSize: 12 }}
                  />
                  <button type="submit" className="btn btn-primary btn-sm" style={{ padding: '4px 12px', fontSize: 12 }}>
                    Save
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => setShowNewTableForm(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 10px 0' }}>
              Drag & drop or use arrows to rearrange table sequence. Edit or delete tables directly below:
            </p>

            {/* Tables List */}
            <div className="manage-table-list">
              {manageList.map((tbl, index) => {
                const activeOrder = holdOrders.find(o => o.order_type === 'Dine-in' && o.table_number === tbl.name);
                const isOccupied = !!activeOrder;
                const isEditingThis = editingTableId === tbl.id;

                return (
                  <div
                    key={tbl.id}
                    draggable={!isEditingThis}
                    onDragStart={() => setDraggedManageIdx(index)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedManageIdx !== null && draggedManageIdx !== index) {
                        handleMoveManageItem(draggedManageIdx, index);
                        setDraggedManageIdx(null);
                      }
                    }}
                    className={`manage-table-row ${draggedManageIdx === index ? 'dragging' : ''}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                      <GripVertical size={16} style={{ color: 'var(--text-muted)', cursor: 'grab', flexShrink: 0 }} />
                      <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', width: 20, flexShrink: 0 }}>#{index + 1}</span>

                      {isEditingThis ? (
                        <div style={{ display: 'flex', gap: 6, flex: 1, alignItems: 'center' }}>
                          <input
                            autoFocus
                            className="form-control"
                            value={editTableForm.name}
                            onChange={e => setEditTableForm({ ...editTableForm, name: e.target.value })}
                            style={{ flex: 2, padding: '2px 6px', fontSize: 12 }}
                          />
                          <input
                            type="number"
                            min="1"
                            max="100"
                            className="form-control"
                            value={editTableForm.capacity}
                            onChange={e => setEditTableForm({ ...editTableForm, capacity: e.target.value })}
                            style={{ width: 60, padding: '2px 6px', fontSize: 12 }}
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-xs"
                            onClick={() => handleSaveManageInline(tbl.id)}
                            style={{ padding: '2px 6px', fontSize: 11 }}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => setEditingTableId(null)}
                            style={{ padding: '2px 6px', fontSize: 11 }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>{tbl.name}</span>
                          <span style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>({tbl.capacity || 4} Seats)</span>
                          <span className={`manage-status-badge ${isOccupied ? 'booked' : 'available'}`}>
                            {isOccupied ? `Booked (#${activeOrder.order_number || activeOrder.slip_number || activeOrder.id})` : 'Available'}
                          </span>
                        </div>
                      )}
                    </div>

                    {!isEditingThis && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={index === 0}
                          onClick={() => handleMoveManageItem(index, index - 1)}
                          title="Move Up"
                          style={{ padding: '3px 5px' }}
                        >
                          <ChevronUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={index === manageList.length - 1}
                          onClick={() => handleMoveManageItem(index, index + 1)}
                          title="Move Down"
                          style={{ padding: '3px 5px' }}
                        >
                          <ChevronDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          onClick={() => {
                            setEditingTableId(tbl.id);
                            setEditTableForm({ name: tbl.name, capacity: tbl.capacity || 4, floor: tbl.floor || 'Main Hall' });
                          }}
                          title="Edit Table"
                          style={{ padding: '3px 5px' }}
                        >
                          <Edit size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-xs"
                          onClick={() => handleDeleteManageItem(tbl.id, tbl.name)}
                          title="Delete Table"
                          style={{ padding: '3px 5px', color: '#ef4444' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 16, justifyContent: 'flex-end', borderTop: '1px solid var(--surface-2)', paddingTop: 12 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowTableManageModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSaveAllTableManager}
              >
                Save Arrangement & Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved Orders Modal */}
      {isSavedOrdersModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) { setIsSavedOrdersModalOpen(false); setResumingConflictOrder(null); } }}>
          <div className="modal" style={{ maxWidth: 580, maxHeight: '82vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
                <Bookmark size={18} color="#2563eb" /> Saved Orders ({savedOrders.length})
              </h3>
              <button className="modal-close" onClick={() => { setIsSavedOrdersModalOpen(false); setResumingConflictOrder(null); }}>✕</button>
            </div>

            <div style={{ padding: 16, overflowY: 'auto', flex: 1, maxHeight: '58vh', minHeight: 0 }}>
              {resumingConflictOrder ? (
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: 16 }}>
                  <h4 style={{ margin: '0 0 8px 0', color: '#92400e', fontSize: 15 }}>
                    Active Cart Has Items
                  </h4>
                  <p style={{ fontSize: 13, color: '#78350f', margin: '0 0 14px 0', lineHeight: 1.5 }}>
                    Your current cart already has <strong>{cart.reduce((s, c) => s + c.qty, 0)} item(s)</strong>. What would you like to do before resuming <strong>{resumingConflictOrder.reference_no}</strong>?
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={savingOrder || Boolean(resumingOrderId)}
                      onClick={handleSaveCurrentAndResume}
                      style={{ justifyContent: 'center', background: '#2563eb', borderColor: '#2563eb' }}
                    >
                      <Save size={15} /> {savingOrder ? 'Saving Current Cart...' : 'Save Current Cart & Resume Selected'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-warning"
                      disabled={savingOrder || Boolean(resumingOrderId)}
                      onClick={() => performResumeSavedOrder(resumingConflictOrder)}
                      style={{ justifyContent: 'center' }}
                    >
                      Discard Current Cart & Resume Selected
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setResumingConflictOrder(null)}
                      style={{ justifyContent: 'center' }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : savedOrders.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-muted)' }}>
                  <Bookmark size={36} style={{ opacity: 0.35, marginBottom: 8 }} />
                  <p style={{ margin: 0, fontWeight: 600 }}>No saved orders</p>
                  <p style={{ fontSize: 12, marginTop: 4 }}>Use "Save Order" in the cart to temporarily hold an incomplete order.</p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {savedOrders.map(so => {
                    const soItems = Array.isArray(so.items) ? so.items : []
                    const itemNames = soItems.map(it => `${it.name} (x${it.qty})`).join(', ')
                    const cust = so.customer_info || {}
                    return (
                      <div
                        key={so.id}
                        onClick={() => handleSelectSavedOrder(so)}
                        style={{
                          border: '1px solid #e2e8f0',
                          borderRadius: 10,
                          padding: '12px 14px',
                          background: '#fff',
                          cursor: 'pointer',
                          transition: 'border-color 0.15s, box-shadow 0.15s',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 12
                        }}
                        title="Click to resume this saved order"
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                            <span style={{ fontWeight: 800, fontSize: 14, color: '#1d4ed8' }}>{so.reference_no}</span>
                            <span className="badge badge-secondary" style={{ fontSize: 11 }}>{so.item_count} item(s)</span>
                            {cust.orderType && (
                              <span className="badge badge-info" style={{ fontSize: 11 }}>
                                {cust.orderType}{cust.tableNumber ? ` • ${cust.tableNumber}` : ''}
                              </span>
                            )}
                            {cust.name && (
                              <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>• {cust.name}</span>
                            )}
                          </div>
                          <div style={{ fontSize: 12.5, color: '#334155', marginBottom: 4, wordBreak: 'break-word' }}>
                            {itemNames || 'No items'}
                          </div>
                          <div style={{ fontSize: 11, color: '#64748b', display: 'flex', alignItems: 'center', gap: 4 }}>
                            <Clock size={12} /> {new Date(so.created_at).toLocaleString()}
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, flexShrink: 0 }}>
                          <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--red)' }}>
                            {CURRENCY}{parseFloat(so.total_amount || 0).toFixed(2)}
                          </span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              disabled={resumingOrderId === so.id}
                              onClick={(e) => { e.stopPropagation(); handleSelectSavedOrder(so); }}
                            >
                              {resumingOrderId === so.id ? 'Resuming...' : 'Resume'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger"
                              title="Delete saved order"
                              onClick={(e) => handleDeleteSavedOrder(e, so)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Multiple Saved Addresses Selection Modal */}
      {addressPickerModal && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={e => { if (e.target.classList.contains('modal-overlay')) setAddressPickerModal(null) }}>
          <div className="modal" style={{ maxWidth: 420, padding: 0, overflow: 'hidden' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Select Delivery Address</h3>
              <button className="modal-close" onClick={() => setAddressPickerModal(null)}>✕</button>
            </div>
            <div style={{ padding: 16 }}>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '0 0 12px 0' }}>
                Multiple saved addresses found for <strong>{addressPickerModal.customerName}</strong>. Choose which address to use:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '45vh', overflowY: 'auto' }}>
                {addressPickerModal.addresses.map((addr, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setCustomerInfo(prev => ({ ...prev, address: addr }))
                      setAddressPickerModal(null)
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: customerInfo.address === addr ? '#eff6ff' : '#fff',
                      color: '#0f172a',
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer'
                    }}
                  >
                    {addr}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
