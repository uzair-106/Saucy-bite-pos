import { useState, useEffect } from 'react'
import { 
  Calculator, Calendar, CheckCircle2, AlertTriangle, Save, 
  RefreshCw, History, ArrowRight, ShieldAlert, Check, TrendingDown,
  Package, Info, DollarSign
} from 'lucide-react'
import toast from 'react-hot-toast'
import axios from '../api'
import { CURRENCY } from '../config'

export default function ManualProductionCost() {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [activeTab, setActiveTab] = useState('sheet') // 'sheet', 'history', 'auto_costs'
  const [filterType, setFilterType] = useState('manual') // 'manual' or 'all'
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [items, setItems] = useState([])
  const [summary, setSummary] = useState({ totalProductionCost: 0, totalWastageCost: 0, combinedCost: 0, isFinalized: false })
  const [historyList, setHistoryList] = useState([])
  const [autoUsageList, setAutoUsageList] = useState([])

  const fetchDailySheet = async (date = selectedDate, filter = filterType) => {
    setLoading(true)
    try {
      const res = await axios.get(`/api/production-cost/daily?date=${date}&filter=${filter}`)
      setItems(res.data.items || [])
      setSummary(res.data.summary || { totalProductionCost: 0, totalWastageCost: 0, combinedCost: 0, isFinalized: false })
    } catch (err) {
      console.error(err)
      toast.error('Failed to load production cost sheet: ' + (err?.response?.data?.error || err.message))
    } finally {
      setLoading(false)
    }
  }

  const fetchHistory = async () => {
    try {
      const res = await axios.get('/api/production-cost/history')
      setHistoryList(res.data.history || [])
    } catch (err) {
      console.error(err)
    }
  }

  const fetchAutoCosts = async () => {
    try {
      const res = await axios.get('/api/production-cost/auto-deduction-cost')
      setAutoUsageList(res.data.usageHistory || [])
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => {
    if (activeTab === 'sheet') {
      fetchDailySheet(selectedDate, filterType)
    } else if (activeTab === 'history') {
      fetchHistory()
    } else if (activeTab === 'auto_costs') {
      fetchAutoCosts()
    }
  }, [selectedDate, filterType, activeTab])

  // ==========================================
  // BIDIRECTIONAL INSTANT CALCULATIONS WITH VALIDATION
  // Consumed = Opening + Added - Remaining - Wastage
  // Remaining = Opening + Added - Consumed - Wastage
  // Formula: Consumed + Wastage + Remaining == Available Stock
  // ==========================================
  const handleItemFieldChange = (stock_id, field, value) => {
    const rawVal = value === '' ? '' : Math.max(0, parseFloat(value) || 0)

    setItems(prev => {
      const nextItems = prev.map(item => {
        if (item.stock_id !== stock_id) return item

        const available = parseFloat(((parseFloat(item.opening_stock) || 0) + (parseFloat(item.added_stock) || 0)).toFixed(3))
        let updated = { ...item, error: null }

        if (field === 'remaining_stock') {
          updated.remaining_stock = value === '' ? '' : rawVal
          const remaining = parseFloat(rawVal) || 0
          const wastage = parseFloat(item.wastage_quantity) || 0

          if (remaining > available) {
            updated.error = `Remaining (${remaining}) cannot exceed available stock (${available} ${item.unit})`
          } else if (parseFloat((remaining + wastage).toFixed(3)) > available) {
            updated.error = `Remaining (${remaining}) + Wastage (${wastage}) exceeds available stock (${available} ${item.unit})`
          } else {
            const computedConsumed = Math.max(0, available - remaining - wastage)
            updated.consumed_quantity = parseFloat(computedConsumed.toFixed(3))
          }
        } else if (field === 'consumed_quantity') {
          updated.consumed_quantity = value === '' ? '' : rawVal
          const consumed = parseFloat(rawVal) || 0
          const wastage = parseFloat(item.wastage_quantity) || 0

          if (consumed > available) {
            updated.error = `Used/Consumed (${consumed}) cannot exceed available stock (${available} ${item.unit})`
          } else if (parseFloat((consumed + wastage).toFixed(3)) > available) {
            updated.error = `Used (${consumed}) + Wastage (${wastage}) exceeds available stock (${available} ${item.unit})`
          } else {
            const computedRemaining = Math.max(0, available - consumed - wastage)
            updated.remaining_stock = parseFloat(computedRemaining.toFixed(3))
          }
        } else if (field === 'wastage_quantity') {
          updated.wastage_quantity = value === '' ? '' : rawVal
          const wastage = parseFloat(rawVal) || 0
          const consumed = parseFloat(item.consumed_quantity) || 0

          if (wastage > available) {
            updated.error = `Wastage (${wastage}) cannot exceed available stock (${available} ${item.unit})`
          } else if (parseFloat((consumed + wastage).toFixed(3)) > available) {
            updated.error = `Used (${consumed}) + Wastage (${wastage}) exceeds available stock (${available} ${item.unit})`
          } else {
            const computedRemaining = Math.max(0, available - consumed - wastage)
            updated.remaining_stock = parseFloat(computedRemaining.toFixed(3))
          }
        } else if (field === 'price_per_unit') {
          updated.price_per_unit = rawVal
        }

        // Recompute item costs
        const price = parseFloat(updated.price_per_unit) || 0
        const consumed = parseFloat(updated.consumed_quantity) || 0
        const wastage = parseFloat(updated.wastage_quantity) || 0
        updated.production_cost = parseFloat((consumed * price).toFixed(2))
        updated.wastage_cost = parseFloat((wastage * price).toFixed(2))
        updated.total_cost = parseFloat(((consumed + wastage) * price).toFixed(2))

        return updated
      })

      // Update summary
      const totalProd = nextItems.reduce((s, i) => s + (parseFloat(i.production_cost) || 0), 0)
      const totalWaste = nextItems.reduce((s, i) => s + (parseFloat(i.wastage_cost) || 0), 0)
      setSummary(prevSummary => ({
        ...prevSummary,
        totalProductionCost: parseFloat(totalProd.toFixed(2)),
        totalWastageCost: parseFloat(totalWaste.toFixed(2)),
        combinedCost: parseFloat((totalProd + totalWaste).toFixed(2))
      }))

      return nextItems
    })
  }

  const handleSaveSheet = async (finalize = false) => {
    if (items.length === 0) {
      return toast.error('No stock items to save.')
    }

    // Strict validation: Consumed <= Available, Wastage <= Available, Consumed + Wastage <= Available, Consumed + Wastage + Remaining == Available
    for (const item of items) {
      const opening = parseFloat(item.opening_stock) || 0
      const added = parseFloat(item.added_stock) || 0
      const available = parseFloat((opening + added).toFixed(3))
      const consumed = parseFloat(item.consumed_quantity) || 0
      const wastage = parseFloat(item.wastage_quantity) || 0
      const remaining = parseFloat(item.remaining_stock) || 0

      if (consumed < 0 || wastage < 0 || remaining < 0) {
        return toast.error(`Negative quantities are not allowed for ${item.name}.`)
      }
      if (consumed > available) {
        return toast.error(`Used/Consumed quantity (${consumed}) for ${item.name} cannot exceed available stock (${available} ${item.unit}).`)
      }
      if (wastage > available) {
        return toast.error(`Wastage quantity (${wastage}) for ${item.name} cannot exceed available stock (${available} ${item.unit}).`)
      }
      if (parseFloat((consumed + wastage).toFixed(3)) > available) {
        return toast.error(`Combined Used (${consumed}) and Wastage (${wastage}) for ${item.name} exceeds available stock (${available} ${item.unit}).`)
      }
      const totalSum = parseFloat((consumed + wastage + remaining).toFixed(3))
      if (Math.abs(totalSum - available) > 0.01) {
        return toast.error(`Formula mismatch for ${item.name}: Used (${consumed}) + Wastage (${wastage}) + Remaining (${remaining}) must equal Available (${available} ${item.unit}).`)
      }
    }

    if (finalize) {
      const confirmFinalize = window.confirm(
        `Finalize daily production cost for ${selectedDate}?\n\nThis will update remaining stock quantities in inventory and sync the production cost to Expenses (if enabled in Settings).`
      )
      if (!confirmFinalize) return
    }

    setSaving(true)
    try {
      const payload = {
        date: selectedDate,
        finalize,
        items: items.map(i => ({
          stock_id: i.stock_id,
          opening_stock: parseFloat(i.opening_stock) || 0,
          added_stock: parseFloat(i.added_stock) || 0,
          remaining_stock: parseFloat(i.remaining_stock) || 0,
          consumed_quantity: parseFloat(i.consumed_quantity) || 0,
          wastage_quantity: parseFloat(i.wastage_quantity) || 0,
          price_per_unit: parseFloat(i.price_per_unit) || 0
        }))
      }

      const res = await axios.post('/api/production-cost/save-daily', payload)
      toast.success(res.data.message || (finalize ? 'Finalized successfully!' : 'Draft saved!'))
      await fetchDailySheet(selectedDate, filterType)
    } catch (err) {
      console.error(err)
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ paddingBottom: 40 }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calculator color="var(--primary)" size={24} /> Production Cost & Manual Consumption
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '4px 0 0 0' }}>
            Daily manual stock consumption tracking and production costing for ingredients excluded from automatic POS deduction.
          </p>
        </div>

        {/* Date Selector & Action buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'white', padding: '6px 12px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <Calendar size={16} color="var(--primary)" />
            <input 
              type="date"
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              style={{ border: 'none', outline: 'none', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}
            />
          </div>

          <button className="btn btn-secondary" onClick={() => fetchDailySheet(selectedDate, filterType)} disabled={loading}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {/* Main Tabs Navigation */}
      <div className="stock-nav-bar" style={{ marginBottom: 22 }}>
        <button 
          className={`stock-nav-btn ${activeTab === 'sheet' ? 'active' : ''}`}
          onClick={() => setActiveTab('sheet')}
        >
          <Calculator size={15} /> Daily Consumption Sheet
        </button>
        <button 
          className={`stock-nav-btn ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          <History size={15} /> Historical Records
        </button>
        <button 
          className={`stock-nav-btn ${activeTab === 'auto_costs' ? 'active' : ''}`}
          onClick={() => setActiveTab('auto_costs')}
        >
          <DollarSign size={15} /> Automatic Deduction Costs
        </button>
      </div>

      {activeTab === 'sheet' && (
        <>
          {/* Summary Stat Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 20 }}>
            <div className="expense-stat-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Total Used Stock Cost
                </span>
                <Calculator size={16} color="#0ea5e9" style={{ flexShrink: 0 }} />
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#0ea5e9', lineHeight: 1.2 }}>
                {CURRENCY}{summary.totalProductionCost.toLocaleString()}
              </div>
            </div>

            <div className="expense-stat-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Total Wastage Cost
                </span>
                <TrendingDown size={16} color="#ef4444" style={{ flexShrink: 0 }} />
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#ef4444', lineHeight: 1.2 }}>
                {CURRENCY}{summary.totalWastageCost.toLocaleString()}
              </div>
            </div>

            <div className="expense-stat-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Combined Stock Cost
                </span>
                <DollarSign size={16} color="#10b981" style={{ flexShrink: 0 }} />
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#10b981', lineHeight: 1.2 }}>
                {CURRENCY}{summary.combinedCost.toLocaleString()}
              </div>
            </div>

            <div className="expense-stat-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Daily Status ({selectedDate})
                </span>
                {summary.isFinalized ? (
                  <CheckCircle2 size={16} color="#10b981" style={{ flexShrink: 0 }} />
                ) : (
                  <AlertTriangle size={16} color="#f59e0b" style={{ flexShrink: 0 }} />
                )}
              </div>
              <div style={{ fontSize: 15, fontWeight: 700, color: summary.isFinalized ? '#10b981' : '#f59e0b', lineHeight: 1.2 }}>
                {summary.isFinalized ? 'Finalized' : 'Draft / Unfinalized'}
              </div>
            </div>
          </div>

          {/* Table Card */}
          <div className="card" style={{ padding: 0 }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Package size={18} color="var(--primary)" />
                <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Daily Ingredient Consumption ({items.length} items)</h3>
              </div>

              {/* Filter: Manual vs All */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Show:</span>
                <button 
                  className={`btn btn-xs ${filterType === 'manual' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setFilterType('manual')}
                  title="Show only items with automatic POS deduction disabled"
                >
                  Manual Deduction Only ({items.filter(i => i.enable_auto_deduct === false).length})
                </button>
                <button 
                  className={`btn btn-xs ${filterType === 'all' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setFilterType('all')}
                  title="Show all inventory items"
                >
                  All Ingredients
                </button>
              </div>
            </div>

            {/* Hint bar with calculation formula & validation rule */}
            <div style={{ padding: '8px 20px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Info size={14} color="#0ea5e9" style={{ flexShrink: 0 }} />
              <span>
                <strong>Formula:</strong> Available Stock = Opening + Added | <strong>Used Stock + Wastage + Remaining Stock must equal Available Stock</strong>.
              </span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ingredient</th>
                    <th>Unit</th>
                    <th>Unit Cost</th>
                    <th>Opening</th>
                    <th>Added Today</th>
                    <th style={{ color: 'var(--primary)' }}>Available</th>
                    <th style={{ minWidth: 120, background: 'rgba(14, 165, 233, 0.05)' }}>Used Stock (Consumed) *</th>
                    <th style={{ minWidth: 100, background: 'rgba(239, 68, 68, 0.05)' }}>Wastage Qty</th>
                    <th style={{ minWidth: 110, background: 'rgba(16, 185, 129, 0.05)' }}>Remaining Stock *</th>
                    <th style={{ textAlign: 'right' }}>Used Stock Cost</th>
                    <th style={{ textAlign: 'right' }}>Wastage Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={11} style={{ textAlign: 'center', padding: 30 }}>Loading consumption sheet...</td></tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={11} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                        No ingredients found under Manual Deduction Only. To add ingredients here, edit an item in Stock Management and uncheck "Automatic Stock Deduction".
                      </td>
                    </tr>
                  ) : (
                    items.map(item => {
                      const available = (parseFloat(item.opening_stock) || 0) + (parseFloat(item.added_stock) || 0)
                      const hasError = Boolean(item.error)
                      return (
                        <tr key={item.stock_id} style={hasError ? { background: '#fef2f2' } : {}}>
                          <td style={{ fontWeight: 600 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {item.name}
                              {item.enable_auto_deduct === false ? (
                                <span className="badge badge-warning" style={{ fontSize: 10, padding: '1px 5px' }}>
                                  Manual
                                </span>
                              ) : (
                                <span className="badge badge-secondary" style={{ fontSize: 10, padding: '1px 5px' }}>
                                  Auto
                                </span>
                              )}
                            </div>
                            {item.error && (
                              <div style={{ color: '#dc2626', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                                <AlertTriangle size={12} color="#dc2626" /> {item.error}
                              </div>
                            )}
                          </td>
                          <td><span className="badge badge-info">{item.unit}</span></td>
                          <td style={{ fontWeight: 600 }}>
                            Rs {Number(item.price_per_unit).toFixed(2)}
                          </td>
                          <td style={{ color: 'var(--text-muted)' }}>
                            {Number(item.opening_stock).toFixed(3)}
                          </td>
                          <td style={{ color: '#16a34a', fontWeight: 600 }}>
                            +{Number(item.added_stock).toFixed(3)}
                          </td>
                          <td style={{ fontWeight: 700, color: 'var(--primary)' }}>
                            {available.toFixed(3)} {item.unit}
                          </td>
                          
                          {/* Editable Used Stock (Consumed) */}
                          <td style={{ background: 'rgba(14, 165, 233, 0.03)' }}>
                            <input 
                              type="number"
                              step="any"
                              min="0"
                              max={available}
                              className="form-control"
                              style={{ 
                                width: 100, 
                                padding: '4px 8px', 
                                fontSize: 13, 
                                fontWeight: 700,
                                borderColor: (parseFloat(item.consumed_quantity) || 0) > available ? '#ef4444' : undefined,
                                background: (parseFloat(item.consumed_quantity) || 0) > available ? '#fef2f2' : undefined
                              }}
                              value={item.consumed_quantity === 0 && item.remaining_stock === available ? '' : item.consumed_quantity}
                              placeholder="0.00"
                              onChange={e => handleItemFieldChange(item.stock_id, 'consumed_quantity', e.target.value)}
                            />
                          </td>

                          {/* Editable Wastage Quantity */}
                          <td style={{ background: 'rgba(239, 68, 68, 0.03)' }}>
                            <input 
                              type="number"
                              step="any"
                              min="0"
                              max={available}
                              className="form-control"
                              style={{ 
                                width: 90, 
                                padding: '4px 8px', 
                                fontSize: 13,
                                borderColor: (parseFloat(item.wastage_quantity) || 0) > available ? '#ef4444' : undefined,
                                background: (parseFloat(item.wastage_quantity) || 0) > available ? '#fef2f2' : undefined
                              }}
                              value={item.wastage_quantity === 0 ? '' : item.wastage_quantity}
                              placeholder="0.00"
                              onChange={e => handleItemFieldChange(item.stock_id, 'wastage_quantity', e.target.value)}
                            />
                          </td>

                          {/* Editable Remaining Stock */}
                          <td style={{ background: 'rgba(16, 185, 129, 0.03)' }}>
                            <input 
                              type="number"
                              step="any"
                              min="0"
                              max={available}
                              className="form-control"
                              style={{ 
                                width: 100, 
                                padding: '4px 8px', 
                                fontSize: 13, 
                                fontWeight: 700, 
                                color: '#16a34a',
                                borderColor: (parseFloat(item.remaining_stock) || 0) > available ? '#ef4444' : undefined,
                                background: (parseFloat(item.remaining_stock) || 0) > available ? '#fef2f2' : undefined
                              }}
                              value={item.remaining_stock}
                              placeholder="0.00"
                              onChange={e => handleItemFieldChange(item.stock_id, 'remaining_stock', e.target.value)}
                            />
                          </td>

                          {/* Calculated Costs */}
                          <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--primary)' }}>
                            Rs {Number(item.production_cost).toFixed(2)}
                          </td>
                          <td style={{ textAlign: 'right', color: '#ef4444', fontWeight: 600 }}>
                            Rs {Number(item.wastage_cost).toFixed(2)}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Bottom Actions Bar */}
            <div style={{ padding: '16px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Combined Daily Stock Cost: <strong style={{ color: 'var(--text-primary)', fontSize: 16 }}>{CURRENCY}{summary.combinedCost.toLocaleString()}</strong>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button 
                  className="btn btn-secondary" 
                  onClick={() => handleSaveSheet(false)}
                  disabled={saving || items.length === 0}
                >
                  <Save size={16} /> Save as Draft
                </button>
                <button 
                  className="btn btn-primary" 
                  style={{ background: '#10b981', borderColor: '#10b981' }}
                  onClick={() => handleSaveSheet(true)}
                  disabled={saving || items.length === 0}
                >
                  <CheckCircle2 size={16} /> Finalize Daily Consumption & Update Stock
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Historical Records Tab */}
      {activeTab === 'history' && (
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--border)' }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Daily Consumption Records History</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Items Count</th>
                  <th>Total Consumed Qty</th>
                  <th>Total Wastage Qty</th>
                  <th>Production Cost</th>
                  <th>Wastage Cost</th>
                  <th>Combined Cost</th>
                  <th>Status</th>
                  <th>Finalized By</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {historyList.length === 0 ? (
                  <tr><td colSpan={10} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No historical consumption records found.</td></tr>
                ) : (
                  historyList.map(h => (
                    <tr key={h.consumption_date}>
                      <td style={{ fontWeight: 700 }}>
                        {new Date(h.consumption_date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                      </td>
                      <td>{h.items_count} ingredients</td>
                      <td style={{ fontWeight: 600 }}>{Number(h.total_consumed_qty).toFixed(3)}</td>
                      <td style={{ color: '#ef4444' }}>{Number(h.total_wastage_qty).toFixed(3)}</td>
                      <td style={{ fontWeight: 700, color: 'var(--primary)' }}>Rs {Number(h.total_prod_cost).toFixed(2)}</td>
                      <td style={{ color: '#ef4444' }}>Rs {Number(h.total_wastage_cost).toFixed(2)}</td>
                      <td style={{ fontWeight: 800, color: '#10b981' }}>Rs {Number(h.total_combined_cost).toFixed(2)}</td>
                      <td>
                        {h.is_all_finalized ? (
                          <span className="badge badge-success">Finalized</span>
                        ) : (
                          <span className="badge badge-warning">Draft</span>
                        )}
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{h.finalized_by || '-'}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button 
                          className="btn btn-sm btn-secondary"
                          onClick={() => {
                            setSelectedDate(new Date(h.consumption_date).toISOString().slice(0, 10))
                            setActiveTab('sheet')
                          }}
                        >
                          View / Edit
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Automatic Deduction Costs Tab */}
      {activeTab === 'auto_costs' && (
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--border)' }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Automatic Stock Deduction Cost from Orders</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '4px 0 0 0' }}>
              Costs calculated from completed orders where ingredients have automatic stock deduction enabled.
            </p>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Order Items Processed</th>
                  <th>Total Ingredient Qty Used</th>
                  <th>Total Automatic Production Cost</th>
                </tr>
              </thead>
              <tbody>
                {autoUsageList.length === 0 ? (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No automatic deduction records found.</td></tr>
                ) : (
                  autoUsageList.map(u => (
                    <tr key={u.usage_date}>
                      <td style={{ fontWeight: 700 }}>
                        {new Date(u.usage_date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                      </td>
                      <td>{u.total_order_items}</td>
                      <td style={{ fontWeight: 600 }}>{Number(u.total_qty_used).toFixed(3)}</td>
                      <td style={{ fontWeight: 800, color: 'var(--primary)' }}>Rs {Number(u.total_auto_cost).toFixed(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
