import { useState, useEffect, useRef } from 'react'
import { 
  Plus, Edit2, Trash2, Search, Database, RefreshCw, Clock, 
  TrendingDown, Package, AlertTriangle, Settings, MinusCircle, 
  Info, Download, Upload, FileSpreadsheet, X 
} from 'lucide-react'
import toast from 'react-hot-toast'
import axios from '../api'
import * as XLSX from 'xlsx'
import { useAuth } from '../contexts/AuthContext'

const UNITS = ['kg', 'pieces', 'liter', 'g', 'ml', 'packet', 'can', 'box']

export default function StockManagement() {
  const { user } = useAuth()
  const userRole = (user?.role || '').toLowerCase()
  const isAdminOrDev = ['admin', 'developer'].includes(userRole)
  const isStockManager = userRole === 'stock manager'
  const [stockManagerAllowMinus, setStockManagerAllowMinus] = useState(false)
  const canMinusStock = isAdminOrDev || (isStockManager && stockManagerAllowMinus)

  useEffect(() => {
    axios.get('/api/settings/stock_manager_permissions')
      .then(res => {
        if (res.data?.value) setStockManagerAllowMinus(!!res.data.value.allow_minus)
      })
      .catch(() => {})
  }, [])
  const [stockItems, setStockItems] = useState([])
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)

  // 1. Single New/Edit Item Modal (Screenshot 3 - NO PRICING)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editId, setEditId] = useState(null)
  const [formData, setFormData] = useState({ name: '', unit: 'kg', low_stock_threshold: '', enable_auto_deduct: true })

  // Quick Navigation Tabs State & Refs
  const [activeNavTab, setActiveNavTab] = useState('remaining')
  const remainingRef = useRef(null)
  const todayRef = useRef(null)
  const lowStockRef = useRef(null)
  const wasteRef = useRef(null)

  const scrollToSection = (tabKey) => {
    setActiveNavTab(tabKey)
    const map = {
      remaining: remainingRef,
      today: todayRef,
      lowstock: lowStockRef,
      waste: wasteRef
    }
    const targetRef = map[tabKey]
    if (targetRef && targetRef.current) {
      targetRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  // 2. Bulk Add New Items Modal (Screenshot 1)
  const [isBulkAddItemsOpen, setIsBulkAddItemsOpen] = useState(false)
  const [bulkItems, setBulkItems] = useState([
    { id: 1, selected: true, name: '', unit: 'kg', low_stock_threshold: 0 }
  ])
  const bulkItemsFileRef = useRef(null)

  // 3. Bulk Add Daily Stock Modal (Screenshot 2)
  const [isBulkDailyModalOpen, setIsBulkDailyModalOpen] = useState(false)
  const [bulkDailyEntries, setBulkDailyEntries] = useState([])
  const bulkDailyFileRef = useRef(null)

  // 3B. Bulk Remove Remaining Stock Modal
  const [isBulkRemoveModalOpen, setIsBulkRemoveModalOpen] = useState(false)
  const [bulkRemoveEntries, setBulkRemoveEntries] = useState([])
  const [bulkRemoveReason, setBulkRemoveReason] = useState('Bulk Remove Remaining Stock')

  // 4. Single Daily Addition Modal (Preserved for single quick use)
  const [isDailyModalOpen, setIsDailyModalOpen] = useState(false)
  const [dailyData, setDailyData] = useState({ stock_id: '', quantity: '', price_per_unit: '', total_price: '' })

  // 5. Waste & Deductions History & Modals
  const [wasteHistory, setWasteHistory] = useState([])
  const [isEditHistoryModalOpen, setIsEditHistoryModalOpen] = useState(false)
  const [editHistoryData, setEditHistoryData] = useState({ id: '', quantity: '', price_per_unit: '', total_price: '' })
  
  const [isMinusModalOpen, setIsMinusModalOpen] = useState(false)
  const [minusData, setMinusData] = useState({ stock_id: '', stock_history_id: '', quantity: '', reason: '' })
  const [availableBatches, setAvailableBatches] = useState([])
  const [minusStockItem, setMinusStockItem] = useState(null)

  const fetchStock = async () => {
    try {
      const res = await axios.get(`/api/stock?_t=${Date.now()}`)
      const items = Array.isArray(res.data) ? res.data : []
      // Sort latest-first using creation timestamp / ID
      items.sort((a, b) => new Date(b.created_at || b.updated_at || 0) - new Date(a.created_at || a.updated_at || 0) || (b.id - a.id))
      setStockItems(items)
    } catch (err) {
      console.error(err)
      toast.error('Could not load stock items.')
    } 
  }

  const fetchHistory = async () => {
    try {
      const res = await axios.get(`/api/stock/history?_t=${Date.now()}`)
      const hist = Array.isArray(res.data) ? res.data : []
      // Sort latest-first by created_at timestamp
      hist.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0) || (b.id - a.id))
      setHistory(hist)
    } catch (err) {
      console.error(err)
    }
  }

  const fetchWasteHistory = async () => {
    try {
      const res = await axios.get(`/api/stock/waste?_t=${Date.now()}`)
      const waste = Array.isArray(res.data) ? res.data : []
      waste.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0) || (b.id - a.id))
      setWasteHistory(waste)
    } catch (err) {
      console.error(err)
    }
  }

  const loadData = async () => {
    setLoading(true)
    await Promise.all([fetchStock(), fetchHistory(), fetchWasteHistory()])
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  // ==========================================
  // 1. SINGLE NEW/EDIT ITEM (NO PRICING - SCREENSHOT 3)
  // ==========================================
  const handleOpenModal = (item = null) => {
    if (item) {
      setEditId(item.id)
      setFormData({ 
        name: item.name, 
        unit: item.unit || 'kg', 
        low_stock_threshold: item.low_stock_threshold || '',
        enable_auto_deduct: item.enable_auto_deduct !== false
      })
    } else {
      setEditId(null)
      setFormData({ name: '', unit: 'kg', low_stock_threshold: '', enable_auto_deduct: true })
    }
    setIsModalOpen(true)
  }

  const handleCloseModal = () => {
    setIsModalOpen(false)
    setFormData({ name: '', unit: 'kg', low_stock_threshold: '', enable_auto_deduct: true })
    setEditId(null)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.name || !formData.name.trim()) return toast.error('Item Name is required')
    
    setSaving(true)
    try {
      const isEdit = !!editId
      const url = isEdit ? `/api/stock/${editId}` : `/api/stock`
      const method = isEdit ? 'put' : 'post'

      await axios[method](url, {
        name: formData.name.trim(),
        unit: formData.unit,
        low_stock_threshold: parseFloat(formData.low_stock_threshold) || 0,
        enable_auto_deduct: Boolean(formData.enable_auto_deduct)
      })

      toast.success(isEdit ? 'Stock item updated' : 'New stock item created')
      handleCloseModal()
      await loadData()
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setSaving(false)
    }
  }

  // ==========================================
  // 2. BULK ADD NEW ITEMS (SCREENSHOT 1)
  // ==========================================
  const openBulkAddItemsModal = () => {
    setBulkItems([
      { id: Date.now(), selected: true, name: '', unit: 'kg', low_stock_threshold: 0 }
    ])
    setIsBulkAddItemsOpen(true)
  }

  const addBulkRow = () => {
    setBulkItems(prev => [
      ...prev,
      { id: Date.now() + Math.random(), selected: true, name: '', unit: 'kg', low_stock_threshold: 0 }
    ])
  }

  const removeBulkRow = (id) => {
    if (bulkItems.length <= 1) {
      setBulkItems([{ id: Date.now(), selected: true, name: '', unit: 'kg', low_stock_threshold: 0 }])
      return
    }
    setBulkItems(prev => prev.filter(r => r.id !== id))
  }

  const handleBulkItemChange = (id, field, value) => {
    setBulkItems(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r))
  }

  const toggleSelectAllBulkItems = (checked) => {
    setBulkItems(prev => prev.map(r => ({ ...r, selected: checked })))
  }

  const downloadBulkItemsTemplate = () => {
    const templateData = [
      { 'Item Name': 'Chicken Breast', 'Unit': 'kg', 'Low Stock Alert': 5 },
      { 'Item Name': 'Mozzarella Cheese', 'Unit': 'kg', 'Low Stock Alert': 3 },
      { 'Item Name': 'Mineral Water 500ml', 'Unit': 'pieces', 'Low Stock Alert': 24 }
    ]
    const ws = XLSX.utils.json_to_sheet(templateData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Inventory Template')
    XLSX.writeFile(wb, 'Bulk_Add_Inventory_Items_Template.xlsx')
  }

  const importBulkItemsFile = (e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target.result)
        const workbook = XLSX.read(data, { type: 'array' })
        const sheetName = workbook.SheetNames[0]
        const sheet = workbook.Sheets[sheetName]
        const json = XLSX.utils.sheet_to_json(sheet)
        if (!json || json.length === 0) {
          return toast.error('No data found in uploaded file')
        }
        const newRows = json.map((row, idx) => {
          const name = row['Item Name'] || row['item_name'] || row['Name'] || row['name'] || ''
          const unit = row['Unit'] || row['unit'] || 'kg'
          const threshold = row['Low Stock Alert'] || row['low_stock_alert'] || row['Min Stock Alert'] || row['Low Stock'] || 0
          return {
            id: Date.now() + idx,
            selected: true,
            name: String(name).trim(),
            unit: String(unit).trim() || 'kg',
            low_stock_threshold: parseFloat(threshold) || 0
          }
        }).filter(r => r.name.length > 0)

        if (newRows.length === 0) {
          return toast.error('Could not find any valid items with an Item Name in file')
        }
        setBulkItems(newRows)
        toast.success(`Imported ${newRows.length} item(s) from template`)
      } catch (err) {
        console.error(err)
        toast.error('Failed to parse Excel file')
      }
    }
    reader.readAsArrayBuffer(file)
    e.target.value = ''
  }

  const handleBulkItemsSubmit = async () => {
    const validRows = bulkItems.filter(i => i.selected && i.name && i.name.trim().length > 0)
    if (validRows.length === 0) {
      return toast.error('Please enter and select at least one item name')
    }

    // Check duplicate names in submitted rows
    const names = validRows.map(r => r.name.trim().toLowerCase())
    const uniqueNames = new Set(names)
    if (uniqueNames.size !== names.length) {
      return toast.error('Duplicate item names detected in your list. Each item name must be unique.')
    }

    setSaving(true)
    try {
      const payload = validRows.map(r => ({
        name: r.name.trim(),
        unit: r.unit || 'kg',
        low_stock_threshold: parseFloat(r.low_stock_threshold) || 0
      }))

      const res = await axios.post('/api/stock/bulk', { items: payload })
      toast.success(`Successfully saved ${res.data.count} new stock item(s)`)
      setIsBulkAddItemsOpen(false)
      await loadData()
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setSaving(false)
    }
  }

  const bulkNewItemsCount = bulkItems.filter(i => i.selected && i.name && i.name.trim().length > 0).length

  // ==========================================
  // 3. BULK ADD DAILY STOCK (SCREENSHOT 2)
  // ==========================================
  const openBulkDailyModal = () => {
    const initial = stockItems.map(s => ({
      stock_id: s.id,
      name: s.name,
      unit: s.unit,
      selected: false,
      quantity: '',
      total_price: '',
      price_per_unit: ''
    }))
    setBulkDailyEntries(initial)
    setIsBulkDailyModalOpen(true)
  }

  const handleBulkDailyChange = (stock_id, field, value) => {
    setBulkDailyEntries(prev => prev.map(item => {
      if (item.stock_id !== stock_id) return item
      const updated = { ...item, [field]: value }

      if (field === 'quantity') {
        const q = parseFloat(value) || 0
        const t = parseFloat(updated.total_price) || 0
        if (q > 0 && t > 0) {
          updated.price_per_unit = (t / q).toFixed(2)
        } else if (q > 0 && updated.price_per_unit && !t) {
          updated.total_price = (q * parseFloat(updated.price_per_unit)).toFixed(2)
        }
      } else if (field === 'total_price') {
        const t = parseFloat(value) || 0
        const q = parseFloat(updated.quantity) || 0
        if (q > 0) {
          updated.price_per_unit = (t / q).toFixed(2)
        }
      } else if (field === 'price_per_unit') {
        const p = parseFloat(value) || 0
        const q = parseFloat(updated.quantity) || 0
        if (q > 0) {
          updated.total_price = (q * p).toFixed(2)
        }
      }

      // Auto select if user enters quantity or total price
      if ((parseFloat(updated.quantity) > 0 || parseFloat(updated.total_price) > 0) && !updated.selected) {
        updated.selected = true
      }

      return updated
    }))
  }

  const toggleBulkDailySelect = (stock_id) => {
    setBulkDailyEntries(prev => prev.map(item => 
      item.stock_id === stock_id ? { ...item, selected: !item.selected } : item
    ))
  }

  const toggleSelectAllBulkDaily = (selectAll) => {
    setBulkDailyEntries(prev => prev.map(item => ({ ...item, selected: selectAll })))
  }

  const downloadBulkDailyTemplate = () => {
    const templateData = stockItems.map(item => ({
      'Item Name': item.name,
      'Quantity': '',
      'Total Price': '',
      'Price Per Unit': item.price_per_unit ? Number(item.price_per_unit).toFixed(2) : ''
    }))
    const ws = XLSX.utils.json_to_sheet(templateData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Stock Template')
    XLSX.writeFile(wb, 'Bulk_Add_Daily_Stock_Template.xlsx')
  }

  const importBulkDailyFile = (e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target.result)
        const workbook = XLSX.read(data, { type: 'array' })
        const sheetName = workbook.SheetNames[0]
        const sheet = workbook.Sheets[sheetName]
        const json = XLSX.utils.sheet_to_json(sheet)
        if (!json || json.length === 0) {
          return toast.error('No data found in uploaded file')
        }

        let matchCount = 0
        setBulkDailyEntries(prev => prev.map(entry => {
          const matched = json.find(row => {
            const rowName = row['Item Name'] || row['item_name'] || row['Stock Item'] || row['Name'] || ''
            return String(rowName).trim().toLowerCase() === entry.name.trim().toLowerCase()
          })
          if (matched) {
            const qty = matched['Quantity'] || matched['qty'] || ''
            const total = matched['Total Price'] || matched['total_price'] || matched['Total Cost'] || ''
            const pricePerUnit = matched['Price Per Unit'] || matched['price_per_unit'] || matched['Price/Unit'] || ''
            const q = parseFloat(qty) || 0
            let t = parseFloat(total) || 0
            let p = parseFloat(pricePerUnit) || 0
            if (q > 0 && t > 0) p = (t / q).toFixed(2)
            else if (q > 0 && p > 0 && !t) t = (q * p).toFixed(2)
            matchCount++
            return {
              ...entry,
              quantity: q > 0 ? String(q) : entry.quantity,
              total_price: t > 0 ? String(t) : entry.total_price,
              price_per_unit: p > 0 ? String(p) : entry.price_per_unit,
              selected: q > 0
            }
          }
          return entry
        }))

        toast.success(`Updated stock data for ${matchCount} items from file`)
      } catch (err) {
        console.error(err)
        toast.error('Failed to parse Excel file')
      }
    }
    reader.readAsArrayBuffer(file)
    e.target.value = ''
  }

  const handleBulkDailySubmit = async () => {
    const selected = bulkDailyEntries.filter(e => e.selected && parseFloat(e.quantity) > 0)
    if (selected.length === 0) {
      return toast.error('Please select and enter quantity for at least one item')
    }
    for (const item of selected) {
      if (isNaN(parseFloat(item.total_price)) || parseFloat(item.total_price) < 0) {
        return toast.error(`Please enter a valid Total Price for ${item.name}`)
      }
    }

    setSaving(true)
    try {
      const payload = selected.map(e => ({
        stock_id: e.stock_id,
        quantity: parseFloat(e.quantity),
        total_price: parseFloat(e.total_price) || 0,
        price_per_unit: parseFloat(e.price_per_unit) || (parseFloat(e.quantity) > 0 ? parseFloat((parseFloat(e.total_price) / parseFloat(e.quantity)).toFixed(2)) : 0)
      }))

      const res = await axios.post('/api/stock/bulk-add-daily', { entries: payload })
      toast.success(`Successfully saved stock for ${res.data.count} item(s)`)
      setIsBulkDailyModalOpen(false)
      await loadData()
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setSaving(false)
    }
  }

  // ==========================================
  // 3B. BULK REMOVE REMAINING STOCK
  // ==========================================
  const openBulkRemoveModal = () => {
    const available = stockItems.map(s => {
      const rem = parseFloat(s.quantity) || 0
      return {
        stock_id: s.id,
        name: s.name,
        unit: s.unit,
        current_remaining: rem,
        selected: false,
        remove_qty: '',
        in_hand_qty: ''
      }
    })
    setBulkRemoveEntries(available)
    setBulkRemoveReason('Bulk Remove Remaining Stock')
    setIsBulkRemoveModalOpen(true)
  }

  const handleBulkRemoveChange = (stock_id, field, value) => {
    setBulkRemoveEntries(prev => prev.map(item => {
      if (item.stock_id !== stock_id) return item
      const rem = item.current_remaining
      const updated = { ...item }

      if (field === 'remove_qty') {
        updated.remove_qty = value
        if (value === '') {
          updated.in_hand_qty = ''
          updated.selected = false
        } else {
          const r = parseFloat(value)
          if (!isNaN(r) && r >= 0) {
            const newInHand = Math.max(0, parseFloat((rem - r).toFixed(3)))
            updated.in_hand_qty = String(newInHand)
            updated.selected = r > 0
          }
        }
      } else if (field === 'in_hand_qty') {
        updated.in_hand_qty = value
        if (value === '') {
          updated.remove_qty = ''
          updated.selected = false
        } else {
          const ih = parseFloat(value)
          if (!isNaN(ih) && ih >= 0) {
            const calcRemove = Math.max(0, parseFloat((rem - ih).toFixed(3)))
            updated.remove_qty = String(calcRemove)
            updated.selected = calcRemove > 0
          }
        }
      }

      return updated
    }))
  }

  const toggleBulkRemoveSelect = (stock_id) => {
    setBulkRemoveEntries(prev => prev.map(item =>
      item.stock_id === stock_id ? { ...item, selected: !item.selected } : item
    ))
  }

  const toggleSelectAllBulkRemove = (selectAll) => {
    setBulkRemoveEntries(prev => prev.map(item => ({ ...item, selected: item.current_remaining > 0 ? selectAll : false })))
  }

  const handleFillZeroAllBulkRemove = () => {
    setBulkRemoveEntries(prev => prev.map(item => {
      if (item.current_remaining <= 0) {
        return { ...item, selected: false, remove_qty: '', in_hand_qty: '' }
      }
      return {
        ...item,
        selected: true,
        remove_qty: String(item.current_remaining),
        in_hand_qty: '0'
      }
    }))
  }

  const bulkRemoveSelectedCount = bulkRemoveEntries.filter(e => e.selected && parseFloat(e.remove_qty) > 0).length

  const handleBulkRemoveSubmit = async () => {
    const selected = bulkRemoveEntries.filter(e => e.selected && parseFloat(e.remove_qty) > 0)
    if (selected.length === 0) {
      return toast.error('Please enter Remove Qty or In Hand Qty for at least one item')
    }
    for (const item of selected) {
      const rq = parseFloat(item.remove_qty)
      if (isNaN(rq) || rq <= 0) {
        return toast.error(`Invalid remove quantity for ${item.name}`)
      }
      if (rq > item.current_remaining + 0.0001) {
        return toast.error(`Remove quantity (${rq}) exceeds remaining stock (${item.current_remaining}) for ${item.name}`)
      }
    }

    setSaving(true)
    try {
      const payload = selected.map(e => ({
        stock_id: e.stock_id,
        quantity: parseFloat(e.remove_qty),
        reason: bulkRemoveReason
      }))
      const res = await axios.post('/api/stock/bulk-minus', { entries: payload, reason: bulkRemoveReason })
      toast.success(res.data?.message || `Removed stock for ${res.data.count} item(s)`)
      setIsBulkRemoveModalOpen(false)
      await loadData()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to remove remaining stock')
    } finally {
      setSaving(false)
    }
  }

  const bulkDailySelectedCount = bulkDailyEntries.filter(e => e.selected && parseFloat(e.quantity) > 0).length

  // ==========================================
  // 4. SINGLE DAILY STOCK (PRESERVED)
  // ==========================================
  const updateDailyPricing = (field, value) => {
    const newData = { ...dailyData, [field]: value }
    if (field === 'quantity' || field === 'price_per_unit') {
      const q = parseFloat(field === 'quantity' ? value : dailyData.quantity) || 0
      const p = parseFloat(field === 'price_per_unit' ? value : dailyData.price_per_unit) || 0
      newData.total_price = (q * p).toFixed(2)
    } else if (field === 'total_price') {
      const t = parseFloat(value) || 0
      const q = parseFloat(dailyData.quantity) || 0
      if (q > 0) newData.price_per_unit = (t / q).toFixed(2)
    }
    setDailyData(newData)
  }

  const handleDailySubmit = async (e) => {
    e.preventDefault()
    if (!dailyData.stock_id || !dailyData.quantity || !dailyData.total_price) {
      return toast.error('Please fill all required fields')
    }

    setSaving(true)
    try {
      await axios.post('/api/stock/add-daily', {
        stock_id: parseInt(dailyData.stock_id),
        quantity: parseFloat(dailyData.quantity),
        price_per_unit: parseFloat(dailyData.price_per_unit),
        total_price: parseFloat(dailyData.total_price)
      })

      toast.success('Stock added successfully')
      setIsDailyModalOpen(false)
      setDailyData({ stock_id: '', quantity: '', price_per_unit: '', total_price: '' })
      await loadData()
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setSaving(false)
    }
  }

  // ==========================================
  // 5. DELETE & HISTORY HANDLERS
  // ==========================================
  const handleDelete = (id) => {
    toast((t) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 200 }}>
        <span style={{ fontWeight: 500 }}>Delete this stock item?</span>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 5 }}>
          <button className="btn btn-sm btn-secondary" onClick={() => toast.dismiss(t.id)}>Cancel</button>
          <button className="btn btn-sm btn-danger" onClick={async () => {
            toast.dismiss(t.id)
            try {
              await axios.delete(`/api/stock/${id}`)
              toast.success('Stock item deleted')
              await fetchStock()
            } catch (err) {
              toast.error(err?.response?.data?.error || err.message)
            }
          }}>Confirm Delete</button>
        </div>
      </div>
    ), { duration: Infinity, id: 'delete-confirm' })
  }

  const handleEditHistorySubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      await axios.put(`/api/stock/history/${editHistoryData.id}`, {
        quantity: parseFloat(editHistoryData.quantity),
        price_per_unit: parseFloat(editHistoryData.price_per_unit),
        total_price: parseFloat(editHistoryData.total_price)
      })
      toast.success('History record updated')
      setIsEditHistoryModalOpen(false)
      await loadData()
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteHistory = (id) => {
    toast((t) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 200 }}>
        <span style={{ fontWeight: 500 }}>Delete this stock history and revert stock?</span>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 5 }}>
          <button className="btn btn-sm btn-secondary" onClick={() => toast.dismiss(t.id)}>Cancel</button>
          <button className="btn btn-sm btn-danger" onClick={async () => {
            toast.dismiss(t.id)
            try {
              await axios.delete(`/api/stock/history/${id}`)
              toast.success('History deleted')
              await loadData()
            } catch (err) {
              toast.error(err?.response?.data?.error || err.message)
            }
          }}>Confirm Delete</button>
        </div>
      </div>
    ), { duration: Infinity, id: 'delete-history-confirm' })
  }

  const openMinusModal = async (stockItem) => {
    try {
      const res = await axios.get(`/api/stock/${stockItem.id}/batches`)
      setAvailableBatches(res.data)
      setMinusStockItem(stockItem)
      setMinusData({ stock_id: stockItem.id, stock_history_id: '', quantity: '', reason: '' })
      setIsMinusModalOpen(true)
    } catch {
      toast.error('Could not fetch batches')
    }
  }

  const handleMinusSubmit = async (e) => {
    e.preventDefault()
    if (!minusData.quantity || !minusData.reason) return toast.error('Quantity and reason required')
    const deductQty = parseFloat(minusData.quantity)
    if (deductQty <= 0) return toast.error('Quantity must be greater than 0')
    
    const currentQty = parseFloat(minusStockItem?.quantity || 0)
    if (deductQty > currentQty) {
      return toast.error(`Cannot deduct ${deductQty}. Only ${currentQty.toFixed(3)} of ${minusStockItem?.name} remaining.`)
    }

    if (minusData.stock_history_id) {
      const selectedBatch = availableBatches.find(b => b.id === parseInt(minusData.stock_history_id))
      if (selectedBatch && deductQty > parseFloat(selectedBatch.remaining_quantity)) {
        return toast.error(`Cannot deduct ${deductQty} from this batch. Only ${parseFloat(selectedBatch.remaining_quantity).toFixed(3)} remaining in that batch.`)
      }
    }

    setSaving(true)
    try {
      await axios.post('/api/stock/minus', minusData)
      toast.success('Stock deducted successfully')
      setIsMinusModalOpen(false)
      await loadData()
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setSaving(false)
    }
  }

  const filteredItems = stockItems.filter(item => 
    item.name.toLowerCase().includes(search.toLowerCase())
  )

  const lowStockItems = stockItems.filter(item => 
    parseFloat(item.quantity) <= parseFloat(item.low_stock_threshold) && parseFloat(item.low_stock_threshold) > 0
  )

  const selectedStockForDaily = stockItems.find(s => s.id === parseInt(dailyData.stock_id))

  return (
    <>
      {/* Toolbar */}
      <div className="inventory-toolbar">
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)' }} />
          <input
            type="text"
            placeholder="Search stock..."
            style={{ paddingLeft: 34 }}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="inventory-toolbar-actions" style={{ marginLeft: 'auto', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={() => loadData()}>
            <RefreshCw size={18} /> Refresh
          </button>
          
          {/* Bulk Add Daily Stock (Purple - Screenshot 2) */}
          <button 
            className="btn btn-primary" 
            style={{ background: 'linear-gradient(135deg, #6366f1 0%, #7c3aed 100%)', color: 'white', border: 'none', boxShadow: '0 4px 12px rgba(99, 102, 241, 0.25)' }} 
            onClick={openBulkDailyModal}
          >
            <Database size={18} /> Bulk Add Daily Stock
          </button>

          {/* Remove Remaining Stock (Bulk Minus / In-Hand) */}
          {canMinusStock && (
            <button 
              className="btn btn-primary" 
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)', color: 'white', border: 'none', boxShadow: '0 4px 12px rgba(239, 68, 68, 0.25)' }} 
              onClick={openBulkRemoveModal}
            >
              <MinusCircle size={18} /> Remove Remaining Stock
            </button>
          )}

          {/* Bulk Add New Items (Orange - Screenshot 1) */}
          <button 
            className="btn btn-primary" 
            style={{ background: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)', color: 'white', border: 'none', boxShadow: '0 4px 12px rgba(249, 115, 22, 0.25)' }} 
            onClick={openBulkAddItemsModal}
          >
            <Plus size={18} /> Bulk Add Items
          </button>

          {/* Single Create New Stock Item (Warm Yellow/Gold - Screenshot 3) */}
          <button 
            className="btn btn-primary" 
            style={{ background: '#e5a50a', color: '#1e1e1e', border: 'none', fontWeight: 600, boxShadow: '0 4px 12px rgba(229, 165, 10, 0.25)' }} 
            onClick={() => handleOpenModal()}
          >
            <Package size={18} /> New Stock Item
          </button>
        </div>
      </div>

      {/* Stock Section Quick Navigation Bar */}
      <div className="stock-nav-bar">
        <button 
          type="button"
          className={`stock-nav-btn ${activeNavTab === 'remaining' ? 'active' : ''}`}
          onClick={() => scrollToSection('remaining')}
        >
          <Database size={15} /> Remaining Stock ({stockItems.length})
          {lowStockItems.length > 0 && (
            <span className="badge badge-danger low-stock-pulse" style={{ padding: '2px 6px', fontSize: 10, marginLeft: 4 }}>
              {lowStockItems.length} Low
            </span>
          )}
        </button>
        <button 
          type="button"
          className={`stock-nav-btn ${activeNavTab === 'today' ? 'active' : ''}`}
          onClick={() => scrollToSection('today')}
        >
          <Clock size={15} /> Today Added Stock ({history.length})
        </button>
        <button 
          type="button"
          className={`stock-nav-btn ${activeNavTab === 'lowstock' ? 'active' : ''}`}
          onClick={() => scrollToSection('lowstock')}
        >
          <AlertTriangle size={15} color={lowStockItems.length > 0 ? '#dc2626' : undefined} className={lowStockItems.length > 0 ? 'low-stock-pulse' : ''} /> Low Stock ({lowStockItems.length})
          {lowStockItems.length > 0 && (
            <span className="badge badge-danger low-stock-pulse" style={{ padding: '2px 6px', fontSize: 10, marginLeft: 4 }}>
              Alert
            </span>
          )}
        </button>
        <button 
          type="button"
          className={`stock-nav-btn ${activeNavTab === 'waste' ? 'active' : ''}`}
          onClick={() => scrollToSection('waste')}
        >
          <MinusCircle size={15} /> Wastage ({wasteHistory.length})
        </button>
      </div>

      {/* Main Stock Table */}
      <div className="card" ref={remainingRef} style={{ padding: 0, marginBottom: 30 }}>
        <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Database size={18} color="var(--primary)" />
            <h3 style={{ fontSize: 16 }}>Remaining Stock Inventory</h3>
          </div>
          {lowStockItems.length > 0 && (
            <span className="badge badge-danger low-stock-pulse" style={{ background: '#dc2626', color: 'white', padding: '4px 10px', fontSize: 11, borderRadius: 20 }}>
              <AlertTriangle size={13} style={{ marginRight: 4 }} /> {lowStockItems.length} Low Stock Alert{lowStockItems.length > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* Low Stock Alert directly inside Remaining Stock section at the top */}
        {lowStockItems.length > 0 && (
          <div style={{ padding: '12px 20px', background: 'rgba(239, 68, 68, 0.08)', borderBottom: '1px solid rgba(239, 68, 68, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#dc2626', fontSize: 13 }}>
              <AlertTriangle size={18} color="#dc2626" className="low-stock-pulse" />
              <span style={{ fontWeight: 700 }}>Low Stock Alert:</span>
              <span style={{ fontWeight: 500, color: '#b91c1c' }}>
                {lowStockItems.map(i => `${i.name} (${Number(i.quantity).toFixed(2)} ${i.unit})`).join(', ')}
              </span>
            </div>
            <span style={{ fontSize: 12, color: '#dc2626', fontWeight: 600 }}>
              Restock recommended
            </span>
          </div>
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item Name</th>
                <th>Unit</th>
                <th>Remaining Quantity</th>
                <th>Min. Threshold</th>
                <th>Price per Unit</th>
                <th>Last Updated</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading
                ? Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: 7 }).map((__, j) => (
                        <td key={j}><div className="skeleton" style={{ height: 18, width: '80%', borderRadius: 4 }} /></td>
                      ))}
                    </tr>
                  ))
                : filteredItems.map(item => {
                    const isLow = parseFloat(item.quantity) <= parseFloat(item.low_stock_threshold) && parseFloat(item.low_stock_threshold) > 0;
                    return (
                      <tr 
                        key={item.id} 
                        style={isLow ? { background: 'rgba(239, 68, 68, 0.06)', borderLeft: '3px solid #dc2626' } : {}}
                      >
                        <td style={{ fontWeight: 600, color: isLow ? '#dc2626' : 'inherit' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {item.name}
                            {item.enable_auto_deduct === false && (
                              <span className="badge badge-warning" style={{ fontSize: 10, padding: '1px 6px' }} title="Manual Stock Deduction Only">
                                Manual
                              </span>
                            )}
                          </div>
                        </td>
                        <td><span className="badge badge-info">{item.unit}</span></td>
                        <td style={{ fontWeight: 'bold', color: isLow ? '#dc2626' : 'var(--text-main)' }}>
                          {Number(item.quantity).toFixed(3)} {item.unit}
                          {isLow && (
                            <span 
                              className="badge badge-danger low-stock-pulse" 
                              style={{ marginLeft: 8, fontSize: 10, background: '#dc2626', color: 'white', padding: '2px 8px', borderRadius: 12, verticalAlign: 'middle' }}
                            >
                              <AlertTriangle size={11} style={{ marginRight: 3 }} /> LOW STOCK
                            </span>
                          )}
                        </td>
                        <td style={{ color: 'var(--text-muted)' }}>
                          {item.low_stock_threshold > 0 ? `${Number(item.low_stock_threshold).toFixed(3)} ${item.unit}` : 'Not set'}
                        </td>
                        <td style={{ color: 'var(--green)', fontWeight: 600 }}>Rs {Number(item.price_per_unit).toFixed(2)}</td>
                        <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                          {new Date(item.updated_at || item.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                              <button className="btn btn-sm btn-secondary" title="Edit Item Details" onClick={() => handleOpenModal(item)}><Settings size={14} /></button>
                              {canMinusStock && (
                                <button className="btn btn-sm" style={{ background: '#ff9800', color: 'white', border: 'none' }} title="Deduct Waste / Minus" onClick={() => openMinusModal(item)}><MinusCircle size={14} /></button>
                              )}
                              {isAdminOrDev && (
                                <button className="btn btn-sm btn-danger" title="Delete Item" onClick={() => handleDelete(item.id)}><Trash2 size={14} /></button>
                              )}
                            </div>
                        </td>
                      </tr>
                    );
                  })
              }
              {!loading && filteredItems.length === 0 && (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No stock items found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Today's Stock History */}
      <div className="card" ref={todayRef} style={{ padding: 0 }}>
        <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Clock size={18} color="var(--green)" />
          <h3 style={{ fontSize: 16 }}>Today's Stock Added</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Stock Item</th>
                <th>Quantity Added</th>
                <th>Price per Unit</th>
                <th>Total Cost</th>
                <th>Time Added</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: 20 }}>Loading history...</td></tr>
              ) : history.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No stock added today.</td></tr>
              ) : (
                history.map(h => (
                  <tr key={h.id}>
                    <td style={{ fontWeight: 500 }}>{h.stock_name}</td>
                    <td><span className="badge badge-success">+{Number(h.quantity).toFixed(3)} {h.unit}</span></td>
                    <td>Rs {Number(h.price_per_unit).toFixed(2)}</td>
                    <td style={{ fontWeight: 'bold', color: 'var(--primary)' }}>Rs {Number(h.total_price).toFixed(2)}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                      {new Date(h.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button className="btn btn-sm btn-secondary" onClick={() => {
                          setEditHistoryData({ id: h.id, quantity: h.quantity, price_per_unit: h.price_per_unit, total_price: h.total_price });
                          setIsEditHistoryModalOpen(true);
                        }}><Edit2 size={14} /></button>
                        <button className="btn btn-sm btn-danger" onClick={() => handleDeleteHistory(h.id)}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 3. LOW STOCK SECTION (Filtered Real-Time View)                 */}
      {/* ============================================================== */}
      <div className="card" ref={lowStockRef} style={{ padding: 0, marginTop: 30, border: lowStockItems.length > 0 ? '1px solid rgba(239, 68, 68, 0.35)' : undefined }}>
        <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, background: lowStockItems.length > 0 ? 'rgba(239, 68, 68, 0.05)' : undefined }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={18} color="#dc2626" className={lowStockItems.length > 0 ? 'low-stock-pulse' : ''} />
            <h3 style={{ fontSize: 16, color: lowStockItems.length > 0 ? '#dc2626' : 'inherit' }}>
              Low Stock Items ({lowStockItems.length})
            </h3>
          </div>
          {lowStockItems.length > 0 ? (
            <span className="badge badge-danger low-stock-pulse" style={{ background: '#dc2626', color: 'white', padding: '4px 10px', fontSize: 11, borderRadius: 20 }}>
              Action Required: {lowStockItems.length} item{lowStockItems.length > 1 ? 's' : ''} below threshold
            </span>
          ) : (
            <span className="badge badge-success" style={{ background: '#16a34a', color: 'white', padding: '4px 10px', fontSize: 11, borderRadius: 20 }}>
              ✓ All Stock Levels Healthy
            </span>
          )}
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item Name</th>
                <th>Unit</th>
                <th>Remaining Quantity</th>
                <th>Min. Threshold</th>
                <th>Deficit</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {lowStockItems.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 30, color: 'var(--text-muted)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 14, fontWeight: 600, color: '#16a34a' }}>✓ All stock levels are sufficient!</span>
                      <span style={{ fontSize: 12 }}>No items are currently below their minimum stock threshold.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                lowStockItems.map(item => {
                  const rem = parseFloat(item.quantity) || 0;
                  const thresh = parseFloat(item.low_stock_threshold) || 0;
                  const deficit = Math.max(0, thresh - rem);
                  return (
                    <tr key={item.id} style={{ background: 'rgba(239, 68, 68, 0.04)' }}>
                      <td style={{ fontWeight: 600, color: '#dc2626' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <AlertTriangle size={14} color="#dc2626" className="low-stock-pulse" />
                          {item.name}
                        </div>
                      </td>
                      <td><span className="badge badge-info">{item.unit}</span></td>
                      <td style={{ fontWeight: 'bold', color: '#dc2626' }}>
                        {Number(item.quantity).toFixed(3)} {item.unit}
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>
                        {Number(item.low_stock_threshold).toFixed(3)} {item.unit}
                      </td>
                      <td style={{ fontWeight: 600, color: '#b91c1c' }}>
                        -{deficit.toFixed(3)} {item.unit}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                          <button 
                            className="btn btn-sm btn-primary"
                            style={{ background: '#16a34a', borderColor: '#16a34a', fontSize: 12, padding: '4px 10px' }}
                            onClick={() => {
                              setDailyData({
                                stock_id: item.id,
                                quantity: deficit > 0 ? deficit.toFixed(2) : '1',
                                price_per_unit: item.price_per_unit || '',
                                total_price: ''
                              });
                              setIsDailyModalOpen(true);
                            }}
                          >
                            <Plus size={13} /> Add Stock
                          </button>
                          <button 
                            className="btn btn-sm btn-secondary" 
                            style={{ padding: '4px 8px' }}
                            onClick={() => handleOpenModal(item)}
                          >
                            <Edit2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ============================================================== */}
      {/* SCREENSHOT 1: BULK ADD NEW ITEMS (INVENTORY) MODAL             */}
      {/* ============================================================== */}
      {isBulkAddItemsOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsBulkAddItemsOpen(false) }}>
          <div className="modal-bulk-container">
            {/* Orange Gradient Header */}
            <div className="modal-header-orange">
              <div className="modal-header-title">
                <Database size={22} color="white" />
                <span>Bulk Add New Items (Inventory)</span>
              </div>
              <button className="modal-close-translucent" onClick={() => setIsBulkAddItemsOpen(false)}>
                <X size={18} />
              </button>
            </div>

            {/* Sub-bar with Excel actions */}
            <div className="bulk-subbar">
              <div className="bulk-subbar-left">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: '#16a34a' }}>
                  <FileSpreadsheet size={16} /> Excel
                </span>
                <button type="button" className="bulk-excel-btn" onClick={downloadBulkItemsTemplate}>
                  <Download size={15} /> Download Template
                </button>
                <label className="bulk-excel-btn" style={{ margin: 0, cursor: 'pointer' }}>
                  <Upload size={15} /> Import File
                  <input 
                    type="file" 
                    ref={bulkItemsFileRef} 
                    style={{ display: 'none' }} 
                    accept=".xlsx, .xls, .csv" 
                    onChange={importBulkItemsFile} 
                  />
                </label>
              </div>
              <div className="bulk-subbar-hint">
                Columns: Item Name, Unit, Low Stock Alert
              </div>
            </div>

            {/* Table */}
            <div className="bulk-table-wrap">
              <table className="bulk-table">
                <thead>
                  <tr>
                    <th style={{ width: 60, textAlign: 'center' }}>
                      <input 
                        type="checkbox" 
                        checked={bulkItems.length > 0 && bulkItems.every(r => r.selected)} 
                        onChange={e => toggleSelectAllBulkItems(e.target.checked)} 
                        style={{ cursor: 'pointer', width: 16, height: 16 }}
                      />
                    </th>
                    <th>NEW ITEM NAME *</th>
                    <th style={{ width: 160 }}>UNIT</th>
                    <th style={{ width: 140 }}>LOW STOCK</th>
                    <th style={{ width: 50, textAlign: 'center' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {bulkItems.map((row) => (
                    <tr key={row.id}>
                      <td style={{ textAlign: 'center' }}>
                        <input 
                          type="checkbox" 
                          checked={row.selected} 
                          onChange={e => handleBulkItemChange(row.id, 'selected', e.target.checked)} 
                          style={{ cursor: 'pointer', width: 16, height: 16 }}
                        />
                      </td>
                      <td>
                        <input 
                          type="text" 
                          className="bulk-input" 
                          placeholder="Item Name" 
                          value={row.name} 
                          onChange={e => handleBulkItemChange(row.id, 'name', e.target.value)} 
                        />
                      </td>
                      <td>
                        <select 
                          className="bulk-select" 
                          value={row.unit} 
                          onChange={e => handleBulkItemChange(row.id, 'unit', e.target.value)}
                        >
                          {UNITS.map(u => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input 
                          type="number" 
                          step="any" 
                          min="0"
                          className="bulk-input" 
                          value={row.low_stock_threshold} 
                          onChange={e => handleBulkItemChange(row.id, 'low_stock_threshold', e.target.value)} 
                        />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button 
                          type="button" 
                          style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 4 }}
                          onClick={() => removeBulkRow(row.id)}
                          title="Remove row"
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <button type="button" className="btn-add-row" onClick={addBulkRow}>
                <Plus size={16} /> Add Row
              </button>
            </div>

            {/* Footer */}
            <div className="bulk-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setIsBulkAddItemsOpen(false)}>
                Cancel
              </button>
              <button 
                type="button" 
                className="btn-bulk-save-orange" 
                onClick={handleBulkItemsSubmit} 
                disabled={saving || bulkNewItemsCount === 0}
              >
                {saving ? 'Saving...' : `Save ${bulkNewItemsCount} New Item(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* SCREENSHOT 2: BULK ADD DAILY STOCK MODAL                        */}
      {/* ============================================================== */}
      {isBulkDailyModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsBulkDailyModalOpen(false) }}>
          <div className="modal-bulk-container">
            {/* Purple Gradient Header */}
            <div className="modal-header-purple">
              <div className="modal-header-title">
                <Database size={22} color="white" />
                <span>Bulk Add Daily Stock</span>
              </div>
              <button className="modal-close-translucent" onClick={() => setIsBulkDailyModalOpen(false)}>
                <X size={18} />
              </button>
            </div>

            {/* Sub-bar with Excel actions */}
            <div className="bulk-subbar">
              <div className="bulk-subbar-left">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: '#16a34a' }}>
                  <FileSpreadsheet size={16} /> Excel
                </span>
                <button type="button" className="bulk-excel-btn" onClick={downloadBulkDailyTemplate}>
                  <Download size={15} /> Download Template
                </button>
                <label className="bulk-excel-btn" style={{ margin: 0, cursor: 'pointer' }}>
                  <Upload size={15} /> Import File
                  <input 
                    type="file" 
                    ref={bulkDailyFileRef} 
                    style={{ display: 'none' }} 
                    accept=".xlsx, .xls, .csv" 
                    onChange={importBulkDailyFile} 
                  />
                </label>
              </div>
              <div className="bulk-subbar-hint">
                Columns: Item Name, Quantity, Total Price, Price Per Unit
              </div>
            </div>

            {/* Scrollable Table */}
            <div className="bulk-table-wrap">
              <table className="bulk-table">
                <thead>
                  <tr>
                    <th style={{ width: 70, textAlign: 'center' }}>
                      <input 
                        type="checkbox" 
                        checked={bulkDailyEntries.length > 0 && bulkDailyEntries.every(r => r.selected)} 
                        onChange={e => toggleSelectAllBulkDaily(e.target.checked)} 
                        style={{ cursor: 'pointer', width: 16, height: 16 }}
                      />
                    </th>
                    <th>STOCK ITEM</th>
                    <th style={{ width: 160 }}>QUANTITY *</th>
                    <th style={{ width: 160 }}>TOTAL PRICE *</th>
                    <th style={{ width: 140 }}>PRICE/UNIT</th>
                  </tr>
                </thead>
                <tbody>
                  {bulkDailyEntries.map((entry) => (
                    <tr key={entry.stock_id}>
                      <td style={{ textAlign: 'center' }}>
                        <input 
                          type="checkbox" 
                          checked={entry.selected} 
                          onChange={() => toggleBulkDailySelect(entry.stock_id)} 
                          style={{ cursor: 'pointer', width: 16, height: 16 }}
                        />
                      </td>
                      <td style={{ fontWeight: 600, color: '#1e293b' }}>
                        {entry.name} <span style={{ color: '#64748b', fontWeight: 400 }}>({entry.unit})</span>
                      </td>
                      <td>
                        <input 
                          type="number" 
                          step="any" 
                          min="0"
                          className="bulk-input bulk-input-purple" 
                          placeholder={`0 ${entry.unit}`} 
                          value={entry.quantity} 
                          onChange={e => handleBulkDailyChange(entry.stock_id, 'quantity', e.target.value)} 
                        />
                      </td>
                      <td>
                        <input 
                          type="number" 
                          step="any" 
                          min="0"
                          className="bulk-input bulk-input-purple" 
                          placeholder="0.00" 
                          value={entry.total_price} 
                          onChange={e => handleBulkDailyChange(entry.stock_id, 'total_price', e.target.value)} 
                        />
                      </td>
                      <td>
                        <input 
                          type="number" 
                          step="any" 
                          min="0"
                          className="bulk-input" 
                          placeholder="0.00" 
                          value={entry.price_per_unit} 
                          onChange={e => handleBulkDailyChange(entry.stock_id, 'price_per_unit', e.target.value)} 
                        />
                      </td>
                    </tr>
                  ))}
                  {bulkDailyEntries.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 30, color: 'var(--text-muted)' }}>
                        No inventory items available to add stock.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="bulk-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setIsBulkDailyModalOpen(false)}>
                Cancel
              </button>
              <button 
                type="button" 
                className="btn-bulk-save-purple" 
                onClick={handleBulkDailySubmit} 
                disabled={saving || bulkDailySelectedCount === 0}
              >
                {saving ? 'Saving...' : `Save ${bulkDailySelectedCount} Selected Item(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* BULK REMOVE REMAINING STOCK MODAL                              */}
      {/* ============================================================== */}
      {isBulkRemoveModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsBulkRemoveModalOpen(false) }}>
          <div className="modal-bulk-container">
            {/* Red Gradient Header */}
            <div className="modal-header-purple" style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}>
              <div className="modal-header-title">
                <MinusCircle size={22} color="white" />
                <span>Remove Remaining Stock (Bulk)</span>
              </div>
              <button className="modal-close-translucent" onClick={() => setIsBulkRemoveModalOpen(false)}>
                <X size={18} />
              </button>
            </div>

            {/* Sub-bar with Reason & Zero All button */}
            <div className="bulk-subbar">
              <div className="bulk-subbar-left" style={{ flex: 1, gap: 10 }}>
                <span style={{ fontWeight: 700, fontSize: 13, color: '#dc2626', whiteSpace: 'nowrap' }}>Reason:</span>
                <input
                  type="text"
                  className="form-control"
                  style={{ maxWidth: 280, fontSize: 12, padding: '5px 10px' }}
                  placeholder="e.g. End of day count, Spoilage, Usage"
                  value={bulkRemoveReason}
                  onChange={e => setBulkRemoveReason(e.target.value)}
                />
                <button
                  type="button"
                  onClick={handleFillZeroAllBulkRemove}
                  disabled={!bulkRemoveEntries.some(e => e.current_remaining > 0)}
                  style={{
                    background: '#fee2e2',
                    color: '#dc2626',
                    border: '1px solid #fca5a5',
                    borderRadius: 8,
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap'
                  }}
                  title="Auto-fill all remaining stock to Remove Qty and set In Hand to 0"
                >
                  <MinusCircle size={14} /> Remove All / Zero All
                </button>
              </div>
              <div className="bulk-subbar-hint">
                Enter either <strong>Remove Qty (-)</strong> or <strong>In Hand Qty</strong> (both auto-sync)
              </div>
            </div>

            {/* Scrollable Table */}
            <div className="bulk-table-wrap">
              <table className="bulk-table">
                <thead>
                  <tr>
                    <th style={{ width: 60, textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={bulkRemoveEntries.length > 0 && bulkRemoveEntries.every(r => r.selected)}
                        onChange={e => toggleSelectAllBulkRemove(e.target.checked)}
                        style={{ cursor: 'pointer', width: 16, height: 16 }}
                      />
                    </th>
                    <th>STOCK ITEM</th>
                    <th style={{ width: 120 }}>REMAINING</th>
                    <th style={{ width: 155 }}>REMOVE QTY (-)</th>
                    <th style={{ width: 155 }}>IN HAND QTY</th>
                  </tr>
                </thead>
                <tbody>
                  {bulkRemoveEntries.map(entry => {
                    const rq = parseFloat(entry.remove_qty) || 0
                    const isInvalid = rq > entry.current_remaining + 0.0001
                    return (
                      <tr key={entry.stock_id} style={entry.current_remaining <= 0 ? { opacity: 0.55 } : {}}>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={entry.selected}
                            disabled={entry.current_remaining <= 0}
                            onChange={() => toggleBulkRemoveSelect(entry.stock_id)}
                            style={{ cursor: entry.current_remaining <= 0 ? 'not-allowed' : 'pointer', width: 16, height: 16 }}
                          />
                        </td>
                        <td style={{ fontWeight: 600, color: '#1e293b' }}>
                          {entry.name} <span style={{ color: '#64748b', fontWeight: 400 }}>({entry.unit})</span>
                        </td>
                        <td style={{ fontWeight: 700, color: entry.current_remaining > 0 ? '#0f172a' : '#dc2626' }}>
                          {Number(entry.current_remaining).toFixed(2)} {entry.unit}
                        </td>
                        <td>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max={entry.current_remaining}
                            disabled={entry.current_remaining <= 0}
                            className="bulk-input"
                            style={isInvalid ? { borderColor: '#dc2626', background: '#fef2f2' } : {}}
                            placeholder={`- 0 ${entry.unit}`}
                            value={entry.remove_qty}
                            onChange={e => handleBulkRemoveChange(entry.stock_id, 'remove_qty', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max={entry.current_remaining}
                            disabled={entry.current_remaining <= 0}
                            className="bulk-input"
                            placeholder={`In hand (${entry.unit})`}
                            value={entry.in_hand_qty}
                            onChange={e => handleBulkRemoveChange(entry.stock_id, 'in_hand_qty', e.target.value)}
                          />
                        </td>
                      </tr>
                    )
                  })}
                  {bulkRemoveEntries.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 30, color: 'var(--text-muted)' }}>
                        No stock items available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="bulk-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setIsBulkRemoveModalOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-bulk-save-purple"
                style={{ background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)' }}
                onClick={handleBulkRemoveSubmit}
                disabled={saving || bulkRemoveSelectedCount === 0}
              >
                {saving ? 'Removing...' : `Remove Stock (${bulkRemoveSelectedCount} Selected)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* SCREENSHOT 3: SINGLE CREATE / EDIT STOCK ITEM MODAL (NO PRICING)*/}
      {/* ============================================================== */}
      {isModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) handleCloseModal() }}>
          <div className="modal" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Package size={20} /> {editId ? 'Edit Stock Item' : 'Create New Stock Item'}
              </h3>
              <button className="modal-close" onClick={handleCloseModal}>✕</button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="form-group" style={{ marginBottom: 15 }}>
                <label>Item Name *</label>
                <input 
                  className="form-control" 
                  placeholder="e.g. Chicken, Cheese" 
                  value={formData.name} 
                  onChange={e => setFormData({ ...formData, name: e.target.value })} 
                  autoFocus
                  required
                />
              </div>
              
              <div className="form-group" style={{ marginBottom: 15 }}>
                <label>Unit</label>
                <select 
                  className="form-control" 
                  value={formData.unit} 
                  onChange={e => setFormData({ ...formData, unit: e.target.value })}
                >
                  {UNITS.map(u => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 20 }}>
                <label>Min Stock Alert ({formData.unit || 'kg'})</label>
                <input 
                  className="form-control" 
                  type="number" 
                  step="any" 
                  min="0"
                  placeholder="0.000 (0 to disable)" 
                  value={formData.low_stock_threshold} 
                  onChange={e => setFormData({ ...formData, low_stock_threshold: e.target.value })} 
                />
                <small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 4 }}>
                  Notify me when remaining stock falls below this level.
                </small>
              </div>

              {/* Automatic Stock Deduction Control */}
              <div style={{ marginBottom: 20, padding: '12px 14px', background: 'var(--surface-2, #f8fafc)', borderRadius: 8, border: '1px solid var(--border, #e2e8f0)' }}>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', margin: 0 }}>
                  <div>
                    <span style={{ fontWeight: 600, fontSize: 13, display: 'block' }}>Automatic Stock Deduction</span>
                    <small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 2, fontSize: 12 }}>
                      {formData.enable_auto_deduct 
                        ? 'Deducts automatically when orders are placed in POS' 
                        : 'Excluded from automatic deduction (tracked manually in Manual Consumption)'}
                    </small>
                  </div>
                  <input 
                    type="checkbox"
                    checked={formData.enable_auto_deduct}
                    onChange={e => setFormData({ ...formData, enable_auto_deduct: e.target.checked })}
                    style={{ width: 18, height: 18, cursor: 'pointer' }}
                  />
                </label>
              </div>

              <div className="modal-footer" style={{ borderTop: 'none', padding: '10px 0 0 0' }}>
                <button type="button" className="btn btn-secondary" onClick={handleCloseModal}>
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary" 
                  style={{ background: '#e5a50a', color: '#111827', fontWeight: 700, border: 'none' }}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : editId ? 'Save Changes' : 'Create Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* SINGLE ADD DAILY STOCK MODAL (PRESERVED)                       */}
      {/* ============================================================== */}
      {isDailyModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsDailyModalOpen(false) }}>
          <div className="modal">
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><TrendingDown size={20} /> Add Daily Stock</h3>
              <button className="modal-close" onClick={() => setIsDailyModalOpen(false)}>✕</button>
            </div>
            
            <div className="form-group" style={{ marginBottom: 15 }}>
              <label>Select Item *</label>
              <select className="form-control" value={dailyData.stock_id} onChange={e => updateDailyPricing('stock_id', e.target.value)}>
                <option value="">-- Choose Stock Item --</option>
                {stockItems.map(s => <option key={s.id} value={s.id}>{s.name} ({s.unit})</option>)}
              </select>
            </div>

            <div className="form-row" style={{ marginBottom: 15 }}>
              <div className="form-group">
                <label>Quantity to Add ({selectedStockForDaily?.unit || '-'})</label>
                <input className="form-control" type="number" step="any" min="0" value={dailyData.quantity} onChange={e => updateDailyPricing('quantity', e.target.value)} />
              </div>
              <div className="form-group">
                <label>Price per {selectedStockForDaily?.unit || 'Unit'}</label>
                <input className="form-control" type="number" step="any" min="0" value={dailyData.price_per_unit} onChange={e => updateDailyPricing('price_per_unit', e.target.value)} />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 20 }}>
              <label>Total Price (Rs)</label>
              <input className="form-control" type="number" step="any" min="0" value={dailyData.total_price} onChange={e => updateDailyPricing('total_price', e.target.value)} />
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setIsDailyModalOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleDailySubmit} disabled={saving}>
                {saving ? 'Recording...' : 'Update Stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* WASTE / MINUS STOCK HISTORY                                    */}
      {/* ============================================================== */}
      <div className="card" ref={wasteRef} style={{ padding: 0, marginTop: 30 }}>
        <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Info size={18} color="var(--orange)" />
          <h3 style={{ fontSize: 16 }}>Waste & Deducted Stock History (Last 30 Days)</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Stock Item</th>
                <th>Quantity Minused</th>
                <th>Reason</th>
                <th>Time Deducted</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20 }}>Loading history...</td></tr>
              ) : wasteHistory.length === 0 ? (
                <tr><td colSpan={4} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No waste or deductions found.</td></tr>
              ) : (
                wasteHistory.map(w => (
                  <tr key={w.id}>
                    <td style={{ fontWeight: 500 }}>{w.stock_name}</td>
                    <td><span className="badge badge-danger">-{Number(w.quantity).toFixed(3)} {w.unit}</span></td>
                    <td style={{ color: 'var(--text-secondary)' }}>{w.reason}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                      {new Date(w.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit History Modal */}
      {isEditHistoryModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsEditHistoryModalOpen(false) }}>
          <div className="modal">
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Edit2 size={20} /> Edit Added Batch</h3>
              <button className="modal-close" onClick={() => setIsEditHistoryModalOpen(false)}>✕</button>
            </div>
            
            <div className="form-row" style={{ marginBottom: 15 }}>
              <div className="form-group">
                <label>Quantity</label>
                <input className="form-control" type="number" step="any" min="0" value={editHistoryData.quantity} onChange={e => {
                  const q = parseFloat(e.target.value) || 0;
                  const p = parseFloat(editHistoryData.price_per_unit) || 0;
                  setEditHistoryData({ ...editHistoryData, quantity: e.target.value, total_price: (q * p).toFixed(2) });
                }} />
              </div>
              <div className="form-group">
                <label>Price per Unit</label>
                <input className="form-control" type="number" step="any" min="0" value={editHistoryData.price_per_unit} onChange={e => {
                  const p = parseFloat(e.target.value) || 0;
                  const q = parseFloat(editHistoryData.quantity) || 0;
                  setEditHistoryData({ ...editHistoryData, price_per_unit: e.target.value, total_price: (q * p).toFixed(2) });
                }} />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 20 }}>
              <label>Total Price (Rs)</label>
              <input className="form-control" type="number" step="any" min="0" value={editHistoryData.total_price} onChange={e => {
                const t = parseFloat(e.target.value) || 0;
                const q = parseFloat(editHistoryData.quantity) || 0;
                setEditHistoryData({ 
                  ...editHistoryData, 
                  total_price: e.target.value, 
                  price_per_unit: q > 0 ? (t / q).toFixed(2) : editHistoryData.price_per_unit 
                });
              }} />
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setIsEditHistoryModalOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleEditHistorySubmit} disabled={saving}>
                {saving ? 'Saving...' : 'Update Batch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minus Stock Modal */}
      {isMinusModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsMinusModalOpen(false) }}>
          <div className="modal">
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><MinusCircle size={20} color="#ff9800" /> Deduct Stock (Waste/Other)</h3>
              <button className="modal-close" onClick={() => setIsMinusModalOpen(false)}>✕</button>
            </div>
            
            <div className="form-group" style={{ marginBottom: 15 }}>
              <label>Select Batch (Optional)</label>
              <select className="form-control" value={minusData.stock_history_id} onChange={e => setMinusData({...minusData, stock_history_id: e.target.value})}>
                <option value="">-- Deduct from general stock --</option>
                {availableBatches.map(b => (
                  <option key={b.id} value={b.id}>
                    Added {new Date(b.created_at).toLocaleDateString()} - {b.remaining_quantity} remaining (Orig: {b.quantity})
                  </option>
                ))}
              </select>
              <small style={{ color: 'var(--text-muted)' }}>If a batch is selected, it will reduce that batch's remaining quantity.</small>
            </div>

            <div style={{ background: 'rgba(255,152,0,0.08)', border: '1px solid rgba(255,152,0,0.3)', borderRadius: 8, padding: '10px 14px', marginBottom: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Info size={15} color="#ff9800" />
              <span style={{ fontSize: 13, color: 'var(--text-main)' }}>
                <strong>{minusStockItem?.name}</strong> — currently <strong style={{ color: parseFloat(minusStockItem?.quantity) > 0 ? 'var(--green)' : '#ff4b4b' }}>{Number(minusStockItem?.quantity || 0).toFixed(3)} {minusStockItem?.unit}</strong> available
              </span>
            </div>

            <div className="form-group" style={{ marginBottom: 15 }}>
              <label>Quantity to Deduct *</label>
              <input
                className="form-control"
                type="number"
                step="0.001"
                min="0.001"
                max={minusStockItem?.quantity || undefined}
                placeholder={`Max: ${Number(minusStockItem?.quantity || 0).toFixed(3)}`}
                value={minusData.quantity}
                onChange={e => setMinusData({...minusData, quantity: e.target.value})}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 20 }}>
              <label>Reason *</label>
              <input className="form-control" placeholder="e.g. Spilled, Expired..." value={minusData.reason} onChange={e => setMinusData({...minusData, reason: e.target.value})} />
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setIsMinusModalOpen(false)}>Cancel</button>
              <button className="btn btn-primary" style={{ background: '#ff9800', border: 'none' }} onClick={handleMinusSubmit} disabled={saving}>
                {saving ? 'Deducting...' : 'Confirm Deduction'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
