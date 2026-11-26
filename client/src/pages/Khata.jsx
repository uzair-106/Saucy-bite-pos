import { useState, useEffect, useRef } from 'react'
import { 
  BookOpen, Plus, Search, Edit2, Trash2, CheckCircle2, 
  X, Filter, Phone, MapPin, Tag, ArrowRight, Printer, 
  DollarSign, Clock, Shield, Check, Copy, Users, Layers,
  ChevronRight, Calendar, AlertTriangle, FileSpreadsheet,
  Wallet, FileText
} from 'lucide-react'
import * as XLSX from 'xlsx'
import toast from 'react-hot-toast'
import axios from '../api'
import { useAuth } from '../contexts/AuthContext'
import { CURRENCY } from '../config'
import { BRAND_NAME } from '../branding'
import OrderDetailModal from '../components/OrderDetailModal'

export default function Khata() {
  const { user } = useAuth()
  const isAdminOrDev = ['admin', 'developer'].includes((user?.role || '').toLowerCase())

  // View state: 'customers', 'packages', 'customer_detail'
  const [activeTab, setActiveTab] = useState('customers')
  const [selectedCustomerId, setSelectedCustomerId] = useState(null)
  const [customerDetail, setCustomerDetail] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [customDiscounts, setCustomDiscounts] = useState([])
  const [dateFilter, setDateFilter] = useState({ from: '', to: '' })
  const [selectedOrderForModal, setSelectedOrderForModal] = useState(null)
  const [loadingOrderModal, setLoadingOrderModal] = useState(false)

  // Lists
  const [customers, setCustomers] = useState([])
  const [packages, setPackages] = useState([])
  const [categories, setCategories] = useState([])
  const [menuItems, setMenuItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  // Modals
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState(null)
  const [customerForm, setCustomerForm] = useState({
    name: '', phone: '', address: '', notes: '', default_discount: '', 
    status: 'Active', discount_mode: 'none', discount_package_id: ''
  })

  // Payment Modal
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const [paymentForm, setPaymentForm] = useState({
    amount: '', payment_method: 'Cash', notes: '', date: new Date().toISOString().slice(0, 10)
  })
  const [submittingPayment, setSubmittingPayment] = useState(false)
  const [paymentIdempotencyKey, setPaymentIdempotencyKey] = useState('')

  // Clear Dues Modal
  const [isClearDuesModalOpen, setIsClearDuesModalOpen] = useState(false)
  const [clearDuesForm, setClearDuesForm] = useState({ payment_method: 'Cash', notes: '' })
  const [submittingClearDues, setSubmittingClearDues] = useState(false)
  const [clearDuesIdempotencyKey, setClearDuesIdempotencyKey] = useState('')

  // Discount Rule Modal
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false)
  const [ruleForm, setRuleForm] = useState({
    applies_to: 'entire_order', category_id: '', item_id: '', 
    discount_type: 'percent', discount_value: '', discount_percent: '', 
    start_date: '', expiry_date: '', is_active: true
  })

  // Package Modal
  const [isPackageModalOpen, setIsPackageModalOpen] = useState(false)
  const [editingPackage, setEditingPackage] = useState(null)
  const [packageForm, setPackageForm] = useState({
    name: '', description: '', rules: [], status: 'Active'
  })
  const [packageRuleInput, setPackageRuleInput] = useState({
    type: 'entire_order', target_id: '', target_name: 'Entire Order', 
    discount_type: 'percent', discount_value: '', discount_percent: ''
  })

  // Multi-assign package modal
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false)
  const [assignPackageId, setAssignPackageId] = useState(null)
  const [selectedCustIdsForAssign, setSelectedCustIdsForAssign] = useState([])

  // Printable Statement Ref
  const statementPrintRef = useRef(null)

  const fetchCustomers = async () => {
    setLoading(true)
    try {
      let q = []
      if (search && search.trim()) q.push(`search=${encodeURIComponent(search.trim())}`)
      if (statusFilter && statusFilter !== 'all') q.push(`status=${statusFilter}`)
      const res = await axios.get(`/api/khata/customers?${q.join('&')}&_t=${Date.now()}`)
      setCustomers(res.data)
    } catch (err) {
      console.error(err)
      toast.error('Failed to load customers')
    } finally {
      setLoading(false)
    }
  }

  const fetchPackages = async () => {
    try {
      const res = await axios.get('/api/khata/packages')
      setPackages(res.data)
    } catch (err) {
      console.error(err)
    }
  }

  const fetchMetadata = async () => {
    try {
      const [catsRes, itemsRes] = await Promise.all([
        axios.get('/api/categories'),
        axios.get('/api/items')
      ])
      setCategories(catsRes.data || [])
      setMenuItems(itemsRes.data || [])
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => {
    fetchCustomers()
    fetchPackages()
    fetchMetadata()
  }, [search, statusFilter])

  const openCustomerDetail = async (custId) => {
    setSelectedCustomerId(custId)
    setActiveTab('customer_detail')
    setLoading(true)
    try {
      const [detailRes, transRes] = await Promise.all([
        axios.get(`/api/khata/customers/${custId}`),
        axios.get(`/api/khata/customers/${custId}/transactions`)
      ])
      setCustomerDetail(detailRes.data.customer)
      setCustomDiscounts(detailRes.data.customDiscounts || [])
      setTransactions(transRes.data || [])
    } catch (err) {
      console.error(err)
      toast.error('Failed to load customer profile')
    } finally {
      setLoading(false)
    }
  }

  const handleOpenOrderSlip = async (orderId) => {
    if (!orderId || loadingOrderModal) return
    setLoadingOrderModal(true)
    try {
      const res = await axios.get(`/api/orders/${orderId}`)
      setSelectedOrderForModal(res.data)
    } catch (err) {
      console.error(err)
      toast.error('Failed to load order slip details')
    } finally {
      setLoadingOrderModal(false)
    }
  }

  const generateIdempotencyKey = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
    return `khata-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  }

  // ==========================================
  // CUSTOMER REGISTRATION & EDIT
  // ==========================================
  const handleOpenAddCustomer = () => {
    setEditingCustomer(null)
    setCustomerForm({
      name: '', phone: '', address: '', notes: '', default_discount: '', 
      status: 'Active', discount_mode: 'none', discount_package_id: ''
    })
    setIsCustomerModalOpen(true)
  }

  const handleOpenEditCustomer = (c) => {
    setEditingCustomer(c)
    setCustomerForm({
      name: c.name,
      phone: c.phone,
      address: c.address || '',
      notes: c.notes || '',
      default_discount: c.default_discount || '',
      status: c.status || 'Active',
      discount_mode: c.discount_mode || 'none',
      discount_package_id: c.discount_package_id || ''
    })
    setIsCustomerModalOpen(true)
  }

  const handleCustomerSubmit = async (e) => {
    e.preventDefault()
    if (!customerForm.name.trim()) return toast.error('Name is required')
    if (!customerForm.phone.trim()) return toast.error('Phone is required')

    try {
      if (editingCustomer) {
        const res = await axios.put(`/api/khata/customers/${editingCustomer.id}`, customerForm)
        toast.success('Customer updated successfully')
        if (selectedCustomerId === editingCustomer.id) {
          setCustomerDetail(res.data.customer)
        }
      } else {
        await axios.post('/api/khata/customers', customerForm)
        toast.success('Customer registered successfully')
      }
      setIsCustomerModalOpen(false)
      await fetchCustomers()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save customer')
    }
  }

  // ==========================================
  // RECORD PAYMENT AGAINST CUSTOMER (DEBIT)
  // ==========================================
  const handleOpenPaymentModal = () => {
    const outstanding = parseFloat(customerDetail?.balance || 0)
    if (outstanding <= 0) {
      return toast('Customer has no outstanding balance to settle.', { icon: '✅' })
    }
    setPaymentForm({
      amount: '',
      payment_method: 'Cash',
      notes: '',
      date: new Date().toISOString().slice(0, 10)
    })
    setPaymentIdempotencyKey(generateIdempotencyKey())
    setIsPaymentModalOpen(true)
  }

  const handlePaymentSubmit = async (e, shouldPrint = false) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault()
    if (submittingPayment) return

    const payAmount = parseFloat(paymentForm.amount)
    const outstanding = parseFloat(customerDetail?.balance || 0)

    if (!payAmount || isNaN(payAmount) || payAmount <= 0) {
      return toast.error('Enter a valid amount greater than 0')
    }
    if (Math.round(payAmount * 100) > Math.round(outstanding * 100)) {
      return toast.error(`Amount cannot exceed outstanding balance (Rs ${outstanding.toLocaleString()})`)
    }

    const customerSnapshot = customerDetail
    setSubmittingPayment(true)
    try {
      const res = await axios.post(`/api/khata/customers/${selectedCustomerId}/payment`, {
        ...paymentForm,
        idempotency_key: paymentIdempotencyKey
      })
      toast.success(res.data.message || 'Payment recorded successfully!')
      setIsPaymentModalOpen(false)
      setPaymentForm({ amount: '', payment_method: 'Cash', notes: '', date: new Date().toISOString().slice(0, 10) })

      if (shouldPrint && res.data?.transaction) {
        const tx = res.data.transaction
        const prevBal = res.data.previousBalance !== undefined ? parseFloat(res.data.previousBalance) : outstanding
        const remBal = res.data.newBalance !== undefined ? parseFloat(res.data.newBalance) : parseFloat(tx.balance_after || 0)
        printKhataPaymentReceipt({
          customer: customerSnapshot,
          transaction: tx,
          previousBalance: prevBal,
          paymentAmount: parseFloat(tx.amount || payAmount),
          newBalance: remBal
        })
      }

      await openCustomerDetail(selectedCustomerId)
      await fetchCustomers()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to record payment')
    } finally {
      setSubmittingPayment(false)
    }
  }

  // ==========================================
  // CLEAR FULL OUTSTANDING DUES (DEBIT)
  // ==========================================
  const handleOpenClearDuesModal = () => {
    const outstanding = parseFloat(customerDetail?.balance || 0)
    if (outstanding <= 0) {
      return toast('Outstanding balance is already Rs 0.', { icon: '✅' })
    }
    setClearDuesForm({ payment_method: 'Cash', notes: '' })
    setClearDuesIdempotencyKey(generateIdempotencyKey())
    setIsClearDuesModalOpen(true)
  }

  const handleClearDuesSubmit = async (e) => {
    e.preventDefault()
    if (submittingClearDues) return

    setSubmittingClearDues(true)
    try {
      const res = await axios.post(`/api/khata/customers/${selectedCustomerId}/clear-dues`, {
        ...clearDuesForm,
        idempotency_key: clearDuesIdempotencyKey
      })
      toast.success(res.data.message || 'All dues cleared!')
      setIsClearDuesModalOpen(false)
      await openCustomerDetail(selectedCustomerId)
      await fetchCustomers()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to clear dues')
    } finally {
      setSubmittingClearDues(false)
    }
  }

  // ==========================================
  // TRANSACTION REVERSAL (ADMIN)
  // ==========================================
  const handleReverseTransaction = (trans) => {
    const reason = window.prompt(`Enter reason to reverse Transaction #${trans.id} (${trans.type} Rs ${trans.amount}):`)
    if (!reason || !reason.trim()) return

    axios.post(`/api/khata/transactions/${trans.id}/reverse`, { reason })
      .then(res => {
        toast.success(res.data.message || 'Transaction reversed')
        openCustomerDetail(selectedCustomerId)
        fetchCustomers()
      })
      .catch(err => {
        toast.error(err?.response?.data?.error || 'Reversal failed')
      })
  }

  // ==========================================
  // CUSTOMER-SPECIFIC DISCOUNT RULES
  // ==========================================
  const handleAddDiscountRule = async (e) => {
    e.preventDefault()
    const isFixed = ruleForm.discount_type === 'fixed'
    const val = parseFloat(ruleForm.discount_value || ruleForm.discount_percent)
    if (isNaN(val) || val <= 0) return toast.error('Enter valid discount value greater than 0')
    if (!isFixed && val > 100) return toast.error('Percentage discount cannot exceed 100%')

    const payload = {
      ...ruleForm,
      discount_type: ruleForm.discount_type || 'percent',
      discount_value: val,
      discount_percent: isFixed ? 0 : val,
      fixed_discount: isFixed ? val : 0
    }

    try {
      await axios.post(`/api/khata/customers/${selectedCustomerId}/discounts`, payload)
      toast.success('Discount rule added')
      setIsRuleModalOpen(false)
      setRuleForm({ 
        applies_to: 'entire_order', category_id: '', item_id: '', 
        discount_type: 'percent', discount_value: '', discount_percent: '', 
        start_date: '', expiry_date: '', is_active: true 
      })
      await openCustomerDetail(selectedCustomerId)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to add rule')
    }
  }

  const handleDeleteRule = async (ruleId) => {
    if (!window.confirm('Delete this discount rule?')) return
    try {
      await axios.delete(`/api/khata/customers/${selectedCustomerId}/discounts/${ruleId}`)
      toast.success('Rule deleted')
      await openCustomerDetail(selectedCustomerId)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Delete failed')
    }
  }

  const handleUpdateDiscountMode = async (mode, packageId = customerDetail?.discount_package_id) => {
    try {
      const res = await axios.put(`/api/khata/customers/${selectedCustomerId}`, {
        ...customerDetail,
        discount_mode: mode,
        discount_package_id: packageId ? parseInt(packageId) : null
      })
      setCustomerDetail(res.data.customer)
      toast.success(`Discount method set to: ${mode}`)
      await fetchCustomers()
    } catch (err) {
      toast.error('Failed to update discount mode')
    }
  }

  // ==========================================
  // DISCOUNT PACKAGES MANAGEMENT
  // ==========================================
  const handleOpenAddPackage = () => {
    setEditingPackage(null)
    setPackageForm({ name: '', description: '', rules: [], status: 'Active' })
    setIsPackageModalOpen(true)
  }

  const handleOpenEditPackage = (pkg) => {
    setEditingPackage(pkg)
    setPackageForm({
      name: pkg.name,
      description: pkg.description || '',
      rules: Array.isArray(pkg.rules) ? pkg.rules : [],
      status: pkg.status || 'Active'
    })
    setIsPackageModalOpen(true)
  }

  const handleAddRuleToPackage = () => {
    const isFixed = packageRuleInput.discount_type === 'fixed'
    const val = parseFloat(packageRuleInput.discount_value || packageRuleInput.discount_percent)
    if (isNaN(val) || val <= 0) return toast.error('Enter valid discount value greater than 0')
    if (!isFixed && val > 100) return toast.error('Percentage cannot exceed 100%')

    let targetName = 'Entire Order'
    if (packageRuleInput.type === 'category') {
      const cat = categories.find(c => c.id === parseInt(packageRuleInput.target_id))
      targetName = cat ? `Category: ${cat.name}` : 'Unknown Category'
    } else if (packageRuleInput.type === 'item') {
      const it = menuItems.find(i => i.id === parseInt(packageRuleInput.target_id))
      targetName = it ? `Item: ${it.name}` : 'Unknown Item'
    }

    const newRule = {
      type: packageRuleInput.type,
      target_id: packageRuleInput.target_id || null,
      target_name: targetName,
      discount_type: packageRuleInput.discount_type || 'percent',
      discount_value: val,
      discount_percent: isFixed ? 0 : val,
      fixed_discount: isFixed ? val : 0
    }

    setPackageForm(prev => ({
      ...prev,
      rules: [...prev.rules, newRule]
    }))

    setPackageRuleInput({ 
      type: 'entire_order', target_id: '', target_name: 'Entire Order', 
      discount_type: 'percent', discount_value: '', discount_percent: '' 
    })
  }

  const handleRemoveRuleFromPackage = (index) => {
    setPackageForm(prev => ({
      ...prev,
      rules: prev.rules.filter((_, i) => i !== index)
    }))
  }

  const handleSavePackage = async (e) => {
    e.preventDefault()
    if (!packageForm.name.trim()) return toast.error('Package name is required')

    try {
      if (editingPackage) {
        await axios.put(`/api/khata/packages/${editingPackage.id}`, packageForm)
        toast.success('Discount package updated')
      } else {
        await axios.post('/api/khata/packages', packageForm)
        toast.success('Discount package created')
      }
      setIsPackageModalOpen(false)
      await fetchPackages()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save package')
    }
  }

  const handleDuplicatePackage = async (pkg) => {
    try {
      await axios.post(`/api/khata/packages/${pkg.id}/duplicate`)
      toast.success('Package duplicated')
      await fetchPackages()
    } catch (err) {
      toast.error('Failed to duplicate package')
    }
  }

  const handleDeletePackage = async (pkg) => {
    if (!window.confirm(`Delete package "${pkg.name}"?`)) return
    try {
      await axios.delete(`/api/khata/packages/${pkg.id}`)
      toast.success('Package deleted')
      await fetchPackages()
      await fetchCustomers()
    } catch (err) {
      toast.error('Failed to delete package')
    }
  }

  const handleOpenAssignModal = (pkg) => {
    setAssignPackageId(pkg.id)
    setSelectedCustIdsForAssign([])
    setIsAssignModalOpen(true)
  }

  const handleAssignPackageSubmit = async () => {
    if (selectedCustIdsForAssign.length === 0) return toast.error('Select at least one customer')
    try {
      await axios.post(`/api/khata/packages/${assignPackageId}/assign`, { customer_ids: selectedCustIdsForAssign })
      toast.success(`Package assigned to ${selectedCustIdsForAssign.length} customer(s)!`)
      setIsAssignModalOpen(false)
      await fetchPackages()
      await fetchCustomers()
    } catch (err) {
      toast.error('Failed to assign package')
    }
  }

  // Print / PDF / Excel Helpers
  const triggerHiddenIframePrint = (html) => {
    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = 'none'
    document.body.appendChild(iframe)

    try {
      const doc = iframe.contentWindow.document
      doc.open()
      doc.write(html)
      doc.close()
      setTimeout(() => {
        iframe.contentWindow.focus()
        iframe.contentWindow.print()
        setTimeout(() => {
          if (document.body.contains(iframe)) document.body.removeChild(iframe)
        }, 1200)
      }, 400)
    } catch (err) {
      console.error('Print failed:', err)
      toast.error('Failed to open print dialog')
      if (document.body.contains(iframe)) document.body.removeChild(iframe)
    }
  }

  const getTransactionMeta = (t) => {
    const isCredit = t.type === 'Credit'
    const isDebit = t.type === 'Debit' || t.type === 'Payment'
    const isClearDues = isDebit && (t.notes || '').toLowerCase().startsWith('clear dues')
    const txLabel = isCredit
      ? `Order #${t.slip_number || t.order_id || '-'} Credit`
      : isClearDues
        ? 'Clear Dues'
        : isDebit
          ? 'Payment Received'
          : (t.type || 'Adjustment')
    const printLabel = isCredit
      ? (t.first_item_name || `Ord#${t.slip_number || t.order_id || '-'}`)
      : isClearDues
        ? 'Clear Dues'
        : isDebit
          ? 'Payment Received'
          : (t.type || 'Adjustment')
    const shortLabel = isCredit
      ? (t.first_item_name || `Ord#${t.slip_number || t.order_id || '-'}`)
      : isClearDues
        ? 'Clear'
        : isDebit
          ? 'Pay'
          : 'Adj'
    const typeLabel = isCredit ? 'Credit' : isDebit ? 'Debit' : (t.type || 'Adjustment')
    return { isCredit, isDebit, isClearDues, txLabel, printLabel, shortLabel, typeLabel }
  }

  // Print Thermal Payment Receipt (Web & Electron + optional Network printer)
  const printKhataPaymentReceipt = ({ customer, transaction, previousBalance, paymentAmount, newBalance }) => {
    const txDate = transaction?.created_at ? new Date(transaction.created_at) : new Date()
    const recBy = transaction?.recorded_by || user?.username || 'Staff'
    const payMethod = transaction?.payment_method || 'Cash'
    const refNo = transaction?.id ? `#${transaction.id}` : '-'

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${BRAND_NAME} Payment Receipt</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; background: #fff; color: #000; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 11.5px; font-weight: 400; line-height: 1.4; }
    .slip { width: 65mm; max-width: 65mm; padding: 3px 2mm 10px 1mm; overflow: hidden; }
    .center { text-align: center; }
    .brand { font-size: 16px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
    .title { font-size: 12px; font-weight: 600; text-transform: uppercase; margin-top: 2px; }
    .sub { font-size: 10.5px; font-weight: 400; color: #000; }
    .div { border-top: 1px dashed #000; margin: 5px 0; }
    .dot { border-top: 1px dotted #000; margin: 5px 0; }
    .meta-line { font-size: 11px; margin: 1.5px 0; text-align: left; }
    .meta-line strong { font-weight: 600; margin-right: 4px; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; padding: 2px 0; font-size: 11.5px; }
    .row .lbl { flex: 1 1 auto; padding-right: 6px; text-align: left; font-weight: 400; }
    .row .val { flex: 0 0 auto; text-align: right; font-weight: 600; white-space: nowrap; }
    .row.total { border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 3.5px 0; margin: 3px 0; font-size: 12.5px; }
    .row.total .lbl, .row.total .val { font-weight: 700; }
    .confirm-msg { margin-top: 6px; font-size: 11px; font-weight: 600; text-align: center; }
  </style>
</head>
<body>
<div class="slip">
  <div class="center">
    <div class="brand">${BRAND_NAME}</div>
    <div class="title">Khata Payment Receipt</div>
    <div class="sub">${txDate.toLocaleDateString()} ${txDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
  </div>
  <div class="div"></div>
  <div class="meta-line"><strong>Customer:</strong> ${customer?.name || '-'}</div>
  ${customer?.phone ? `<div class="meta-line"><strong>Phone:</strong> ${customer.phone}</div>` : ''}
  <div class="meta-line"><strong>Receipt Ref:</strong> ${refNo}</div>
  <div class="meta-line"><strong>Method:</strong> ${payMethod}</div>
  <div class="meta-line"><strong>Recorded By:</strong> ${recBy}</div>
  <div class="div"></div>
  <div class="row">
    <span class="lbl">Previous Outstanding Balance</span>
    <span class="val">${CURRENCY}${Number(previousBalance || 0).toLocaleString()}</span>
  </div>
  <div class="row">
    <span class="lbl">Payment Received Today</span>
    <span class="val">${CURRENCY}${Number(paymentAmount || 0).toLocaleString()}</span>
  </div>
  <div class="row total">
    <span class="lbl">Remaining Outstanding Balance</span>
    <span class="val">${CURRENCY}${Number(newBalance || 0).toLocaleString()}</span>
  </div>
  <div class="dot"></div>
  <div class="confirm-msg">Payment Received Successfully &ndash; Thank You!</div>
</div>
</body>
</html>`

    let printerCfg = { printer_type: 'usb' }
    try {
      const savedP = localStorage.getItem('printer_settings')
      if (savedP) printerCfg = JSON.parse(savedP)
    } catch (e) {}

    if (printerCfg.printer_type === 'network' && printerCfg.printer_ip) {
      const center = (str) => ' '.repeat(Math.max(0, Math.floor((32 - str.length) / 2))) + str
      const row = (l, r) => l + ' '.repeat(Math.max(1, 32 - l.length - r.length)) + r
      const lines = [
        center(BRAND_NAME),
        center('KHATA PAYMENT RECEIPT'),
        center(`${txDate.toLocaleDateString()} ${txDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`),
        '-'.repeat(32),
        `Customer: ${customer?.name || '-'}`,
        `Receipt Ref: ${refNo}`,
        `Method: ${payMethod}`,
        `Recorded By: ${recBy}`,
        '-'.repeat(32),
        row('Previous Balance:', `${CURRENCY}${Number(previousBalance || 0).toLocaleString()}`),
        row('Payment Received:', `${CURRENCY}${Number(paymentAmount || 0).toLocaleString()}`),
        row('Remaining Balance:', `${CURRENCY}${Number(newBalance || 0).toLocaleString()}`),
        '-'.repeat(32),
        center('Payment Received Successfully'),
        center('Thank You!')
      ]
      axios.post('/api/settings/print/network', {
        ip: printerCfg.printer_ip,
        port: printerCfg.printer_port || 9100,
        text: lines.join('\n')
      }).catch(() => triggerHiddenIframePrint(html))
    } else {
      triggerHiddenIframePrint(html)
    }
  }

  // Short-form thermal print for a single customer's Khata
  const handlePrintStatement = () => {
    if (!customerDetail) return
    const now = new Date()
    const rowsHtml = transactions.map(t => {
      const { isCredit, shortLabel } = getTransactionMeta(t)
      const d = new Date(t.created_at)
      const shortDate = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
      const amtStr = `${isCredit ? '+' : '-'}${Math.round(Math.abs(parseFloat(t.amount || 0)))}`
      const balStr = `${Math.round(parseFloat(t.balance_after || 0))}`
      return `
        <div class="t-row ${t.is_reversed ? 'rev' : ''}">
          <span class="c-dt">${shortDate}</span>
          <span class="c-tx">${shortLabel}${t.is_reversed ? '(R)' : ''}</span>
          <span class="c-amt">${amtStr}</span>
          <span class="c-bal">${balStr}</span>
        </div>
      `
    }).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${BRAND_NAME} Khata Short Slip</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; background: #fff; color: #000; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 11px; line-height: 1.35; }
    .slip { width: 65mm; max-width: 65mm; padding: 3px 2mm 10px 1mm; overflow: hidden; }
    .center { text-align: center; }
    .title { font-size: 15px; font-weight: 700; text-transform: uppercase; }
    .sub { font-size: 11px; font-weight: 500; color: #000; }
    .div { border-top: 1px dashed #000; margin: 5px 0; }
    .dot { border-top: 1px dotted #000; margin: 4px 0; }
    .meta { text-align: left; font-size: 11px; margin: 2px 0; }
    .sum-row { display: flex; justify-content: space-between; font-size: 11px; padding: 1.5px 0; }
    .sum-row.bal { font-size: 13px; font-weight: 700; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 3px 0; margin: 3px 0; }
    .t-head, .t-row { display: flex; justify-content: space-between; align-items: center; font-size: 10.5px; padding: 2px 0; }
    .t-head { font-weight: 700; border-bottom: 1px dotted #000; text-transform: uppercase; }
    .t-row.rev { text-decoration: line-through; opacity: 0.6; }
    .c-dt { width: 34px; flex: 0 0 34px; text-align: left; }
    .c-tx { flex: 1 1 auto; text-align: left; padding-right: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .c-amt { width: 48px; flex: 0 0 48px; text-align: right; font-weight: 600; }
    .c-bal { width: 48px; flex: 0 0 48px; text-align: right; font-weight: 600; }
  </style>
</head>
<body>
<div class="slip">
  <div class="center">
    <div class="title">${BRAND_NAME}</div>
    <div class="sub" style="font-weight:700;">KHATA SHORT SLIP</div>
    <div class="sub">${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
  </div>
  <div class="div"></div>
  <div class="meta"><strong>Customer:</strong> ${customerDetail.name}</div>
  <div class="meta"><strong>Phone:</strong> ${customerDetail.phone}</div>
  <div class="div"></div>
  <div class="sum-row"><span>Total Credit:</span><span>${CURRENCY}${Number(customerDetail.total_credit || 0).toLocaleString()}</span></div>
  <div class="sum-row"><span>Total Paid:</span><span>${CURRENCY}${Number(customerDetail.total_paid || 0).toLocaleString()}</span></div>
  <div class="sum-row bal"><span>BALANCE:</span><span>${CURRENCY}${Number(customerDetail.balance || 0).toLocaleString()}</span></div>
  ${transactions.length > 0 ? `
    <div class="t-head">
      <span class="c-dt">Date</span>
      <span class="c-tx">Desc</span>
      <span class="c-amt">Amt</span>
      <span class="c-bal">Bal</span>
    </div>
    ${rowsHtml}
  ` : '<div class="center sub" style="padding:6px 0;">No transactions</div>'}
  <div class="dot"></div>
  <div class="center sub">Thank You!</div>
</div>
</body>
</html>`
    triggerHiddenIframePrint(html)
  }

  // Save to PDF (Full Customer Khata Statement)
  const handleExportCustomerPDF = () => {
    if (!customerDetail) return
    const rowsHtml = transactions.map((t, idx) => {
      const { isCredit, printLabel, typeLabel } = getTransactionMeta(t)
      const badgeBg = isCredit ? '#fee2e2' : '#dcfce7'
      const badgeColor = isCredit ? '#991b1b' : '#065f46'
      return `
        <tr style="${t.is_reversed ? 'opacity:0.55;text-decoration:line-through;' : ''}">
          <td>${idx + 1}</td>
          <td>${new Date(t.created_at).toLocaleString()}</td>
          <td><strong>${printLabel}</strong></td>
          <td><span style="padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600;background:${badgeBg};color:${badgeColor};">${typeLabel}</span></td>
          <td>${t.order_id ? `Order #${t.slip_number || t.order_id}` : '-'}</td>
          <td style="font-weight:700;color:${isCredit ? '#dc2626' : '#16a34a'};">${isCredit ? '+' : '-'}${CURRENCY}${Number(Math.abs(t.amount)).toLocaleString()}</td>
          <td style="font-weight:700;">${CURRENCY}${Number(t.balance_after).toLocaleString()}</td>
          <td>${t.payment_method || 'Cash'}</td>
          <td>${t.notes || '-'}${t.is_reversed ? ` (Reversed: ${t.reversal_reason})` : ''}</td>
          <td>${t.recorded_by || 'Staff'}</td>
        </tr>
      `
    }).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${BRAND_NAME} - ${customerDetail.name} Khata Statement</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b; margin: 0; padding: 10px; }
    h2 { text-align: center; margin: 0 0 4px 0; color: #0f172a; }
    .subtitle { text-align: center; font-size: 12px; color: #64748b; margin-bottom: 16px; }
    .info-grid { display: flex; gap: 12px; margin-bottom: 16px; }
    .box { flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; background: #f8fafc; }
    .box-lbl { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 600; }
    .box-val { font-size: 17px; font-weight: 800; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    .footer { margin-top: 16px; text-align: right; font-size: 11px; color: #64748b; }
  </style>
</head>
<body>
  <h2>${BRAND_NAME} — Full Khata Statement</h2>
  <div class="subtitle">Customer: <strong>${customerDetail.name}</strong> (${customerDetail.phone}) ${customerDetail.address ? `| ${customerDetail.address}` : ''} | Generated: ${new Date().toLocaleString()}</div>
  <div class="info-grid">
    <div class="box"><div class="box-lbl">Total Credit</div><div class="box-val">${CURRENCY}${Number(customerDetail.total_credit || 0).toLocaleString()}</div></div>
    <div class="box"><div class="box-lbl">Payments Received</div><div class="box-val" style="color:#16a34a;">${CURRENCY}${Number(customerDetail.total_paid || 0).toLocaleString()}</div></div>
    <div class="box"><div class="box-lbl">Remaining Balance</div><div class="box-val" style="color:${parseFloat(customerDetail.balance) > 0 ? '#dc2626' : '#16a34a'};">${CURRENCY}${Number(customerDetail.balance || 0).toLocaleString()}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>#</th><th>Date & Time</th><th>Transaction</th><th>Type</th><th>Order #</th>
        <th>Amount</th><th>Balance</th><th>Method</th><th>Notes</th><th>Recorded By</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="10" style="text-align:center;padding:18px;color:#64748b;">No transactions found.</td></tr>'}
    </tbody>
  </table>
  <div class="footer">Total Records: ${transactions.length} | ${BRAND_NAME}</div>
</body>
</html>`
    triggerHiddenIframePrint(html)
  }

  // Export Excel (Full Customer Khata Statement)
  const handleExportCustomerExcel = () => {
    if (!customerDetail) return
    const rows = transactions.map((t, idx) => {
      const { isCredit, txLabel, typeLabel } = getTransactionMeta(t)
      return {
        'Sr.': idx + 1,
        'Date & Time': new Date(t.created_at).toLocaleString(),
        'Transaction': txLabel,
        'Type': typeLabel,
        'Order #': t.order_id ? `Order #${t.slip_number || t.order_id}` : '-',
        'Amount (Rs)': (isCredit ? 1 : -1) * Math.abs(parseFloat(t.amount || 0)),
        'Balance After (Rs)': parseFloat(t.balance_after || 0),
        'Payment Method': t.payment_method || 'Cash',
        'Notes': t.notes || '-',
        'Recorded By': t.recorded_by || 'Staff',
        'Status': t.is_reversed ? `Reversed (${t.reversal_reason || ''})` : 'Active'
      }
    })
    rows.push({
      'Sr.': '',
      'Date & Time': 'SUMMARY',
      'Transaction': customerDetail.name,
      'Type': customerDetail.phone,
      'Order #': `Total Credit: ${parseFloat(customerDetail.total_credit || 0)}`,
      'Amount (Rs)': `Total Paid: ${parseFloat(customerDetail.total_paid || 0)}`,
      'Balance After (Rs)': parseFloat(customerDetail.balance || 0),
      'Payment Method': '',
      'Notes': 'Remaining Outstanding Balance',
      'Recorded By': '',
      'Status': ''
    })
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Khata Ledger')
    const safeName = customerDetail.name.replace(/[^a-z0-9]/gi, '_')
    XLSX.writeFile(wb, `${BRAND_NAME}-Khata-${safeName}-${new Date().toISOString().split('T')[0]}.xlsx`)
    toast.success('Khata ledger exported to Excel!')
  }

  // Full Khata (All Customers) — Short Print, PDF, Excel
  const handlePrintAllCustomersShort = () => {
    const now = new Date()
    const totalCredit = customers.reduce((s, c) => s + parseFloat(c.total_credit || 0), 0)
    const totalPaid = customers.reduce((s, c) => s + parseFloat(c.total_paid || 0), 0)
    const totalBal = customers.reduce((s, c) => s + parseFloat(c.balance || 0), 0)
    const rowsHtml = customers.map(c => `
      <div class="row">
        <span class="c-name">${c.name}</span>
        <span class="c-bal">${CURRENCY}${Math.round(parseFloat(c.balance || 0)).toLocaleString()}</span>
      </div>
    `).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${BRAND_NAME} Full Khata Short Print</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 11px; color: #000; background: #fff; }
    .slip { width: 65mm; max-width: 65mm; padding: 3px 2mm 10px 1mm; overflow: hidden; }
    .center { text-align: center; }
    .title { font-size: 15px; font-weight: 700; text-transform: uppercase; }
    .sub { font-size: 11px; font-weight: 500; }
    .div { border-top: 1px dashed #000; margin: 5px 0; }
    .row { display: flex; justify-content: space-between; padding: 2px 0; font-size: 11px; }
    .row.head { font-weight: 700; border-bottom: 1px dotted #000; text-transform: uppercase; }
    .row.tot { font-size: 12.5px; font-weight: 700; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 3px 0; margin: 3px 0; }
    .c-name { flex: 1 1 auto; padding-right: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .c-bal { flex: 0 0 auto; font-weight: 600; text-align: right; }
  </style>
</head>
<body>
<div class="slip">
  <div class="center">
    <div class="title">${BRAND_NAME}</div>
    <div class="sub" style="font-weight:700;">FULL KHATA SUMMARY</div>
    <div class="sub">${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
  </div>
  <div class="div"></div>
  <div class="row"><span>Customers:</span><span>${customers.length}</span></div>
  <div class="row"><span>Total Credit:</span><span>${CURRENCY}${Math.round(totalCredit).toLocaleString()}</span></div>
  <div class="row"><span>Total Paid:</span><span>${CURRENCY}${Math.round(totalPaid).toLocaleString()}</span></div>
  <div class="row tot"><span>TOTAL DUES:</span><span>${CURRENCY}${Math.round(totalBal).toLocaleString()}</span></div>
  <div class="row head"><span class="c-name">Customer</span><span class="c-bal">Balance</span></div>
  ${rowsHtml || '<div class="center sub" style="padding:6px 0;">No customers</div>'}
  <div class="div"></div>
  <div class="center sub">End of Khata Summary</div>
</div>
</body>
</html>`
    triggerHiddenIframePrint(html)
  }

  const handleExportAllCustomersPDF = () => {
    const totalCredit = customers.reduce((s, c) => s + parseFloat(c.total_credit || 0), 0)
    const totalPaid = customers.reduce((s, c) => s + parseFloat(c.total_paid || 0), 0)
    const totalBal = customers.reduce((s, c) => s + parseFloat(c.balance || 0), 0)
    const rowsHtml = customers.map((c, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${c.name}</strong></td>
        <td>${c.phone}</td>
        <td>${c.address || '-'}</td>
        <td>${CURRENCY}${Number(c.total_credit || 0).toLocaleString()}</td>
        <td style="color:#16a34a;">${CURRENCY}${Number(c.total_paid || 0).toLocaleString()}</td>
        <td style="font-weight:700;color:${parseFloat(c.balance) > 0 ? '#dc2626' : '#16a34a'};">${CURRENCY}${Number(c.balance || 0).toLocaleString()}</td>
        <td>${c.status}</td>
      </tr>
    `).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${BRAND_NAME} - Full Khata Report</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b; margin: 0; padding: 10px; }
    h2 { text-align: center; margin: 0 0 4px 0; }
    .subtitle { text-align: center; font-size: 12px; color: #64748b; margin-bottom: 16px; }
    .info-grid { display: flex; gap: 12px; margin-bottom: 16px; }
    .box { flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; background: #f8fafc; }
    .box-lbl { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 600; }
    .box-val { font-size: 17px; font-weight: 800; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; }
    .footer { margin-top: 16px; text-align: right; font-size: 11px; color: #64748b; }
  </style>
</head>
<body>
  <h2>${BRAND_NAME} — Full Khata Customer Report</h2>
  <div class="subtitle">Generated: ${new Date().toLocaleString()} | Total Customers: ${customers.length}</div>
  <div class="info-grid">
    <div class="box"><div class="box-lbl">Total Credit</div><div class="box-val">${CURRENCY}${totalCredit.toLocaleString()}</div></div>
    <div class="box"><div class="box-lbl">Total Received</div><div class="box-val" style="color:#16a34a;">${CURRENCY}${totalPaid.toLocaleString()}</div></div>
    <div class="box"><div class="box-lbl">Total Outstanding</div><div class="box-val" style="color:${totalBal > 0 ? '#dc2626' : '#16a34a'};">${CURRENCY}${totalBal.toLocaleString()}</div></div>
  </div>
  <table>
    <thead>
      <tr><th>#</th><th>Customer Name</th><th>Phone</th><th>Address</th><th>Total Credit</th><th>Total Paid</th><th>Balance</th><th>Status</th></tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8" style="text-align:center;padding:20px;color:#64748b;">No customers found.</td></tr>'}
    </tbody>
  </table>
  <div class="footer">${BRAND_NAME}</div>
</body>
</html>`
    triggerHiddenIframePrint(html)
  }

  const handleExportAllCustomersExcel = () => {
    const rows = customers.map((c, idx) => ({
      'Sr.': idx + 1,
      'Customer Name': c.name,
      'Mobile Number': c.phone,
      'Address': c.address || '-',
      'Total Credit (Rs)': parseFloat(c.total_credit || 0),
      'Total Paid (Rs)': parseFloat(c.total_paid || 0),
      'Outstanding Balance (Rs)': parseFloat(c.balance || 0),
      'Status': c.status
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Full Khata')
    XLSX.writeFile(wb, `${BRAND_NAME}-Full-Khata-${new Date().toISOString().split('T')[0]}.xlsx`)
    toast.success('Full Khata exported to Excel!')
  }

  return (
    <div style={{ paddingBottom: 50 }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen color="var(--primary)" size={24} /> Khata & Customer Credit Management
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '4px 0 0 0' }}>
            Manage credit customers, account balances, payment history, and personalized customer discount packages.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {activeTab === 'customers' && (
            <>
              <button className="btn btn-secondary btn-sm" onClick={handlePrintAllCustomersShort} title="Print Short Khata Summary">
                <Printer size={15} /> Print (Short)
              </button>
              <button className="btn btn-secondary btn-sm" onClick={handleExportAllCustomersPDF} title="Save Full Khata to PDF">
                <FileText size={15} /> Save PDF
              </button>
              <button className="btn btn-secondary btn-sm" onClick={handleExportAllCustomersExcel} title="Export Full Khata to Excel">
                <FileSpreadsheet size={15} /> Excel
              </button>
              {isAdminOrDev && (
                <button className="btn btn-primary" onClick={handleOpenAddCustomer}>
                  <Plus size={16} /> Register Khata Customer
                </button>
              )}
            </>
          )}
          {activeTab === 'packages' && isAdminOrDev && (
            <button className="btn btn-primary" onClick={handleOpenAddPackage}>
              <Plus size={16} /> Create Discount Package
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="stock-nav-bar" style={{ marginBottom: 20 }}>
        <button 
          className={`stock-nav-btn ${activeTab === 'customers' ? 'active' : ''}`}
          onClick={() => setActiveTab('customers')}
        >
          <Users size={15} /> Khata Customers ({customers.length})
        </button>
        <button 
          className={`stock-nav-btn ${activeTab === 'packages' ? 'active' : ''}`}
          onClick={() => setActiveTab('packages')}
        >
          <Layers size={15} /> Reusable Discount Packages ({packages.length})
        </button>
        {activeTab === 'customer_detail' && (
          <button className="stock-nav-btn active">
            <Tag size={15} /> Customer Account: {customerDetail?.name}
          </button>
        )}
      </div>

      {/* ============================================================== */}
      {/* TAB 1: CUSTOMERS LIST                                          */}
      {/* ============================================================== */}
      {activeTab === 'customers' && (
        <div className="card" style={{ padding: 0 }}>
          {/* Filters Bar */}
          <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)' }}>Status:</span>
              {['all', 'Active', 'Inactive'].map(s => (
                <button
                  key={s}
                  className={`btn btn-xs ${statusFilter === s ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setStatusFilter(s)}
                >
                  {s === 'all' ? 'All Customers' : s}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={15} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)' }} />
              <input 
                type="text"
                placeholder="Search name or mobile..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="form-control"
                style={{ paddingLeft: 32, fontSize: 12, height: 32, width: 220 }}
              />
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer Name</th>
                  <th>Mobile Number</th>
                  <th>Discount Setup</th>
                  <th>Total Credit</th>
                  <th>Total Paid</th>
                  <th>Outstanding Balance</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={8} style={{ textAlign: 'center', padding: 30 }}>Loading customers...</td></tr>
                ) : customers.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                      No Khata customers found. Click "Register Khata Customer" to register your first credit client.
                    </td>
                  </tr>
                ) : (
                  customers.map(c => {
                    const balance = parseFloat(c.balance) || 0
                    return (
                      <tr key={c.id}>
                        <td style={{ fontWeight: 700 }}>
                          <span 
                            style={{ color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline' }}
                            onClick={() => openCustomerDetail(c.id)}
                          >
                            {c.name}
                          </span>
                        </td>
                        <td style={{ fontWeight: 500 }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <Phone size={13} color="var(--text-muted)" /> {c.phone}
                          </span>
                        </td>
                        <td>
                          {c.discount_mode === 'custom' ? (
                            <span className="badge badge-primary" style={{ fontSize: 11 }}>
                              Custom Rules ({c.active_custom_rules_count || 0})
                            </span>
                          ) : c.discount_mode === 'package' && c.package_name ? (
                            <span className="badge badge-info" style={{ fontSize: 11 }}>
                              Pkg: {c.package_name}
                            </span>
                          ) : c.default_discount > 0 ? (
                            <span className="badge badge-secondary" style={{ fontSize: 11 }}>
                              Default {c.default_discount}%
                            </span>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No Discount</span>
                          )}
                        </td>
                        <td style={{ fontWeight: 600 }}>Rs {Number(c.total_credit).toLocaleString()}</td>
                        <td style={{ color: '#16a34a', fontWeight: 600 }}>Rs {Number(c.total_paid).toLocaleString()}</td>
                        <td style={{ fontWeight: 800, fontSize: 14, color: balance > 0 ? '#dc2626' : '#16a34a' }}>
                          Rs {Number(balance).toLocaleString()}
                        </td>
                        <td>
                          <span className={`badge ${c.status === 'Active' ? 'badge-success' : 'badge-danger'}`}>
                            {c.status}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            <button 
                              className="btn btn-xs btn-primary"
                              onClick={() => openCustomerDetail(c.id)}
                            >
                              Account / Ledger <ChevronRight size={13} />
                            </button>
                            {isAdminOrDev && (
                              <button 
                                className="btn btn-xs btn-secondary"
                                onClick={() => handleOpenEditCustomer(c)}
                              >
                                <Edit2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 2: REUSABLE DISCOUNT PACKAGES                              */}
      {/* ============================================================== */}
      {activeTab === 'packages' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 }}>
          {packages.length === 0 ? (
            <div className="card" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
              No reusable discount packages created yet. Create a VIP or Regular customer discount package to apply to multiple clients at once.
            </div>
          ) : (
            packages.map(pkg => {
              const rules = Array.isArray(pkg.rules) ? pkg.rules : []
              return (
                <div key={pkg.id} className="card" style={{ display: 'flex', flexDirection: 'column', padding: 20 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                    <div>
                      <h3 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>{pkg.name}</h3>
                      <p style={{ color: 'var(--text-muted)', fontSize: 12, margin: '4px 0 0 0' }}>
                        {pkg.description || 'No description provided'}
                      </p>
                    </div>
                    <span className={`badge ${pkg.status === 'Active' ? 'badge-success' : 'badge-secondary'}`}>
                      {pkg.status}
                    </span>
                  </div>

                  {/* Rules list */}
                  <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, marginBottom: 14, flex: 1, border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6, textTransform: 'uppercase' }}>
                      Rules ({rules.length}):
                    </div>
                    {rules.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No rules defined.</div>
                    ) : (
                      rules.map((r, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: i < rules.length - 1 ? '1px dashed #e2e8f0' : 'none' }}>
                          <span style={{ fontWeight: 500 }}>{r.target_name || r.type}</span>
                          <span style={{ fontWeight: 700, color: r.discount_type === 'fixed' ? '#047857' : 'var(--primary)' }}>
                            {r.discount_type === 'fixed' ? `${CURRENCY}${parseFloat(r.discount_value || r.fixed_discount || 0).toFixed(2)} OFF` : `${r.discount_percent || r.discount_value}% OFF`}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
                    Assigned to: <strong style={{ color: 'var(--text-primary)' }}>{pkg.assigned_customers_count || 0} customer(s)</strong>
                  </div>

                  {/* Package Actions */}
                  {isAdminOrDev && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 'auto', flexWrap: 'wrap' }}>
                      <button 
                        className="btn btn-xs btn-primary"
                        onClick={() => handleOpenAssignModal(pkg)}
                      >
                        <Users size={13} /> Assign to Customers
                      </button>
                      <button 
                        className="btn btn-xs btn-secondary"
                        onClick={() => handleOpenEditPackage(pkg)}
                      >
                        <Edit2 size={13} /> Edit
                      </button>
                      <button 
                        className="btn btn-xs btn-secondary"
                        onClick={() => handleDuplicatePackage(pkg)}
                        title="Duplicate Package"
                      >
                        <Copy size={13} />
                      </button>
                      <button 
                        className="btn btn-xs btn-danger"
                        onClick={() => handleDeletePackage(pkg)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 3: CUSTOMER DETAIL / ACCOUNT & LEDGER                      */}
      {/* ============================================================== */}
      {activeTab === 'customer_detail' && customerDetail && (
        <div>
          <button 
            className="btn btn-secondary btn-sm" 
            style={{ marginBottom: 16 }}
            onClick={() => setActiveTab('customers')}
          >
            ← Back to Customer List
          </button>

          {/* Profile & Balance Card */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginBottom: 20 }}>
            {/* Customer Info Card */}
            <div className="card" style={{ padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{customerDetail.name}</h3>
                {isAdminOrDev && (
                  <button className="btn btn-xs btn-secondary" onClick={() => handleOpenEditCustomer(customerDetail)}>
                    <Edit2 size={12} /> Edit Details
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, color: 'var(--text-secondary)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Phone size={14} color="var(--primary)" /> {customerDetail.phone}
                </span>
                {customerDetail.address && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={14} color="var(--primary)" /> {customerDetail.address}
                  </span>
                )}
                {customerDetail.notes && (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Notes: {customerDetail.notes}
                  </span>
                )}
              </div>
            </div>

            {/* Financial Ledger Balance */}
            <div className="khata-balance-card">
              <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.8, color: '#94a3b8', fontWeight: 600 }}>
                REMAINING OUTSTANDING BALANCE
              </div>
              <div style={{ fontSize: 28, fontWeight: 900, color: parseFloat(customerDetail.balance) > 0 ? '#f87171' : '#34d399', margin: '4px 0 10px 0' }}>
                Rs {Number(customerDetail.balance).toLocaleString()}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, borderTop: '1px solid rgba(255,255,255,0.15)', paddingTop: 8, gap: 8, flexWrap: 'wrap' }}>
                <span>Total Credit: <strong>Rs {Number(customerDetail.total_credit).toLocaleString()}</strong></span>
                <span>Payments Received: <strong style={{ color: '#34d399' }}>Rs {Number(customerDetail.total_paid).toLocaleString()}</strong></span>
              </div>
            </div>

            {/* Quick Settlement Actions */}
            <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button 
                  className="btn btn-primary" 
                  style={{ flex: 1, background: '#10b981', borderColor: '#10b981', justifyContent: 'center', opacity: parseFloat(customerDetail.balance) <= 0 ? 0.55 : 1 }}
                  onClick={handleOpenPaymentModal}
                  disabled={parseFloat(customerDetail.balance) <= 0}
                  title={parseFloat(customerDetail.balance) <= 0 ? 'No outstanding balance' : 'Receive partial or full payment'}
                >
                  <DollarSign size={16} /> Receive Payment
                </button>
                <button 
                  className="btn btn-primary" 
                  style={{ flex: 1, background: '#0ea5e9', borderColor: '#0ea5e9', justifyContent: 'center', opacity: parseFloat(customerDetail.balance) <= 0 ? 0.55 : 1 }}
                  onClick={handleOpenClearDuesModal}
                  disabled={parseFloat(customerDetail.balance) <= 0}
                  title={parseFloat(customerDetail.balance) <= 0 ? 'Balance already cleared' : 'Settle full outstanding balance to zero'}
                >
                  <CheckCircle2 size={16} /> Clear All Dues
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button 
                  className="btn btn-secondary btn-sm"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={handlePrintStatement}
                  title="Print compact short-form thermal slip"
                >
                  <Printer size={15} /> Print (Short)
                </button>
                <button 
                  className="btn btn-secondary btn-sm"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={handleExportCustomerPDF}
                  title="Save full Khata statement to PDF"
                >
                  <FileText size={15} /> PDF
                </button>
                <button 
                  className="btn btn-secondary btn-sm"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={handleExportCustomerExcel}
                  title="Export full Khata ledger to Excel"
                >
                  <FileSpreadsheet size={15} /> Excel
                </button>
              </div>
            </div>
          </div>

          {/* Customer Discount Configuration Box */}
          <div className="card" style={{ padding: 20, marginBottom: 25, border: '1px solid #cbd5e1' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Tag size={16} color="var(--primary)" /> Discount Management for {customerDetail.name}
                </h3>
                <small style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  Priority: 1. Customer-Specific Rules → 2. Assigned Discount Package → 3. No Discount. Stacking is strictly prevented.
                </small>
              </div>

              {/* Mode Selector */}
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Active Method:</span>
                {[
                  { key: 'custom', label: 'Use Custom Discount' },
                  { key: 'package', label: 'Use Assigned Package' },
                  { key: 'none', label: 'No Discount' }
                ].map(m => (
                  <button
                    key={m.key}
                    type="button"
                    className={`btn btn-xs ${customerDetail.discount_mode === m.key ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handleUpdateDiscountMode(m.key)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Package Assignment View if mode is 'package' */}
            {customerDetail.discount_mode === 'package' && (
              <div style={{ background: '#f8fafc', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 12 }}>
                <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 6 }}>Assigned Discount Package:</label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <select 
                    className="form-control"
                    style={{ maxWidth: 300 }}
                    value={customerDetail.discount_package_id || ''}
                    onChange={e => handleUpdateDiscountMode('package', e.target.value)}
                  >
                    <option value="">-- Select Package --</option>
                    {packages.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  {customerDetail.package_name && (
                    <span className="badge badge-success">Active: {customerDetail.package_name}</span>
                  )}
                </div>
              </div>
            )}

            {/* Custom Rules List if mode is 'custom' */}
            {customerDetail.discount_mode === 'custom' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>Configured Rules ({customDiscounts.length}):</span>
                  {isAdminOrDev && (
                    <button className="btn btn-xs btn-primary" onClick={() => setIsRuleModalOpen(true)}>
                      <Plus size={13} /> Add Custom Rule
                    </button>
                  )}
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Rule Applies To</th>
                        <th>Target (Category / Item)</th>
                        <th>Discount</th>
                        <th>Start Date</th>
                        <th>Expiry Date</th>
                        <th>Status</th>
                        {isAdminOrDev && <th style={{ textAlign: 'right' }}>Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {customDiscounts.length === 0 ? (
                        <tr><td colSpan={isAdminOrDev ? 7 : 6} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No custom discount rules added yet.</td></tr>
                      ) : (
                        customDiscounts.map(r => (
                          <tr key={r.id}>
                            <td style={{ fontWeight: 600, textTransform: 'capitalize' }}>
                              {r.applies_to.replace('_', ' ')}
                            </td>
                            <td>
                              {r.applies_to === 'entire_order' ? 'Entire Order' : (r.category_name || r.item_name || '-')}
                            </td>
                            <td style={{ fontWeight: 800 }}>
                              {r.discount_type === 'fixed' ? (
                                <span style={{ color: '#047857', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  {CURRENCY}{parseFloat(r.discount_value || r.fixed_discount || 0).toFixed(2)}
                                  <span style={{ fontSize: 10, background: '#d1fae5', color: '#047857', padding: '1px 5px', borderRadius: 4, fontWeight: 700 }}>Fixed</span>
                                </span>
                              ) : (
                                <span style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  {r.discount_percent || r.discount_value}%
                                  <span style={{ fontSize: 10, background: '#dbeafe', color: '#1d4ed8', padding: '1px 5px', borderRadius: 4, fontWeight: 700 }}>Percent</span>
                                </span>
                              )}
                            </td>
                            <td>{r.start_date ? new Date(r.start_date).toLocaleDateString() : 'Immediate'}</td>
                            <td>{r.expiry_date ? new Date(r.expiry_date).toLocaleDateString() : 'No expiry'}</td>
                            <td>
                              <span className={`badge ${r.is_active ? 'badge-success' : 'badge-secondary'}`}>
                                {r.is_active ? 'Active' : 'Disabled'}
                              </span>
                            </td>
                            {isAdminOrDev && (
                              <td style={{ textAlign: 'right' }}>
                                <button className="btn btn-xs btn-danger" onClick={() => handleDeleteRule(r.id)}>
                                  <Trash2 size={13} />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Transactions / Ledger Table */}
          <div className="card" style={{ padding: 0 }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Wallet size={17} color="var(--primary)" />
                <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Transaction History & Ledger</h3>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {transactions.length} record(s)
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date & Time</th>
                    <th>Transaction</th>
                    <th>Type</th>
                    <th>Order #</th>
                    <th>Amount</th>
                    <th>Balance</th>
                    <th>Method</th>
                    <th>Notes</th>
                    <th>Recorded By</th>
                    {isAdminOrDev && <th style={{ textAlign: 'right' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {transactions.length === 0 ? (
                    <tr><td colSpan={isAdminOrDev ? 10 : 9} style={{ textAlign: 'center', padding: 30, color: 'var(--text-muted)' }}>No transactions found for this customer.</td></tr>
                  ) : (
                    transactions.map(t => {
                      const isCredit = t.type === 'Credit'
                      const isDebit = t.type === 'Debit' || t.type === 'Payment'
                      const isClearDues = isDebit && (t.notes || '').toLowerCase().startsWith('clear dues')
                      const txLabel = isCredit
                        ? `Order #${t.slip_number || t.order_id || '-'} Credit`
                        : isClearDues
                          ? 'Clear Dues'
                          : isDebit
                            ? 'Payment Received'
                            : (t.type || 'Adjustment')

                      return (
                        <tr key={t.id} style={t.is_reversed ? { opacity: 0.5, textDecoration: 'line-through' } : {}}>
                          <td style={{ fontWeight: 500, fontSize: 12 }}>
                            {new Date(t.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td style={{ fontWeight: 600 }}>{txLabel}</td>
                          <td>
                            <span className={`badge ${isCredit ? 'badge-danger' : isDebit ? 'badge-success' : 'badge-warning'}`}>
                              {isCredit ? 'Credit' : isDebit ? 'Debit' : t.type}
                            </span>
                          </td>
                          <td>
                            {t.order_id ? (
                              <span 
                                style={{ color: 'var(--primary)', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline' }}
                                onClick={() => handleOpenOrderSlip(t.order_id)}
                                title="View Order Slip"
                              >
                                Order #{t.slip_number || t.order_id}
                              </span>
                            ) : '-'}
                          </td>
                          <td style={{ fontWeight: 800, color: isCredit ? '#dc2626' : '#16a34a' }}>
                            {isCredit ? '+' : '-'}Rs {Number(Math.abs(t.amount)).toLocaleString()}
                          </td>
                          <td style={{ fontWeight: 700 }}>
                            Rs {Number(t.balance_after).toLocaleString()}
                          </td>
                          <td>{t.payment_method || 'Cash'}</td>
                          <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            {t.notes}
                            {t.is_reversed && <div style={{ color: '#dc2626', fontWeight: 600 }}>Reversed: {t.reversal_reason}</div>}
                          </td>
                          <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{t.recorded_by || 'Staff'}</td>
                          {isAdminOrDev && (
                            <td style={{ textAlign: 'right' }}>
                              {!t.is_reversed && (
                                <button 
                                  className="btn btn-xs btn-secondary" 
                                  title="Reverse Transaction"
                                  onClick={() => handleReverseTransaction(t)}
                                >
                                  Reverse
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 1: REGISTER / EDIT CUSTOMER                             */}
      {/* ============================================================== */}
      {isCustomerModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsCustomerModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 500 }}>
            <div className="modal-header">
              <h3>{editingCustomer ? 'Edit Customer' : 'Register Khata Customer'}</h3>
              <button className="modal-close" onClick={() => setIsCustomerModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleCustomerSubmit} style={{ padding: 20 }}>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <label>Customer Name *</label>
                <input 
                  className="form-control" 
                  value={customerForm.name} 
                  onChange={e => setCustomerForm({ ...customerForm, name: e.target.value })} 
                  required 
                  autoFocus
                />
              </div>

              <div className="form-group" style={{ marginBottom: 12 }}>
                <label>Mobile Number *</label>
                <input 
                  className="form-control" 
                  placeholder="0300-1234567"
                  value={customerForm.phone} 
                  onChange={e => setCustomerForm({ ...customerForm, phone: e.target.value })} 
                  required 
                />
              </div>

              <div className="form-group" style={{ marginBottom: 12 }}>
                <label>Address (Optional)</label>
                <input 
                  className="form-control" 
                  placeholder="Street / Area"
                  value={customerForm.address} 
                  onChange={e => setCustomerForm({ ...customerForm, address: e.target.value })} 
                />
              </div>

              <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Default Discount (%)</label>
                  <input 
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    className="form-control" 
                    placeholder="0"
                    value={customerForm.default_discount} 
                    onChange={e => setCustomerForm({ ...customerForm, default_discount: e.target.value })} 
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Status</label>
                  <select 
                    className="form-control"
                    value={customerForm.status}
                    onChange={e => setCustomerForm({ ...customerForm, status: e.target.value })}
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 16 }}>
                <label>Notes (Optional)</label>
                <textarea 
                  className="form-control" 
                  rows={2}
                  value={customerForm.notes} 
                  onChange={e => setCustomerForm({ ...customerForm, notes: e.target.value })} 
                />
              </div>

              <div className="modal-footer" style={{ borderTop: 'none', padding: 0 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsCustomerModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">{editingCustomer ? 'Save Changes' : 'Register'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 2: RECEIVE PAYMENT (DEBIT TRANSACTION)                   */}
      {/* ============================================================== */}
      {isPaymentModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay') && !submittingPayment) setIsPaymentModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <DollarSign size={20} color="#10b981" /> Receive Payment (Debit)
              </h3>
              <button className="modal-close" onClick={() => !submittingPayment && setIsPaymentModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={handlePaymentSubmit} style={{ padding: 20 }}>
              <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, marginBottom: 16 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Customer:</div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>{customerDetail?.name}</div>
                <div style={{ fontSize: 13, color: '#dc2626', fontWeight: 600, marginTop: 4 }}>
                  Outstanding Balance: Rs {Number(customerDetail?.balance || 0).toLocaleString()}
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label style={{ margin: 0 }}>Payment Amount (Rs) *</label>
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary"
                    onClick={() => setPaymentForm({ ...paymentForm, amount: String(parseFloat(customerDetail?.balance || 0)) })}
                  >
                    Full: Rs {Number(customerDetail?.balance || 0).toLocaleString()}
                  </button>
                </div>
                <input 
                  type="number"
                  step="any"
                  min="0.01"
                  max={parseFloat(customerDetail?.balance || 0)}
                  className="form-control" 
                  placeholder="0.00"
                  value={paymentForm.amount} 
                  onChange={e => setPaymentForm({ ...paymentForm, amount: e.target.value })} 
                  required 
                  autoFocus
                />
                {parseFloat(paymentForm.amount) > parseFloat(customerDetail?.balance || 0) && (
                  <small style={{ color: '#dc2626', fontWeight: 600, display: 'block', marginTop: 4 }}>
                    Amount cannot exceed outstanding balance (Rs {Number(customerDetail?.balance || 0).toLocaleString()}).
                  </small>
                )}
              </div>

              <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Payment Method</label>
                  <select 
                    className="form-control"
                    value={paymentForm.payment_method}
                    onChange={e => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Online / Card">Online / Card</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Date</label>
                  <input 
                    type="date"
                    className="form-control"
                    value={paymentForm.date}
                    onChange={e => setPaymentForm({ ...paymentForm, date: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 16 }}>
                <label>Notes / Memo (Optional)</label>
                <input 
                  type="text"
                  className="form-control"
                  placeholder="e.g. Received via cash counter"
                  value={paymentForm.notes}
                  onChange={e => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                />
              </div>

              <div className="modal-footer" style={{ borderTop: 'none', padding: 0, display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" disabled={submittingPayment} onClick={() => setIsPaymentModalOpen(false)}>Cancel</button>
                <button 
                  type="submit" 
                  className="btn btn-primary" 
                  style={{ background: '#10b981', borderColor: '#10b981' }}
                  disabled={submittingPayment || parseFloat(paymentForm.amount) > parseFloat(customerDetail?.balance || 0)}
                >
                  {submittingPayment ? 'Saving...' : 'Save Payment'}
                </button>
                <button 
                  type="button" 
                  className="btn btn-primary" 
                  style={{ background: '#0ea5e9', borderColor: '#0ea5e9', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  disabled={submittingPayment || parseFloat(paymentForm.amount) > parseFloat(customerDetail?.balance || 0)}
                  onClick={(e) => handlePaymentSubmit(e, true)}
                >
                  <Printer size={15} /> {submittingPayment ? 'Saving...' : 'Save and Print'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 2B: CLEAR DUES CONFIRMATION MODAL                        */}
      {/* ============================================================== */}
      {isClearDuesModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay') && !submittingClearDues) setIsClearDuesModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={20} color="#0ea5e9" /> Clear All Dues
              </h3>
              <button className="modal-close" onClick={() => !submittingClearDues && setIsClearDuesModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleClearDuesSubmit} style={{ padding: 20 }}>
              <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', padding: 14, borderRadius: 8, marginBottom: 16 }}>
                <div style={{ fontSize: 12, color: '#0369a1', fontWeight: 600 }}>CUSTOMER</div>
                <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{customerDetail?.name}</div>
                <div style={{ fontSize: 12, color: '#0369a1', fontWeight: 600 }}>CURRENT OUTSTANDING BALANCE</div>
                <div style={{ fontSize: 24, fontWeight: 900, color: '#dc2626' }}>
                  Rs {Number(customerDetail?.balance || 0).toLocaleString()}
                </div>
                <div style={{ fontSize: 12, color: '#334155', marginTop: 6 }}>
                  Confirm receiving the full outstanding amount. This will record a <strong>DEBIT</strong> transaction and set the remaining balance to <strong>Rs 0</strong>.
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Payment Method</label>
                <select 
                  className="form-control"
                  value={clearDuesForm.payment_method}
                  onChange={e => setClearDuesForm({ ...clearDuesForm, payment_method: e.target.value })}
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Online / Card">Online / Card</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Notes (Optional)</label>
                <input 
                  type="text"
                  className="form-control"
                  placeholder="e.g. Full settlement received"
                  value={clearDuesForm.notes}
                  onChange={e => setClearDuesForm({ ...clearDuesForm, notes: e.target.value })}
                />
              </div>

              <div className="modal-footer" style={{ borderTop: 'none', padding: 0 }}>
                <button type="button" className="btn btn-secondary" disabled={submittingClearDues} onClick={() => setIsClearDuesModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ background: '#0ea5e9', borderColor: '#0ea5e9' }} disabled={submittingClearDues}>
                  {submittingClearDues ? 'Processing...' : `Confirm & Clear Rs ${Number(customerDetail?.balance || 0).toLocaleString()}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 3: ADD CUSTOMER DISCOUNT RULE                            */}
      {/* ============================================================== */}
      {isRuleModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsRuleModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3>Add Discount Rule for {customerDetail?.name}</h3>
              <button className="modal-close" onClick={() => setIsRuleModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleAddDiscountRule} style={{ padding: 20 }}>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <label>Apply Discount On *</label>
                <select 
                  className="form-control"
                  value={ruleForm.applies_to}
                  onChange={e => setRuleForm({ ...ruleForm, applies_to: e.target.value })}
                >
                  <option value="entire_order">Entire Order</option>
                  <option value="category">Specific Menu Category</option>
                  <option value="item">Specific Menu Item</option>
                </select>
              </div>

              {ruleForm.applies_to === 'category' && (
                <div className="form-group" style={{ marginBottom: 12 }}>
                  <label>Select Category *</label>
                  <select 
                    className="form-control"
                    value={ruleForm.category_id}
                    onChange={e => setRuleForm({ ...ruleForm, category_id: e.target.value })}
                    required
                  >
                    <option value="">-- Choose Category --</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}

              {ruleForm.applies_to === 'item' && (
                <div className="form-group" style={{ marginBottom: 12 }}>
                  <label>Select Menu Item *</label>
                  <select 
                    className="form-control"
                    value={ruleForm.item_id}
                    onChange={e => setRuleForm({ ...ruleForm, item_id: e.target.value })}
                    required
                  >
                    <option value="">-- Choose Item --</option>
                    {menuItems.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </div>
              )}

              <div className="form-group" style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 6 }}>Discount Type *</label>
                <div style={{ display: 'flex', gap: 14 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
                    <input 
                      type="radio" 
                      name="ruleDiscountType" 
                      value="percent" 
                      checked={ruleForm.discount_type !== 'fixed'} 
                      onChange={() => setRuleForm({ ...ruleForm, discount_type: 'percent' })} 
                    />
                    Percentage (%)
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
                    <input 
                      type="radio" 
                      name="ruleDiscountType" 
                      value="fixed" 
                      checked={ruleForm.discount_type === 'fixed'} 
                      onChange={() => setRuleForm({ ...ruleForm, discount_type: 'fixed' })} 
                    />
                    Fixed Amount ({CURRENCY})
                  </label>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>
                  {ruleForm.discount_type === 'fixed' ? `Discount Amount (${CURRENCY}) *` : 'Discount Percentage (%) *'}
                </label>
                <input 
                  type="number"
                  step="any"
                  min="0.01"
                  max={ruleForm.discount_type === 'fixed' ? undefined : "100"}
                  className="form-control"
                  placeholder={ruleForm.discount_type === 'fixed' ? 'e.g. 50' : 'e.g. 10'}
                  value={ruleForm.discount_value || ruleForm.discount_percent}
                  onChange={e => setRuleForm({ ...ruleForm, discount_value: e.target.value, discount_percent: e.target.value })}
                  required
                />
              </div>

              <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Start Date (Optional)</label>
                  <input 
                    type="date"
                    className="form-control"
                    value={ruleForm.start_date}
                    onChange={e => setRuleForm({ ...ruleForm, start_date: e.target.value })}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Expiry Date (Optional)</label>
                  <input 
                    type="date"
                    className="form-control"
                    value={ruleForm.expiry_date}
                    onChange={e => setRuleForm({ ...ruleForm, expiry_date: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer" style={{ borderTop: 'none', padding: 0 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsRuleModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Rule</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 4: CREATE / EDIT DISCOUNT PACKAGE                       */}
      {/* ============================================================== */}
      {isPackageModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsPackageModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 560 }}>
            <div className="modal-header">
              <h3>{editingPackage ? 'Edit Discount Package' : 'Create Reusable Discount Package'}</h3>
              <button className="modal-close" onClick={() => setIsPackageModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleSavePackage} style={{ padding: 20 }}>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <label>Package Name *</label>
                <input 
                  className="form-control"
                  placeholder="e.g. VIP Customer Package, Corporate Staff 15%"
                  value={packageForm.name}
                  onChange={e => setPackageForm({ ...packageForm, name: e.target.value })}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 16 }}>
                <label>Description (Optional)</label>
                <input 
                  className="form-control"
                  placeholder="e.g. Applicable to corporate and bulk orders"
                  value={packageForm.description}
                  onChange={e => setPackageForm({ ...packageForm, description: e.target.value })}
                />
              </div>

              {/* Add Rule sub-form */}
              <div style={{ background: '#f8fafc', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 16 }}>
                <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 8 }}>Add Rule to Package:</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 8 }}>
                  <select 
                    className="form-control"
                    value={packageRuleInput.type}
                    onChange={e => setPackageRuleInput({ ...packageRuleInput, type: e.target.value, target_id: '' })}
                  >
                    <option value="entire_order">Entire Order</option>
                    <option value="category">Category</option>
                    <option value="item">Menu Item</option>
                  </select>

                  {packageRuleInput.type === 'category' && (
                    <select 
                      className="form-control"
                      value={packageRuleInput.target_id}
                      onChange={e => setPackageRuleInput({ ...packageRuleInput, target_id: e.target.value })}
                    >
                      <option value="">Select Category</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}

                  {packageRuleInput.type === 'item' && (
                    <select 
                      className="form-control"
                      value={packageRuleInput.target_id}
                      onChange={e => setPackageRuleInput({ ...packageRuleInput, target_id: e.target.value })}
                    >
                      <option value="">Select Item</option>
                      {menuItems.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                  )}

                  <select
                    className="form-control"
                    style={{ maxWidth: 120 }}
                    value={packageRuleInput.discount_type || 'percent'}
                    onChange={e => setPackageRuleInput({ ...packageRuleInput, discount_type: e.target.value })}
                  >
                    <option value="percent">% Percent</option>
                    <option value="fixed">{CURRENCY} Fixed</option>
                  </select>

                  <input 
                    type="number"
                    step="any"
                    min="0.01"
                    max={packageRuleInput.discount_type === 'fixed' ? undefined : "100"}
                    className="form-control"
                    placeholder={packageRuleInput.discount_type === 'fixed' ? 'Amount' : 'Percent %'}
                    value={packageRuleInput.discount_value || packageRuleInput.discount_percent}
                    onChange={e => setPackageRuleInput({ ...packageRuleInput, discount_value: e.target.value, discount_percent: e.target.value })}
                  />
                </div>
                <button type="button" className="btn btn-xs btn-primary" onClick={handleAddRuleToPackage}>
                  + Add Rule
                </button>
              </div>

              {/* Added Rules in Package */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 6 }}>Current Rules in Package ({packageForm.rules.length}):</label>
                {packageForm.rules.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No rules added yet.</div>
                ) : (
                  packageForm.rules.map((r, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: 'white', border: '1px solid #e2e8f0', borderRadius: 6, marginBottom: 4, fontSize: 12 }}>
                      <span><strong>{r.target_name || r.type}</strong>: {r.discount_type === 'fixed' ? `${CURRENCY}${parseFloat(r.discount_value || r.fixed_discount || 0).toFixed(2)} Flat OFF` : `${r.discount_percent || r.discount_value}% OFF`}</span>
                      <button type="button" className="btn btn-xs btn-danger" onClick={() => handleRemoveRuleFromPackage(i)}>✕</button>
                    </div>
                  ))
                )}
              </div>

              <div className="modal-footer" style={{ borderTop: 'none', padding: 0 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsPackageModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">{editingPackage ? 'Save Package' : 'Create Package'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 5: ASSIGN PACKAGE TO MULTIPLE CUSTOMERS                  */}
      {/* ============================================================== */}
      {isAssignModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsAssignModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <h3>Assign Package to Customers</h3>
              <button className="modal-close" onClick={() => setIsAssignModalOpen(false)}>✕</button>
            </div>
            <div style={{ padding: 20 }}>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
                Select active Khata customers to apply this package to:
              </p>

              <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8, padding: 8, marginBottom: 16 }}>
                {customers.map(c => {
                  const isChecked = selectedCustIdsForAssign.includes(c.id)
                  return (
                    <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 6, cursor: 'pointer', background: isChecked ? 'rgba(14, 165, 233, 0.08)' : 'transparent' }}>
                      <input 
                        type="checkbox"
                        checked={isChecked}
                        onChange={e => {
                          if (e.target.checked) {
                            setSelectedCustIdsForAssign([...selectedCustIdsForAssign, c.id])
                          } else {
                            setSelectedCustIdsForAssign(selectedCustIdsForAssign.filter(id => id !== c.id))
                          }
                        }}
                      />
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>({c.phone})</span>
                    </label>
                  )
                })}
              </div>

              <div className="modal-footer" style={{ borderTop: 'none', padding: 0 }}>
                <button className="btn btn-secondary" onClick={() => setIsAssignModalOpen(false)}>Cancel</button>
                <button className="btn btn-primary" onClick={handleAssignPackageSubmit}>
                  Confirm Assignment ({selectedCustIdsForAssign.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 6: ORDER DETAIL & PRINTABLE SLIP MODAL                   */}
      {/* ============================================================== */}
      {selectedOrderForModal && (
        <OrderDetailModal
          order={selectedOrderForModal}
          onClose={() => setSelectedOrderForModal(null)}
        />
      )}
    </div>
  )
}
