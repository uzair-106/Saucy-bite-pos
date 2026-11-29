import { useState, useEffect } from 'react'
import { 
  DollarSign, Plus, Calendar, Search, Filter, RefreshCw, 
  Flame, Zap, Wifi, Layers, Edit2, Trash2, CheckCircle2, 
  AlertCircle, History, X, TrendingUp, Users, ChevronDown, 
  HelpCircle, Shield, FileText, ArrowUpDown, Calculator, Wallet
} from 'lucide-react'
import toast from 'react-hot-toast'
import axios from '../api'
import { useAuth } from '../contexts/AuthContext'
import { CURRENCY } from '../config'

export default function Expenses() {
  const { user } = useAuth()
  const isAdminOrDev = ['admin', 'developer'].includes((user?.role || '').toLowerCase())

  // Date Filter State
  const [preset, setPreset] = useState('this_month')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  // Data State
  const [expenses, setExpenses] = useState([])
  const [categoryTotals, setCategoryTotals] = useState({
    Utility: 0,
    Fuel: 0,
    Cylinder: 0,
    Salary: 0,
    Other: 0,
    ManualProductionCost: 0,
    AutoProductionCost: 0,
    GrandTotal: 0
  })
  const [utilityBreakdown, setUtilityBreakdown] = useState({})
  const [fuelSummary, setFuelSummary] = useState({ todayTotal: 0, monthlyTotal: 0 })
  const [cylinderSummary, setCylinderSummary] = useState({ todayTotal: 0, monthlyTotal: 0, monthlyQty: 0 })
  const [todayTotalExpenses, setTodayTotalExpenses] = useState(0)
  const [settings, setSettings] = useState({ enable_salary: true, enable_manual_production_cost: true, enable_auto_production_cost: false })

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isEdit, setIsEdit] = useState(false)
  const [editId, setEditId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [auditModalItem, setAuditModalItem] = useState(null)

  const getLocalDate = (d = new Date()) => {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  // Form State
  const [form, setForm] = useState({
    category: 'Fuel',
    subcategory: 'Daily Fuel',
    expense_name: '',
    amount: '',
    quantity: '1',
    billing_period: getLocalDate().slice(0, 7), // YYYY-MM
    expense_date: getLocalDate(),
    notes: ''
  })

  const fetchExpenses = async () => {
    setLoading(true)
    try {
      let queryParams = []
      if (preset === 'custom' && customFrom && customTo) {
        queryParams.push(`from=${customFrom}&to=${customTo}`)
      } else {
        queryParams.push(`preset=${preset}`)
      }
      if (selectedCategory && selectedCategory !== 'all') {
        queryParams.push(`category=${selectedCategory}`)
      }
      if (search && search.trim()) {
        queryParams.push(`search=${encodeURIComponent(search.trim())}`)
      }

      const res = await axios.get(`/api/expenses?${queryParams.join('&')}&_t=${Date.now()}`)
      setExpenses(res.data.expenses || [])
      setCategoryTotals(res.data.categoryTotals || {})
      setUtilityBreakdown(res.data.utilityBreakdown || {})
      setFuelSummary(res.data.fuelSummary || { todayTotal: 0, monthlyTotal: 0 })
      setCylinderSummary(res.data.cylinderSummary || { todayTotal: 0, monthlyTotal: 0, monthlyQty: 0 })
      setTodayTotalExpenses(res.data.todayTotalExpenses || 0)
      if (res.data.settings) setSettings(res.data.settings)
    } catch (err) {
      console.error(err)
      toast.error('Failed to load expenses: ' + (err?.response?.data?.error || err.message))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchExpenses()
    const onRefresh = () => fetchExpenses()
    window.addEventListener('app_global_refresh', onRefresh)
    return () => window.removeEventListener('app_global_refresh', onRefresh)
  }, [preset, selectedCategory, search])

  const handleApplyCustomDate = (e) => {
    e.preventDefault()
    if (!customFrom || !customTo) return toast.error('Please select both From and To dates')
    setPreset('custom')
    fetchExpenses()
  }

  // Open Modal
  const handleOpenAdd = (defaultCat = 'Fuel') => {
    setIsEdit(false)
    setEditId(null)
    setForm({
      category: defaultCat,
      subcategory: defaultCat === 'Utility' ? 'Electricity Bill' : (defaultCat === 'Fuel' ? 'Daily Fuel' : ''),
      expense_name: '',
      amount: '',
      quantity: defaultCat === 'Cylinder' ? '1' : '1',
      billing_period: new Date().toISOString().slice(0, 7),
      expense_date: new Date().toISOString().slice(0, 10),
      notes: ''
    })
    setIsModalOpen(true)
  }

  const handleOpenEdit = (item) => {
    setIsEdit(true)
    setEditId(item.id)
    setForm({
      category: item.category,
      subcategory: item.subcategory || '',
      expense_name: item.expense_name,
      amount: item.amount,
      quantity: item.quantity || '1',
      billing_period: item.billing_period || new Date().toISOString().slice(0, 7),
      expense_date: new Date(item.expense_date).toISOString().slice(0, 10),
      notes: item.notes || ''
    })
    setIsModalOpen(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.amount || parseFloat(form.amount) <= 0) {
      return toast.error('Please enter a valid amount greater than 0.')
    }

    setSaving(true)
    try {
      if (isEdit) {
        await axios.put(`/api/expenses/${editId}`, form)
        toast.success('Expense record updated successfully!')
      } else {
        await axios.post('/api/expenses', form)
        toast.success('Expense recorded successfully!')
      }
      setIsModalOpen(false)
      await fetchExpenses()
    } catch (err) {
      console.error(err)
      toast.error(err?.response?.data?.error || 'Failed to save expense.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = (item) => {
    toast((t) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 220 }}>
        <span style={{ fontWeight: 600 }}>Delete this expense record?</span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.expense_name} - Rs {Number(item.amount).toLocaleString()}</span>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 5 }}>
          <button className="btn btn-sm btn-secondary" onClick={() => toast.dismiss(t.id)}>Cancel</button>
          <button className="btn btn-sm btn-danger" onClick={async () => {
            toast.dismiss(t.id)
            try {
              await axios.delete(`/api/expenses/${item.id}`)
              toast.success('Expense deleted')
              await fetchExpenses()
            } catch (err) {
              toast.error(err?.response?.data?.error || err.message)
            }
          }}>Confirm</button>
        </div>
      </div>
    ), { duration: Infinity, id: 'delete-expense-confirm' })
  }

  return (
    <div style={{ paddingBottom: 50 }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <DollarSign color="#10b981" size={24} /> Expenses Management & Financial Summary
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '4px 0 0 0' }}>
            Daily, recurring, operational expenses and unified production costing.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={fetchExpenses} disabled={loading}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button 
            className="btn btn-primary" 
            style={{ background: '#10b981', borderColor: '#10b981' }}
            onClick={() => handleOpenAdd('Fuel')}
          >
            <Plus size={16} /> Record Expense
          </button>
        </div>
      </div>

      {/* Date Filters Bar */}
      <div className="card" style={{ padding: '12px 18px', marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Filter size={15} /> Period:
          </span>
          {[
            { key: 'today', label: 'Today' },
            { key: 'yesterday', label: 'Yesterday' },
            { key: 'this_week', label: 'This Week' },
            { key: 'this_month', label: 'This Month' }
          ].map(p => (
            <button
              key={p.key}
              className={`btn btn-xs ${preset === p.key ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => { setPreset(p.key) }}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Custom Date Form */}
        <form onSubmit={handleApplyCustomDate} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Custom:</span>
          <input 
            type="date" 
            className="form-control" 
            style={{ padding: '4px 8px', fontSize: 12, width: 130 }}
            value={customFrom}
            onChange={e => setCustomFrom(e.target.value)}
          />
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>to</span>
          <input 
            type="date" 
            className="form-control" 
            style={{ padding: '4px 8px', fontSize: 12, width: 130 }}
            value={customTo}
            onChange={e => setCustomTo(e.target.value)}
          />
          <button type="submit" className={`btn btn-xs ${preset === 'custom' ? 'btn-primary' : 'btn-secondary'}`}>
            Apply
          </button>
        </form>
      </div>

      {/* Summary Cards Grid: Compact Single-Row Layout */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 20 }}>
        {/* Today Total */}
        <div className="expense-stat-card" style={{ cursor: 'default' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Total Today
            </span>
            <Calendar size={15} color="#0ea5e9" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#0ea5e9', lineHeight: 1.2 }}>
            {CURRENCY}{todayTotalExpenses.toLocaleString()}
          </div>
        </div>

        

        {/* Fuel Total */}
        <div className="expense-stat-card" onClick={() => setSelectedCategory('Fuel')} style={{ cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Fuel
            </span>
            <Flame size={15} color="#ef4444" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#ef4444', lineHeight: 1.2 }}>
            {CURRENCY}{(categoryTotals.Fuel || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
            Today: {CURRENCY}{fuelSummary.todayTotal.toLocaleString()}
          </div>
        </div>

        {/* Cylinder Total */}
        <div className="expense-stat-card" onClick={() => setSelectedCategory('Cylinder')} style={{ cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Cylinder
            </span>
            <Layers size={15} color="#ea580c" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#ea580c', lineHeight: 1.2 }}>
            {CURRENCY}{(categoryTotals.Cylinder || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
            Today: {CURRENCY}{cylinderSummary.todayTotal.toLocaleString()}
          </div>
        </div>

        {/* Utility Total */}
        <div className="expense-stat-card" onClick={() => setSelectedCategory('Utility')} style={{ cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Utility Bills
            </span>
            <Zap size={15} color="#ca8a04" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#ca8a04', lineHeight: 1.2 }}>
            {CURRENCY}{(categoryTotals.Utility || 0).toLocaleString()}
          </div>
        </div>

        {/* Salary Total (if enabled) */}
        {settings.enable_salary && (
          <div className="expense-stat-card" onClick={() => setSelectedCategory('Salary')} style={{ cursor: 'pointer' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Salary
              </span>
              <Users size={15} color="#6366f1" style={{ flexShrink: 0 }} />
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#6366f1', lineHeight: 1.2 }}>
              {CURRENCY}{(categoryTotals.Salary || 0).toLocaleString()}
            </div>
          </div>
        )}

        {/* Other Expenses */}
        <div className="expense-stat-card" onClick={() => setSelectedCategory('Other')} style={{ cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Other
            </span>
            <FileText size={15} color="#64748b" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#475569', lineHeight: 1.2 }}>
            {CURRENCY}{(categoryTotals.Other || 0).toLocaleString()}
          </div>
        </div>

        {/* Total Production Cost */}
        <div className="expense-stat-card" onClick={() => setSelectedCategory('Production Cost')} style={{ cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Production Cost
            </span>
            <TrendingUp size={15} color="#10b981" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#10b981', lineHeight: 1.2 }}>
            {CURRENCY}{((categoryTotals.ManualProductionCost || 0) + (categoryTotals.AutoProductionCost || 0)).toLocaleString()}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
            Manual: {CURRENCY}{(categoryTotals.ManualProductionCost || 0).toLocaleString()}
          </div>
        </div>

        {/* GRAND TOTAL: Clean white card, no colored background, financial Calculator icon at top right */}
        <div className="expense-stat-card" style={{ border: '1px solid #cbd5e1', borderLeft: '3px solid #0284c7' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: '#0f172a', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Grand Total
            </span>
            <Calculator size={15} color="#0284c7" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 17, fontWeight: 900, color: '#0f172a', lineHeight: 1.2 }}>
            {CURRENCY}{(categoryTotals.GrandTotal || 0).toLocaleString()}
          </div>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="card" style={{ padding: 0 }}>
        {/* Table Toolbar */}
        <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          {/* Category Filter Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {['all',  'Fuel', 'Cylinder','Utility', ...(settings.enable_salary ? ['Salary'] : []), 'Other', 'Production Cost'].map(cat => (
              <button
                key={cat}
                className={`btn btn-xs ${selectedCategory === cat ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat === 'all' ? 'All Categories' : cat}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={15} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)' }} />
            <input 
              type="text"
              placeholder="Search expenses..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="form-control"
              style={{ paddingLeft: 32, fontSize: 12, height: 32, width: 200 }}
            />
          </div>
        </div>

        {/* Transactions Table */}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Subcategory / Bill</th>
                <th>Expense Name</th>
                <th>Amount</th>
                <th>Recorded By</th>
                <th>Notes</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 30 }}>Loading expenses...</td></tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                    No expense records found for the selected period. Click "Record Expense" to add one.
                  </td>
                </tr>
              ) : (
                expenses.map(item => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>
                      {new Date(item.expense_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </td>
                    <td>
                      <span className={`badge ${
                        item.category === 'Utility' ? 'badge-warning' :
                        item.category === 'Fuel' ? 'badge-danger' :
                        item.category === 'Cylinder' ? 'badge-orange' :
                        item.category === 'Salary' ? 'badge-info' :
                        item.category === 'Production Cost' ? 'badge-success' : 'badge-secondary'
                      }`}>
                        {item.category}
                      </span>
                    </td>
                    <td style={{ fontWeight: 500 }}>
                      {item.subcategory || '-'}
                      {item.billing_period && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block' }}>
                          Period: {item.billing_period}
                        </span>
                      )}
                    </td>
                    <td style={{ fontWeight: 600 }}>
                      {item.expense_name}
                      {item.quantity && parseFloat(item.quantity) > 1 && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>
                          (Qty: {item.quantity})
                        </span>
                      )}
                    </td>
                    <td style={{ fontWeight: 800, color: 'var(--primary)', fontSize: 14 }}>
                      Rs {Number(item.amount).toLocaleString()}
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      {item.user_name || 'Staff'}
                    </td>
                    <td style={{ color: 'var(--text-secondary)', fontSize: 12, maxWidth: 220 }}>
                      {item.notes || '-'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        {item.edit_history && item.edit_history.length > 0 && (
                          <button 
                            className="btn btn-xs btn-secondary" 
                            title="View Edit Audit Trail"
                            onClick={() => setAuditModalItem(item)}
                          >
                            <History size={13} />
                          </button>
                        )}
                        {isAdminOrDev && (
                          <>
                            <button 
                              className="btn btn-xs btn-secondary" 
                              title="Edit Expense"
                              onClick={() => handleOpenEdit(item)}
                            >
                              <Edit2 size={13} />
                            </button>
                            <button 
                              className="btn btn-xs btn-danger" 
                              title="Delete Expense"
                              onClick={() => handleDelete(item)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record / Edit Expense Modal */}
      {isModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 880, width: '95%', maxHeight: '90vh', padding: '24px 28px' }}>
            <div className="modal-header" style={{ marginBottom: 18, borderBottom: '1px solid var(--border-color, #e5e7eb)', paddingBottom: 12 }}>
              <div>
                <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: 18 }}>
                  <DollarSign size={22} color="#10b981" /> {isEdit ? 'Edit Expense Record' : 'Record New Expense'}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                  Add or modify operational, utility, fuel, or cylinder expenses.
                </p>
              </div>
              <button className="modal-close" onClick={() => setIsModalOpen(false)}>✕</button>
            </div>

            <form onSubmit={handleSubmit} style={{ padding: 0 }}>
              {/* Category Selection: Full Width Grid */}
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, display: 'block', color: 'var(--text-primary)' }}>
                  Select Category *
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                  {['Fuel', 'Cylinder','Utility',  ...(settings.enable_salary ? ['Salary'] : []), 'Other'].map(cat => (
                    <button
                      key={cat}
                      type="button"
                      className={`btn ${form.category === cat ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ 
                        justifyContent: 'center', 
                        fontSize: 13, 
                        fontWeight: form.category === cat ? 700 : 500,
                        padding: '9px 12px',
                        borderWidth: form.category === cat ? 2 : 1
                      }}
                      onClick={() => {
                        setForm({
                          ...form,
                          category: cat,
                          subcategory: cat === 'Utility' ? 'Electricity Bill' : (cat === 'Fuel' ? 'Daily Fuel' : ''),
                          quantity: cat === 'Cylinder' ? '1' : '1'
                        })
                      }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Category-Specific Configuration Boxes */}
              {/* Utility Subcategories: 2 Columns */}
              {form.category === 'Utility' && (
                <div style={{ marginBottom: 16, background: '#f8fafc', padding: '14px 18px', borderRadius: 10, border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
                    <div>
                      <label style={{ fontWeight: 600, fontSize: 12, marginBottom: 5, display: 'block', color: 'var(--text-primary)' }}>
                        Utility Type *
                      </label>
                      <select 
                        className="form-control"
                        value={form.subcategory}
                        onChange={e => setForm({ ...form, subcategory: e.target.value })}
                        style={{ height: 38, fontSize: 13 }}
                      >
                        <option value="Electricity Bill">Electricity Bill</option>
                        <option value="Gas Bill">Gas Bill</option>
                        <option value="Internet Bill">Internet Bill</option>
                        <option value="Other Utility">Other Utility (Custom)</option>
                      </select>
                    </div>

                    <div>
                      {['Electricity Bill', 'Gas Bill', 'Internet Bill'].includes(form.subcategory) ? (
                        <div>
                          <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: 'var(--text-primary)' }}>
                            Billing Period (Month/Year) *
                          </label>
                          <input 
                            type="month"
                            className="form-control"
                            value={form.billing_period}
                            onChange={e => setForm({ ...form, billing_period: e.target.value })}
                            style={{ height: 38, fontSize: 13 }}
                            required
                          />
                          <small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 4, fontSize: 11 }}>
                            The system automatically prevents duplicate bill entries for this month.
                          </small>
                        </div>
                      ) : (
                        <div>
                          <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: 'var(--text-primary)' }}>
                            Custom Utility Description *
                          </label>
                          <input 
                            type="text"
                            className="form-control"
                            placeholder="e.g. Water Supply, Generator Service"
                            value={form.expense_name}
                            onChange={e => setForm({ ...form, expense_name: e.target.value })}
                            style={{ height: 38, fontSize: 13 }}
                            required
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Fuel Specific Helper: 4 Columns Shift Buttons */}
              {form.category === 'Fuel' && (
                <div style={{ marginBottom: 16, background: '#fef2f2', padding: '14px 18px', borderRadius: 10, border: '1px solid #fee2e2' }}>
                  <label style={{ fontWeight: 600, fontSize: 12, marginBottom: 8, display: 'block', color: '#991b1b' }}>
                    Shift / Time of Day (Supports Multiple Entries Daily) *
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {['Morning', 'Afternoon', 'Evening', 'Night'].map(t => (
                      <button
                        key={t}
                        type="button"
                        className={`btn btn-sm ${form.subcategory === t ? 'btn-danger' : 'btn-secondary'}`}
                        style={{ justifyContent: 'center', height: 36, fontSize: 12 }}
                        onClick={() => setForm({ ...form, subcategory: t, expense_name: `Fuel (${t})` })}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Cylinder Specific Fields: 2 Columns */}
              {form.category === 'Cylinder' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 16, marginBottom: 16, background: '#fff7ed', padding: '14px 18px', borderRadius: 10, border: '1px solid #fed7aa' }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: '#9a3412' }}>
                      Number of Cylinders *
                    </label>
                    <input 
                      type="number" 
                      min="1" 
                      step="1"
                      className="form-control"
                      value={form.quantity}
                      onChange={e => setForm({ ...form, quantity: e.target.value })}
                      style={{ height: 38, fontSize: 13 }}
                      required
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: '#9a3412' }}>
                      Cylinder Type / Size
                    </label>
                    <input 
                      type="text" 
                      className="form-control"
                      placeholder="e.g. Commercial 45kg / Domestic 11.8kg"
                      value={form.subcategory}
                      onChange={e => setForm({ ...form, subcategory: e.target.value })}
                      style={{ height: 38, fontSize: 13 }}
                    />
                  </div>
                </div>
              )}

              {/* Salary Specific Fields: 2 Columns */}
              {form.category === 'Salary' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 16, marginBottom: 16, background: '#f0f9ff', padding: '14px 18px', borderRadius: 10, border: '1px solid #bae6fd' }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: '#0369a1' }}>
                      Employee Name / Designation *
                    </label>
                    <input 
                      type="text" 
                      className="form-control"
                      placeholder="e.g. Head Chef, Cashier, Kitchen Staff"
                      value={form.subcategory}
                      onChange={e => setForm({ ...form, subcategory: e.target.value })}
                      style={{ height: 38, fontSize: 13 }}
                      required
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: '#0369a1' }}>
                      Salary Month / Period *
                    </label>
                    <input 
                      type="month" 
                      className="form-control"
                      value={form.billing_period}
                      onChange={e => setForm({ ...form, billing_period: e.target.value })}
                      style={{ height: 38, fontSize: 13 }}
                      required
                    />
                  </div>
                </div>
              )}

              {/* Core Expense Details in 3 Columns */}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 1.2fr', gap: 16, marginBottom: 16 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: 'var(--text-primary)' }}>
                    Expense Name / Title *
                  </label>
                  <input 
                    type="text"
                    className="form-control"
                    placeholder="e.g. November Electricity Bill"
                    value={form.expense_name}
                    onChange={e => setForm({ ...form, expense_name: e.target.value })}
                    style={{ height: 38, fontSize: 13 }}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: 'var(--text-primary)' }}>
                    Amount (Rs) *
                  </label>
                  <input 
                    type="number"
                    step="any"
                    min="0"
                    className="form-control"
                    placeholder="0.00"
                    value={form.amount}
                    onChange={e => setForm({ ...form, amount: e.target.value })}
                    style={{ height: 38, fontSize: 14, fontWeight: 700 }}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: 'var(--text-primary)' }}>
                    Expense Date *
                  </label>
                  <input 
                    type="date"
                    className="form-control"
                    value={form.expense_date}
                    onChange={e => setForm({ ...form, expense_date: e.target.value })}
                    style={{ height: 38, fontSize: 13 }}
                    required
                  />
                </div>
              </div>

              {/* Notes & Description */}
              <div className="form-group" style={{ marginBottom: 20 }}>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 5, color: 'var(--text-primary)' }}>
                  Description / Notes (Optional)
                </label>
                <textarea 
                  className="form-control"
                  rows={2}
                  placeholder="Additional memo, bill or invoice numbers, vendor notes..."
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  style={{ fontSize: 13 }}
                />
              </div>

              <div className="modal-footer" style={{ borderTop: '1px solid var(--border-color, #e5e7eb)', paddingTop: 14, paddingBottom: 0, marginTop: 10, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn btn-secondary" style={{ padding: '8px 16px', fontSize: 13 }} onClick={() => setIsModalOpen(false)}>
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  style={{ background: '#10b981', borderColor: '#10b981', minWidth: 150, padding: '8px 18px', fontSize: 13, fontWeight: 600 }}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Record Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit Trail Modal */}
      {auditModalItem && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setAuditModalItem(null) }}>
          <div className="modal" style={{ maxWidth: 500 }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><History size={18} /> Edit History & Audit Trail</h3>
              <button className="modal-close" onClick={() => setAuditModalItem(null)}>✕</button>
            </div>
            <div style={{ padding: 20, maxHeight: 400, overflowY: 'auto' }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
                Audit history for: {auditModalItem.expense_name}
              </div>
              {auditModalItem.edit_history && auditModalItem.edit_history.map((h, i) => (
                <div key={i} style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: 8, marginBottom: 8, border: '1px solid #e2e8f0', fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--primary)' }}>
                    <span>Edited by: {h.edited_by}</span>
                    <span>{new Date(h.edited_at).toLocaleString()}</span>
                  </div>
                  <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                    Previous Amount: Rs {h.previous_data?.amount} | Date: {h.previous_data?.expense_date}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
