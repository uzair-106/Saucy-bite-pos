import { useEffect, useState, useRef } from 'react'
import axios from '../api'
import { 
  Clock, 
  RefreshCw, 
  Banknote, 
  CreditCard, 
  Sparkles, 
  MoreVertical, 
  Pencil, 
  Trash2, 
  Ban,
  Truck,
  Utensils,
  ShoppingBag,
  User,
  Phone,
  MapPin,
  CheckCircle2,
  Eye,
  Receipt
} from 'lucide-react'
import { CURRENCY } from '../config'
import OrderDetailModal from '../components/OrderDetailModal'
import { useAuth } from '../contexts/AuthContext'
import toast from 'react-hot-toast'
import { useNavigate, useLocation } from 'react-router-dom'

export default function HoldPayments() {
  const [orders, setOrders] = useState([])
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState('All') // 'All', 'Dine-in', 'Takeaway', 'Delivery'
  const [loading, setLoading] = useState(true)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [showOrderDetails, setShowOrderDetails] = useState(false)
  const [activeMenu, setActiveMenu] = useState(null)
  const [showCancelModal, setShowCancelModal] = useState(false)
  const [cancelOrderTarget, setCancelOrderTarget] = useState(null)
  const [cancelReason, setCancelReason] = useState('')
  const [processingCancel, setProcessingCancel] = useState(false)
  const menuRef = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const role = user?.role?.toLowerCase()
  const isAdmin = role === 'admin' || role === 'developer'

  useEffect(() => {
    if (location.state?.orderId) {
      const targetId = location.state.orderId
      axios.get(`/api/orders/${targetId}`)
        .then(res => {
          if (res.data) {
            setSelectedOrder(res.data)
            setShowOrderDetails(true)
            if (res.data.order_type) {
              const ot = res.data.order_type.toLowerCase()
              if (ot === 'takeaway') setActiveFilter('Takeaway')
              else if (ot === 'delivery') setActiveFilter('Delivery')
            }
          }
        })
        .catch(err => console.error('Error fetching target order:', err))
    }
  }, [location.state])

  const loadHeldOrders = () => {
    setLoading(true)
    axios.get('/api/orders', { params: { status: 'Hold', limit: 500 } })
      .then(res => {
        const list = Array.isArray(res.data) ? res.data : (Array.isArray(res.data?.orders) ? res.data.orders : [])
        setOrders(list)
        window.dispatchEvent(new Event('order_placed'))
      })
      .catch(err => console.error(err))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadHeldOrders()
    const interval = setInterval(loadHeldOrders, 20000) // Auto-refresh every 20s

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

    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setActiveMenu(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      clearInterval(interval)
      if (es) es.close()
    }
  }, [])

  const handlePay = (orderId, method) => {
    toast((t) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ margin: 0, fontWeight: 500 }}>Settle Order #{orderId} via <b>{method}</b>?</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => toast.dismiss(t.id)}>Cancel</button>
          <button 
            className="btn btn-success" 
            style={{ padding: '6px 12px', fontSize: 13, color: 'white' }} 
            onClick={async () => {
              toast.dismiss(t.id)
              try {
                await axios.patch(`/api/orders/${orderId}/pay`, { payment_method: method })
                toast.success('Order settled & paid successfully!')
                loadHeldOrders()
              } catch (err) {
                console.error(err)
                toast.error('Error settling payment: ' + (err?.response?.data?.error || err.message))
              }
            }}
          >
            Yes, Pay & Settle
          </button>
        </div>
      </div>
    ), { duration: Infinity, id: `confirm-pay-${orderId}`, position: 'top-center', style: { minWidth: 320 } })
  }

  const handleCancel = (orderId) => {
    toast((t) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ margin: 0, fontWeight: 500 }}>Cancel Order #{orderId}?</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => toast.dismiss(t.id)}>No</button>
          <button 
            className="btn btn-primary" 
            style={{ padding: '6px 12px', fontSize: 13, background: 'var(--red)', color: 'white' }} 
            onClick={async () => {
              toast.dismiss(t.id)
              try {
                await axios.patch(`/api/orders/${orderId}/void`, { type: 'Cancelled' })
                toast.success('Order cancelled successfully')
                loadHeldOrders()
              } catch (err) {
                console.error(err)
                toast.error('Error cancelling order: ' + (err?.response?.data?.error || err.message))
              }
            }}
          >
            Yes, Cancel
          </button>
        </div>
      </div>
    ), { duration: Infinity, id: 'confirm-cancel', position: 'top-center', style: { minWidth: 320 } })
  }

  const handleRequestCancel = async () => {
    if (!cancelReason.trim()) return toast.error('Please provide a reason')
    setProcessingCancel(true)
    try {
      await axios.patch(`/api/orders/${cancelOrderTarget}/request-cancel`, { reason: cancelReason })
      toast.success('Cancellation request sent to Admin')
      setShowCancelModal(false)
      setCancelReason('')
      setCancelOrderTarget(null)
      loadHeldOrders()
    } catch (err) {
      toast.error('Failed to send request: ' + (err?.response?.data?.error || err.message))
    } finally {
      setProcessingCancel(false)
    }
  }

  const handleEdit = (orderId) => {
    navigate(`/pos?edit=${orderId}`)
  }

  const viewOrderDetail = async (orderId) => {
    try {
      const res = await axios.get(`/api/orders/${orderId}`)
      setSelectedOrder(res.data)
      setShowOrderDetails(true)
    } catch (err) {
      toast.error('Error fetching order details')
      console.error(err)
    }
  }

  const formatElapsed = (createdDate) => {
    if (!createdDate) return ''
    const diffMs = Date.now() - new Date(createdDate).getTime()
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 1) return 'Just now'
    if (diffMins < 60) return `${diffMins}m ago`
    const hours = Math.floor(diffMins / 60)
    const mins = diffMins % 60
    return `${hours}h ${mins}m ago`
  }

  // Counts
  const safeOrders = Array.isArray(orders) ? orders : []
  const allCount = safeOrders.length
  const dineInCount = safeOrders.filter(o => (o.order_type || '').toLowerCase() === 'dine-in').length
  const takeawayCount = safeOrders.filter(o => (o.order_type || '').toLowerCase() === 'takeaway').length
  const deliveryCount = safeOrders.filter(o => (o.order_type || '').toLowerCase() === 'delivery').length

  // Filtered orders for table
  const filteredOrders = safeOrders.filter(o => {
    const term = search.trim().toLowerCase()
    const matchesSearch = !term ||
      o.id.toString().includes(term) ||
      (o.slip_number && o.slip_number.toString().includes(term)) ||
      (o.customer_name && o.customer_name.toLowerCase().includes(term)) ||
      (o.customer_phone && o.customer_phone.includes(term)) ||
      (o.table_number && o.table_number.toLowerCase().includes(term))

    const orderType = (o.order_type || '').toLowerCase()
    const matchesFilter = activeFilter === 'All' || orderType === activeFilter.toLowerCase()

    return matchesSearch && matchesFilter
  })

  // Delivery orders for dedicated section
  const deliveryOrders = orders.filter(o => (o.order_type || '').toLowerCase() === 'delivery')

  const totalHeldAmount = orders.reduce((sum, o) => sum + parseFloat(o.grand_total || 0), 0)
  const todayHeldAmount = orders.filter(o => {
    const today = new Date().toLocaleDateString()
    const orderDate = new Date(o.created_at).toLocaleDateString()
    return today === orderDate
  }).reduce((sum, o) => sum + parseFloat(o.grand_total || 0), 0)

  return (
    <>
      <div style={{ padding: '0 0 24px 0', width: '100%', minWidth: 0 }}>
        {/* Compact Summary Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginBottom: 14 }}>
          <div style={{
            background: 'white',
            borderRadius: 10,
            padding: '12px 18px',
            border: '1px solid #e5e7eb',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12
          }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                Total Live Amount
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#ea580c', marginTop: 2 }}>
                {CURRENCY}{totalHeldAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(234, 88, 12, 0.1)', color: '#ea580c', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Clock size={18} />
            </div>
          </div>

          <div style={{
            background: 'white',
            borderRadius: 10,
            padding: '12px 18px',
            border: '1px solid #e5e7eb',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12
          }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                Today's Live Amount
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#ca8a04', marginTop: 2 }}>
                {CURRENCY}{todayHeldAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(202, 138, 4, 0.1)', color: '#ca8a04', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Sparkles size={18} />
            </div>
          </div>

          <div style={{
            background: 'white',
            borderRadius: 10,
            padding: '12px 18px',
            border: '1px solid #e5e7eb',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12
          }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                Active Live Orders
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--primary, #9A2127)', marginTop: 2 }}>
                {allCount} <span style={{ fontSize: 12, fontWeight: 500, color: '#888' }}>({deliveryCount} Delivery)</span>
              </div>
            </div>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(154, 33, 39, 0.1)', color: 'var(--primary, #9A2127)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Receipt size={18} />
            </div>
          </div>
        </div>

        {/* Main Card: Live Orders List & Filters */}
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 24 }}>
          {/* Header & Order Type Filters */}
          <div style={{ 
            padding: '14px 18px', 
            borderBottom: '1px solid var(--surface-2)', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'space-between', 
            flexWrap: 'wrap', 
            gap: 12 
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h3 style={{ fontSize: 17, fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Clock size={18} style={{ color: 'var(--primary, #9A2127)' }} /> Live Order ({allCount})
                </h3>
                <button
                  type="button"
                  onClick={() => !loading && loadHeldOrders()}
                  disabled={loading}
                  title="Refresh Orders"
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 6,
                    border: '1px solid var(--surface-2, #e5e7eb)',
                    background: 'var(--surface, #ffffff)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: loading ? 'not-allowed' : 'pointer',
                    color: 'var(--text-secondary)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <RefreshCw size={14} className={loading ? 'spin' : ''} />
                </button>
              </div>

              {/* Order Type Filter Pills */}
              <div style={{ display: 'inline-flex', background: 'var(--surface-2, #f3f4f6)', padding: 3, borderRadius: 8, gap: 4 }}>
                {[
                  { id: 'All', label: 'All', count: allCount, icon: null },
                  { id: 'Dine-in', label: 'Dine-In', count: dineInCount, icon: <Utensils size={13} /> },
                  { id: 'Takeaway', label: 'Takeaway', count: takeawayCount, icon: <ShoppingBag size={13} /> },
                  { id: 'Delivery', label: 'Delivery', count: deliveryCount, icon: <Truck size={13} /> },
                ].map(tab => {
                  const isActive = activeFilter.toLowerCase() === tab.id.toLowerCase()
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveFilter(tab.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '5px 12px',
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 700,
                        border: 'none',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        background: isActive ? 'var(--primary, #9A2127)' : 'transparent',
                        color: isActive ? '#fff' : 'var(--text-secondary)'
                      }}
                    >
                      {tab.icon}
                      <span>{tab.label} ({tab.count})</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input 
                type="text" 
                placeholder="Search ID, slip, table, customer..." 
                value={search} 
                onChange={e => setSearch(e.target.value)}
                className="pos-search-input"
                style={{ padding: '6px 12px', border: '1px solid var(--surface-2)', borderRadius: 6, fontSize: 13, minWidth: 220 }}
              />
              <button className="btn btn-secondary btn-sm" onClick={loadHeldOrders} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <RefreshCw size={14} /> Refresh
              </button>
            </div>
          </div>

          {/* Table Wrap */}
          <div className="table-wrap" style={{ minHeight: '260px' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: '40px' }}>Sr.</th>
                  <th style={{ width: '60px' }}>Slip #</th>
                  <th>Order ID</th>
                  <th>Type / Info</th>
                  <th>Subtotal</th>
                  <th>Grand Total</th>
                  <th>Time</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: 8 }).map((__, j) => (
                        <td key={j}><div className="skeleton" style={{ height: 18, width: '80%', borderRadius: 4 }} /></td>
                      ))}
                    </tr>
                  ))
                ) : filteredOrders.map((o, idx) => {
                  const type = (o.order_type || 'Dine-in').toLowerCase()
                  const isDine = type === 'dine-in'
                  const isTake = type === 'takeaway'
                  const isDel = type === 'delivery'

                  return (
                    <tr key={o.id} onClick={() => viewOrderDetail(o.id)} style={{ cursor: 'pointer' }} className="hover-row">
                      <td style={{ color: '#666' }}>{idx + 1}</td>
                      <td style={{ fontWeight: 800, color: 'var(--red)' }}>{o.slip_number || '-'}</td>
                      <td style={{ fontWeight: 600 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="badge badge-warning">Order #{o.id}</span>
                          {o.is_edited && <span className="badge badge-secondary" style={{ fontSize: 10, padding: '2px 6px', background: '#e5e7eb', color: '#4b5563' }}>Edited</span>}
                          {o.cancel_requested && <span className="badge badge-error" style={{ fontSize: 10, padding: '2px 6px' }}>Req. Pending</span>}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                          {isDine && (
                            <span style={{ 
                              background: '#eff6ff', 
                              color: '#2563eb', 
                              padding: '2px 8px', 
                              borderRadius: 4, 
                              fontWeight: 700, 
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: 4 
                            }}>
                              <Utensils size={12} /> {o.table_number ? `Table: ${o.table_number}` : 'Dine-In'}
                            </span>
                          )}
                          {isTake && (
                            <span style={{ 
                              background: '#fef3c7', 
                              color: '#d97706', 
                              padding: '2px 8px', 
                              borderRadius: 4, 
                              fontWeight: 700, 
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: 4 
                            }}>
                              <ShoppingBag size={12} /> Takeaway
                            </span>
                          )}
                          {isDel && (
                            <span style={{ 
                              background: '#ecfdf5', 
                              color: '#059669', 
                              padding: '2px 8px', 
                              borderRadius: 4, 
                              fontWeight: 700, 
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: 4 
                            }}>
                              <Truck size={12} /> {o.customer_name ? `${o.customer_name}` : 'Delivery'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>{CURRENCY}{parseFloat(o.subtotal || 0).toFixed(2)}</td>
                      <td style={{ fontWeight: 700, color: 'var(--red)' }}>{CURRENCY}{parseFloat(o.grand_total || 0).toFixed(2)}</td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                        <div>{new Date(o.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                        <div style={{ fontSize: 11, color: '#888' }}>{formatElapsed(o.created_at)}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }} onClick={e => e.stopPropagation()}>
                          <button 
                            className="btn btn-success btn-sm" 
                            style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', fontSize: 12 }}
                            onClick={() => handlePay(o.id, 'Cash')}
                            title="Pay & Settle with Cash"
                          >
                            <Banknote size={14} /> Cash
                          </button>
                          
                          <button 
                            className="btn btn-primary btn-sm" 
                            style={{ display: 'flex', alignItems: 'center', gap: 4, background: '#3b82f6', borderColor: '#3b82f6', padding: '4px 8px', fontSize: 12 }}
                            onClick={() => handlePay(o.id, 'Online')}
                            title="Pay & Settle with Online"
                          >
                            <CreditCard size={14} /> Online
                          </button>
                          
                          <button 
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '4px 6px' }}
                            onClick={() => handleEdit(o.id)}
                            title="Edit Order in POS"
                          >
                            <Pencil size={14} color="var(--text-secondary)" />
                          </button>

                          {isAdmin ? (
                            <button 
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '4px 6px' }}
                              onClick={() => handleCancel(o.id)}
                              title="Cancel Order"
                            >
                              <Ban size={14} color="var(--red)" />
                            </button>
                          ) : !o.cancel_requested && (
                            <button 
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '4px 6px' }}
                              onClick={() => { setCancelOrderTarget(o.id); setShowCancelModal(true); }} 
                              title="Request Cancel"
                            >
                              <Ban size={14} color="var(--orange)" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}

                {!loading && filteredOrders.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                      {orders.length === 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                          <Sparkles size={48} color="var(--surface-2)" />
                          <p>No active live orders right now. All clear!</p>
                        </div>
                      ) : (
                        'No live order matches your current filter or search.'
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Dedicated Section: Active Delivery Orders */}
        <div className="card" style={{ padding: '20px', borderRadius: 12, border: '1px solid var(--border-color, #e0e0e0)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                background: 'rgba(5, 150, 105, 0.1)',
                color: '#059669',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Truck size={20} />
              </div>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                  Active Delivery Orders ({deliveryOrders.length})
                </h3>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Monitor riders, customer addresses, and settle delivered orders
                </span>
              </div>
            </div>
            {deliveryOrders.length > 0 && (
              <span className="badge badge-success" style={{ fontSize: 12, padding: '4px 10px', background: '#ecfdf5', color: '#059669' }}>
                {deliveryOrders.length} In-Transit
              </span>
            )}
          </div>

          {deliveryOrders.length === 0 ? (
            <div style={{
              textAlign: 'center',
              padding: '28px 16px',
              background: 'var(--surface-2, #f9fafb)',
              borderRadius: 8,
              border: '1px dashed var(--border-color, #ddd)',
              color: 'var(--text-secondary)'
            }}>
              <Truck size={32} style={{ color: '#aaa', marginBottom: 6 }} />
              <div style={{ fontSize: 14, fontWeight: 600 }}>No Active Delivery Orders</div>
              <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>Orders dispatched for home delivery will appear here in real time.</div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
              {deliveryOrders.map(order => (
                <div 
                  key={order.id}
                  style={{
                    background: 'var(--surface, #ffffff)',
                    border: '1px solid var(--border-color, #e5e7eb)',
                    borderRadius: 10,
                    padding: 14,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    boxShadow: '0 1px 4px rgba(0,0,0,0.04)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="badge badge-warning" style={{ fontSize: 12 }}>Order #{order.id}</span>
                      {order.slip_number && (
                        <span style={{ fontWeight: 800, color: 'var(--red)', fontSize: 13 }}>#{order.slip_number}</span>
                      )}
                    </div>
                    <span style={{ fontSize: 11, color: '#888' }}>
                      {formatElapsed(order.created_at)}
                    </span>
                  </div>

                  <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <User size={14} style={{ color: '#059669' }} /> {order.customer_name || 'Customer'}
                    </div>
                    {order.customer_phone && (
                      <div style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                        <Phone size={13} /> {order.customer_phone}
                      </div>
                    )}
                    {order.customer_address && (
                      <div style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12 }}>
                        <MapPin size={13} style={{ flexShrink: 0, marginTop: 2 }} /> {order.customer_address}
                      </div>
                    )}
                    {order.delivery_boy && (
                      <div style={{ marginTop: 2, fontSize: 11, color: '#2563eb', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Truck size={12} /> Rider: {order.delivery_boy}
                      </div>
                    )}
                  </div>

                  <div style={{
                    marginTop: 'auto',
                    paddingTop: 10,
                    borderTop: '1px dashed #e5e7eb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}>
                    <div>
                      <span style={{ fontSize: 11, color: '#888' }}>Total: </span>
                      <strong style={{ fontSize: 15, color: 'var(--red)' }}>
                        {CURRENCY}{parseFloat(order.grand_total || 0).toFixed(2)}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-secondary btn-xs"
                        style={{ padding: '4px 8px' }}
                        onClick={() => viewOrderDetail(order.id)}
                        title="View Details"
                      >
                        <Eye size={13} /> View
                      </button>
                      <button
                        className="btn btn-success btn-xs"
                        style={{ padding: '4px 10px', color: '#fff' }}
                        onClick={() => handlePay(order.id, 'Cash')}
                        title="Mark Delivered & Settle Cash"
                      >
                        <Banknote size={13} /> Settle
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showOrderDetails && (
        <OrderDetailModal 
          order={selectedOrder} 
          onClose={() => { setShowOrderDetails(false); setSelectedOrder(null); }} 
        />
      )}

      {showCancelModal && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setShowCancelModal(false) }}>
          <div className="modal" style={{ maxWidth: 400 }}>
            <div className="modal-header">
              <h3>Request Cancellation</h3>
              <button className="modal-close" onClick={() => setShowCancelModal(false)}>✕</button>
            </div>
            <div style={{ padding: 20 }}>
              <p style={{ marginBottom: 16, fontSize: 14 }}>Please provide a reason for cancelling <b>Order #{cancelOrderTarget}</b>:</p>
              <textarea 
                className="pos-search-input"
                style={{ width: '100%', height: 100, padding: 12, borderRadius: 8, border: '1px solid var(--surface-2)', marginBottom: 20, resize: 'none' }}
                placeholder="Manager needs to approve this request..."
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 12 }}>
                <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setShowCancelModal(false)}>Cancel</button>
                <button 
                  className="btn btn-primary" 
                  style={{ flex: 2, background: 'var(--orange)' }} 
                  onClick={handleRequestCancel}
                  disabled={processingCancel}
                >
                  {processingCancel ? 'Sending...' : 'Send Request'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
