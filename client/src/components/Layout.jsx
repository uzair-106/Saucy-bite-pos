import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useState, useEffect, useRef } from 'react'
import { ShiftCloseModal, DailyCloseModal } from './ClosingModals'
import { useAuth } from '../contexts/AuthContext'
import { usePOS } from '../contexts/POSContext'
import axios from '../api'
import toast from 'react-hot-toast'
import { playNotificationChime } from '../utils/audio'
import {
  BRAND_NAME,
  BRAND_TAGLINE,
  BRAND_VERSION,
  BRAND_LOGO,
  BRAND_EMAIL,
  BRAND_PRIMARY
} from '../branding'
import { 
  LayoutDashboard, 
  Receipt, 
  Package, 
  Clock, 
  CalendarDays, 
  ClipboardList, 
  TrendingUp, 
  Settings, 
  HelpCircle, 
  LogOut, 
  Menu, 
  Search, 
  Bell, 
  Maximize, 
  Ban, 
  Database, 
  Calculator, 
  AlertTriangle, 
  X, 
  PlusCircle, 
  Printer, 
  ChevronUp, 
  User,
  ArrowRight,
  DollarSign,
  BookOpen,
  UtensilsCrossed,
  Wallet,
  RefreshCw
} from 'lucide-react'

const navGroups = [
  {
    title: 'Main Menu',
    items: [
      { to: '/', icon: <LayoutDashboard size={18} strokeWidth={2.2} />, label: 'Dashboard', roles: ['Admin', 'Operator'] },
      { to: '/pos', icon: <UtensilsCrossed size={18} strokeWidth={2.2} />, label: 'Order Taking', roles: ['Admin', 'Operator'] },
      { to: '/hold-payments', icon: <Clock size={18} strokeWidth={2.2} />, label: 'Hold Payment', roles: ['Admin', 'Operator'] },
      { to: '/today-sales', icon: <CalendarDays size={18} strokeWidth={2.2} />, label: "Today Sale", roles: ['Admin', 'Operator'] },
      { to: '/cancel-requests', icon: <Ban size={18} strokeWidth={2.2} />, label: 'Cancel / Return', roles: ['Admin'] },
    ]
  },
  {
    title: 'Finance & Accounts',
    items: [
      { to: '/expenses', icon: <Wallet size={18} strokeWidth={2.2} />, label: 'Expenses', roles: ['Admin', 'Operator'] },
      { to: '/khata', icon: <BookOpen size={18} strokeWidth={2.2} />, label: 'Khata / Credit', roles: ['Admin', 'Operator'] },
    ]
  },
  {
    title: 'Reports',
    items: [
      { to: '/sales-item', icon: <ClipboardList size={18} strokeWidth={2.2} />, label: 'Sales Item & Revenue', roles: ['Admin'] },
      { to: '/reports', icon: <TrendingUp size={18} strokeWidth={2.2} />, label: 'Reports', roles: ['Admin'] },
    ]
  },
  {
    title: 'Item Management',
    items: [
      { to: '/inventory', icon: <PlusCircle size={18} strokeWidth={2.2} />, label: 'Add Item', roles: ['Admin', 'Operator'] },
      { to: '/stock-management', icon: <Database size={18} strokeWidth={2.2} />, label: 'Stock Management', roles: ['Admin', 'Stock Manager'] },
      { to: '/manual-production-cost', icon: <Calculator size={18} strokeWidth={2.2} />, label: 'Production Cost', roles: ['Admin'] },
      { to: '/product-cost', icon: <Package size={18} strokeWidth={2.2} />, label: 'Inventory Costing', roles: ['Admin'] },
    ]
  }
]

export default function Layout() {
  const { user, logout } = useAuth()
  const { loadData } = usePOS()
  const navigate = useNavigate()
  const [isGlobalRefreshing, setIsGlobalRefreshing] = useState(false)
  const [updateOverlay, setUpdateOverlay] = useState(null) // { state, stage, version, percent, step, error, previousVersion }
  const [alerts, setAlerts] = useState([])
  const [delayedAlerts, setDelayedAlerts] = useState([])
  const [toastAlerts, setToastAlerts] = useState([])
  const [isNotifOpen, setIsNotifOpen] = useState(false)
  const [hasNewAlerts, setHasNewAlerts] = useState(false)
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const [isSidebarProfileOpen, setIsSidebarProfileOpen] = useState(false)
  const [isShiftCloseOpen, setIsShiftCloseOpen] = useState(false)
  const [isDailyCloseOpen, setIsDailyCloseOpen] = useState(false)
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sidebar_collapsed') === 'true'
    } catch {
      return false
    }
  })
  const [isHoverExpanded, setIsHoverExpanded] = useState(false)
  const [sidebarHoverEnabled, setSidebarHoverEnabled] = useState(() => {
    try {
      return localStorage.getItem('sidebar_hover_behavior') === 'true'
    } catch {
      return false
    }
  })
  const [liveOrdersCount, setLiveOrdersCount] = useState(0)
  const location = useLocation()

  // Track notified IDs in localStorage & ref to prevent duplicate sounds and toasts
  const notifiedDelayIdsRef = useRef(new Set())
  const notifiedStockIdsRef = useRef(new Set())
  const isInitialAlertCheckRef = useRef(true)

  useEffect(() => {
    try {
      const storedDelay = localStorage.getItem('saucy_notified_delay_order_ids')
      if (storedDelay) {
        JSON.parse(storedDelay).forEach(id => notifiedDelayIdsRef.current.add(String(id)))
      }
      const storedStock = localStorage.getItem('saucy_notified_stock_ids')
      if (storedStock) {
        JSON.parse(storedStock).forEach(id => notifiedStockIdsRef.current.add(String(id)))
      }
    } catch (e) {}
  }, [])

  useEffect(() => {
    const updateHoverSetting = () => {
      try {
        setSidebarHoverEnabled(localStorage.getItem('sidebar_hover_behavior') === 'true')
      } catch (e) {}
    }
    window.addEventListener('sidebar_settings_updated', updateHoverSetting)
    window.addEventListener('storage', updateHoverSetting)
    return () => {
      window.removeEventListener('sidebar_settings_updated', updateHoverSetting)
      window.removeEventListener('storage', updateHoverSetting)
    }
  }, [])

  const fetchLiveCount = async () => {
    try {
      const res = await axios.get('/api/orders', { params: { status: 'Hold', limit: 300 } })
      if (Array.isArray(res.data)) {
        setLiveOrdersCount(res.data.length)
      }
    } catch (err) {}
  }

  useEffect(() => {
    fetchLiveCount()
    const timer = setInterval(fetchLiveCount, 15000)
    window.addEventListener('order_placed', fetchLiveCount)

    let es = null
    try {
      const base = (typeof window !== 'undefined' && window.electronAPI?.backendUrl) || import.meta.env.VITE_API_URL || ''
      if (base || window.location.protocol !== 'file:') {
        es = new EventSource(`${base}/api/sync/events`)
        es.addEventListener('sync-pulled', (ev) => {
          fetchLiveCount()
          try {
            const data = JSON.parse(ev.data || '{}')
            if (Array.isArray(data.tables) && (data.tables.includes('orders') || data.tables.includes('transactions'))) {
              window.dispatchEvent(new CustomEvent('app_global_refresh'))
            }
          } catch (_) {}
        })
      }
    } catch (_) {}

    return () => {
      clearInterval(timer)
      window.removeEventListener('order_placed', fetchLiveCount)
      if (es) es.close()
    }
  }, [])

  // Subscribe to Electron Auto-Updater installation & verification states globally
  useEffect(() => {
    if (!window.electronAPI?.isElectron) return;
    window.electronAPI.getUpdateStatus?.().then((st) => {
      if (st && (st.state === 'installing' || st.state === 'installed' || st.stage === 'Installation Failed')) {
        setUpdateOverlay(st);
      }
    }).catch(() => {});

    const unsub = window.electronAPI.onUpdateStatus?.((st) => {
      if (!st) return;
      if (st.state === 'installing' || st.state === 'installed' || st.stage === 'Installation Failed') {
        setUpdateOverlay(st);
      }
    });
    return () => { if (typeof unsub === 'function') unsub(); };
  }, [])

  const handleLogoClick = (e) => {
    e.stopPropagation()
    const next = !isCollapsed
    setIsCollapsed(next)
    if (next) {
      setIsHoverExpanded(false)
    }
    localStorage.setItem('sidebar_collapsed', next.toString())
  }

  const fetchAlerts = async () => {
    try {
      let freshDelayCount = 0
      const newToasts = []

      // 1. Fetch delayed Takeaway & Delivery orders (> 30 mins)
      try {
        const delayRes = await axios.get('/api/orders/delayed-alerts')
        if (Array.isArray(delayRes.data)) {
          setDelayedAlerts(Array.isArray(delayRes.data) ? delayRes.data : [])
          
          delayRes.data.forEach(order => {
            const key = String(order.id)
            if (!notifiedDelayIdsRef.current.has(key)) {
              notifiedDelayIdsRef.current.add(key)
              freshDelayCount++
              newToasts.push({
                id: `delay-${order.id}-${Date.now()}`,
                orderId: order.id,
                orderType: order.order_type || 'Order',
                slipNumber: order.slip_number || order.id,
                elapsedMinutes: order.elapsed_minutes || 30,
                customerName: order.customer_name,
                title: `${order.order_type || 'Order'} Delay Alert`,
                message: `${order.order_type || 'Order'} #${order.slip_number || order.id} has been pending for more than 30 minutes (${order.elapsed_minutes || 30} mins).`,
                createdAt: order.created_at
              })
            }
          })

          if (freshDelayCount > 0) {
            try {
              localStorage.setItem('saucy_notified_delay_order_ids', JSON.stringify([...notifiedDelayIdsRef.current]))
            } catch (e) {}
          }
        }
      } catch (err) {
        console.error('Error fetching delayed alerts:', err)
      }

      // 2. Fetch stock alerts if admin / developer
      let freshStockCount = 0
      const role = user?.role?.toLowerCase()
      if (role === 'admin' || role === 'developer') {
        try {
          const res = await axios.get('/api/stock/alerts')
          if (Array.isArray(res.data)) {
            setAlerts(Array.isArray(res.data) ? res.data : [])
            res.data.forEach(item => {
              const key = String(item.id)
              if (!notifiedStockIdsRef.current.has(key)) {
                notifiedStockIdsRef.current.add(key)
                freshStockCount++
              }
            })
            if (freshStockCount > 0) {
              try {
                localStorage.setItem('saucy_notified_stock_ids', JSON.stringify([...notifiedStockIdsRef.current]))
              } catch (e) {}
            }
          }
        } catch (err) {
          console.error('Error fetching stock alerts:', err)
        }
      }

      // Trigger bell chime and toast popups for newly arrived notifications
      if (freshDelayCount > 0 || freshStockCount > 0) {
        setHasNewAlerts(true)
        playNotificationChime()
        if (newToasts.length > 0) {
          setToastAlerts(prev => [...newToasts, ...prev].slice(0, 4))
        }
      }

      isInitialAlertCheckRef.current = false
    } catch (err) {
      console.error('Error in fetchAlerts:', err)
    }
  }

  // Auto-dismiss top toast after 9 seconds
  useEffect(() => {
    if (toastAlerts.length === 0) return
    const timer = setTimeout(() => {
      setToastAlerts(prev => prev.slice(0, prev.length - 1))
    }, 9000)
    return () => clearTimeout(timer)
  }, [toastAlerts])

  const handleClearAll = async (e) => {
    e.stopPropagation()
    try {
      await Promise.allSettled([
        axios.post('/api/orders/delayed-alerts/clear'),
        axios.post('/api/stock/alerts/clear')
      ])
      setDelayedAlerts([])
      setAlerts([])
      setHasNewAlerts(false)
    } catch (err) {
      console.error('Error clearing alerts:', err)
    }
  }

  const handleClearItem = async (e, id) => {
    e.stopPropagation()
    try {
      await axios.post(`/api/stock/alerts/${id}/clear`)
      setAlerts(prev => prev.filter(item => item.id !== id))
    } catch (err) {
      console.error('Error clearing alert:', err)
    }
  }

  const handleClearDelayedOrder = async (e, id) => {
    e.stopPropagation()
    try {
      await axios.post(`/api/orders/delayed-alerts/${id}/clear`)
      setDelayedAlerts(prev => prev.filter(item => item.id !== id))
    } catch (err) {
      console.error('Error clearing delayed order alert:', err)
    }
  }

  const formatNotifTime = (dateString) => {
    if (!dateString) return ''
    const date = new Date(dateString)
    return date.toLocaleString('en-US', { 
      month: 'short', 
      day: 'numeric', 
      hour: '2-digit', 
      minute: '2-digit' 
    })
  }

  useEffect(() => {
    fetchAlerts()
    const interval = setInterval(fetchAlerts, 20000) // Poll every 20 seconds
    window.addEventListener('order_placed', fetchAlerts)
    return () => {
      clearInterval(interval)
      window.removeEventListener('order_placed', fetchAlerts)
    }
  }, [])

  useEffect(() => {
    if (isNotifOpen) {
      setHasNewAlerts(false)
    }
  }, [isNotifOpen])

  const pageTitle = {
    '/': 'Dashboard Overview',
    '/pos': 'Order Taking',
    '/inventory': 'Add Item',
    '/hold-payments': 'Live Order Management',
    '/today-sales': "Today Sale Analysis",
    '/sales-item': 'Sales Item & Revenue Report',
    '/reports': 'Reports & Analytics',
    '/cancel-requests': 'Cancellation Request Management',
    '/stock-management': 'Add New Stock & Pricing Management',
    '/product-cost': 'Inventory Management and Production Cost Calculation',
    '/print-slip-settings': 'Print Slip Settings & Customization',
    '/settings': 'System Settings',
    '/help-support': 'Help & Support Center'
  }[location.pathname] || `${BRAND_NAME} Pro`

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const filteredNavGroups = navGroups.map(group => ({
    ...group,
    items: group.items.filter(item => {
      if (user?.role?.toLowerCase() === 'developer') return true
      if (!item.roles) return true
      const currentRole = (user?.role || '').toLowerCase()
      if (!Array.isArray(item.roles)) {
        return typeof item.roles === 'string' ? item.roles.toLowerCase() === currentRole : true
      }
      return item.roles.some(r => String(r).toLowerCase() === currentRole)
    })
  })).filter(group => group.items.length > 0)

  return (
    <div className="app-layout">
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div 
          className="sidebar-overlay" 
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside 
        className={`sidebar ${isSidebarOpen ? 'open' : ''} ${isCollapsed ? 'collapsed' : ''} ${isHoverExpanded ? 'hover-expanded' : ''}`}
        onMouseEnter={() => {
          if (sidebarHoverEnabled && isCollapsed) {
            setIsHoverExpanded(true)
          }
        }}
        onMouseLeave={() => {
          if (sidebarHoverEnabled && isCollapsed) {
            setIsHoverExpanded(false)
          }
        }}
      >
        <div className="sidebar-logo">
          <div 
            className="logo-icon" 
            onClick={handleLogoClick}
            style={{ padding: 0, overflow: 'hidden', background: 'transparent', boxShadow: 'none', cursor: 'pointer' }}
            title={isCollapsed ? 'Click to Expand Sidebar' : 'Click to Collapse Sidebar'}
          >
            <img src={BRAND_LOGO} alt={BRAND_NAME} style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 10 }} />
          </div>
          <div className="logo-text" onClick={handleLogoClick} style={{ cursor: 'pointer' }} title={isCollapsed ? 'Click to Expand' : 'Click to Collapse'}>
            <h2>{BRAND_NAME}</h2>
            <span>{BRAND_TAGLINE}</span>
          </div>
          <button 
            className={`sidebar-close-btn ${isSidebarOpen ? 'active' : ''}`}
            onClick={() => setIsSidebarOpen(false)}
            title="Close Sidebar"
          >
            <span className="close-line line-1"></span>
            <span className="close-line line-2"></span>
          </button>
        </div>
        <nav className="sidebar-nav">
          {filteredNavGroups.map(group => (
            <div key={group.title} style={{ marginBottom: 6 }}>
              <div className="sidebar-label">{group.title}</div>
              {group.items.map(item => {
                const isLive = item.to === '/hold-payments'
                const displayLabel = isLive 
                  ? (liveOrdersCount > 0 ? `Live Order (${liveOrdersCount})` : 'Live Order')
                  : item.label
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    title={displayLabel}
                    className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                    onClick={() => setIsSidebarOpen(false)}
                  >
                    <span className="nav-icon">{item.icon}</span>
                    <span>{displayLabel}</span>
                  </NavLink>
                )
              })}
            </div>
          ))}
          <div className="sidebar-label" style={{ marginTop: 10 }}>System</div>
          {user?.role?.toLowerCase() === 'developer' && (
            <NavLink 
              to="/print-slip-settings" 
              title="Print Slip Settings"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              onClick={() => setIsSidebarOpen(false)}
            >
              <span className="nav-icon"><Printer size={18} strokeWidth={2.2} /></span>
              <span>Print Slip Settings</span>
            </NavLink>
          )}
          <NavLink 
            to="/settings" 
            title="Settings"
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            onClick={() => setIsSidebarOpen(false)}
          >
            <span className="nav-icon"><Settings size={18} strokeWidth={2.2} /></span>
            <span>Settings</span>
          </NavLink>
          <NavLink 
            to="/help-support" 
            title="Help & Support"
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            onClick={() => setIsSidebarOpen(false)}
          >
            <span className="nav-icon"><HelpCircle size={18} strokeWidth={2.2} /></span>
            <span>Help & Support</span>
          </NavLink>
        </nav>
        <div className="sidebar-footer">
          {/* User info section (Clickable to open profile menu) */}
          <div 
            onClick={(e) => {
              e.stopPropagation();
              setIsSidebarProfileOpen(!isSidebarProfileOpen);
              setIsProfileOpen(false);
            }}
            className="user-info-btn"
            title="Click to view profile menu"
          >
            <div className="user-info-wrapper">
              <div className="user-info-avatar">
                {user?.username?.[0]?.toUpperCase() || 'A'}
              </div>
              <div className="user-details-text">
                <div className="user-details-name">
                  {user?.username || 'Admin'}
                </div>
                <div className="user-details-email">
                  {user?.email || BRAND_EMAIL}
                </div>
              </div>
            </div>
            <ChevronUp 
              size={16} 
              className="user-chevron"
              style={{ 
                transform: isSidebarProfileOpen ? 'rotate(180deg)' : 'rotate(0deg)', 
                transition: 'transform 0.2s', 
                flexShrink: 0 
              }} 
            />
          </div>

          {/* Profile Dropup Menu (Opens upwards from sidebar bottom) */}
          {isSidebarProfileOpen && (
            <div 
              className={`profile-dropdown profile-dropup ${isCollapsed && !isHoverExpanded ? 'profile-dropdown-collapsed' : ''}`} 
              onClick={(e) => e.stopPropagation()}
            >
              <div className="dropdown-header">
                <div className="dropdown-avatar" style={{ background: 'linear-gradient(135deg, #F4B400, #D4A000)', color: '#000' }}>
                  {user?.username?.[0]?.toUpperCase() || 'A'}
                </div>
                <div className="dropdown-user-info">
                  <span className="dropdown-username">{user?.username || 'Admin'}</span>
                  <span className="dropdown-email">{user?.email || BRAND_EMAIL}</span>
                </div>
              </div>
              <div className="dropdown-divider"></div>
              <div className="dropdown-menu">
                {user?.role?.toLowerCase() !== 'stock manager' && (
                  <>
                    <button className="dropdown-item" onClick={() => { setIsShiftCloseOpen(true); setIsSidebarProfileOpen(false); }}>
                      <Clock size={16} />
                      <span>Shift Closing</span>
                    </button>
                    <button className="dropdown-item" onClick={() => { setIsDailyCloseOpen(true); setIsSidebarProfileOpen(false); }}>
                      <CalendarDays size={16} />
                      <span>Day Closing</span>
                    </button>
                  </>
                )}
                <button className="dropdown-item" onClick={() => { navigate('/settings'); setIsSidebarProfileOpen(false); }}>
                  <Settings size={16} />
                  <span>My Account</span>
                </button>
                <button className="dropdown-item" onClick={() => { navigate('/help-support'); setIsSidebarProfileOpen(false); }}>
                  <HelpCircle size={16} />
                  <span>Help & Support</span>
                </button>
              </div>
              <div className="dropdown-divider"></div>
              <div className="dropdown-footer">
                <button className="dropdown-logout-btn" onClick={handleLogout}>
                  <LogOut size={16} />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main */}
      <div className={`main-content ${isCollapsed && !isHoverExpanded ? 'sidebar-collapsed' : ''}`} onClick={() => {
        isProfileOpen && setIsProfileOpen(false)
        isSidebarProfileOpen && setIsSidebarProfileOpen(false)
        isNotifOpen && setIsNotifOpen(false)
      }}>
        {/* Topbar */}
        <header className={`topbar ${isCollapsed && !isHoverExpanded ? 'sidebar-collapsed' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button 
              className="hamburger-btn"
              onClick={() => setIsSidebarOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div>
              <div className="page-title">{pageTitle}</div>
              <div className="page-subtitle">
                {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
              </div>
            </div>
          </div>
          {/* <div className="topbar-search">
            <Search className="search-icon" size={16} strokeWidth={2.5} />
            <input type="text" placeholder="Search anything..." />
          </div> */}
          <div className="topbar-right">
            <div className="notif-wrapper" style={{ position: 'relative' }}>
              {(() => {
                const totalAlertsCount = delayedAlerts.length + alerts.length;
                return (
                  <>
                    <button
                      className={`icon-btn ${isNotifOpen ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsProfileOpen(false);
                        setIsNotifOpen(!isNotifOpen);
                      }}
                      title="Notifications"
                    >
                      <Bell size={20} strokeWidth={2} />
                      {totalAlertsCount > 0 && <span className="notif-badge">{totalAlertsCount}</span>}
                    </button>

                    {isNotifOpen && (
                      <div className="notif-dropdown" onClick={(e) => e.stopPropagation()}>
                        <div className="notif-header">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <h3>Notifications</h3>
                            <span className="badge" style={{ fontSize: 11, padding: '2px 8px', background: totalAlertsCount > 0 ? 'rgba(227, 24, 55, 0.12)' : 'rgba(0,0,0,0.06)', color: totalAlertsCount > 0 ? 'var(--red)' : 'var(--text-muted)', fontWeight: 700, borderRadius: 10 }}>
                              {totalAlertsCount}
                            </span>
                          </div>
                          {totalAlertsCount > 0 && (
                            <button className="notif-clear-all" onClick={handleClearAll} title="Clear all notifications">
                              Clear All
                            </button>
                          )}
                        </div>

                        <div className="notif-list">
                          {totalAlertsCount === 0 ? (
                            <div className="notif-empty">
                              <Package size={32} style={{ opacity: 0.25, marginBottom: 8 }} />
                              <p style={{ margin: 0, fontWeight: 500 }}>No active notifications</p>
                            </div>
                          ) : (
                            <>
                              {/* 1. Delayed Orders Section (Takeaway & Delivery > 30 mins) */}
                              {delayedAlerts.length > 0 && (
                                <div className="notif-group">
                                  <div className="notif-section-label">
                                    <Clock size={13} strokeWidth={2.5} />
                                    <span>Delayed Orders (&gt; 30m) &bull; {delayedAlerts.length}</span>
                                  </div>
                                  {delayedAlerts.map(order => (
                                    <div 
                                      key={`delay-${order.id}`} 
                                      className="notif-item notif-item-delay"
                                      onClick={() => {
                                        navigate('/hold-payments', { state: { orderId: order.id } });
                                        setIsNotifOpen(false);
                                      }}
                                    >
                                      <button 
                                        className="notif-item-clear"
                                        onClick={(e) => handleClearDelayedOrder(e, order.id)}
                                        title="Clear this delay alert"
                                      >
                                        <X size={14} />
                                      </button>
                                      <div className="notif-item-icon notif-icon-delay">
                                        <Clock size={18} strokeWidth={2.2} />
                                      </div>
                                      <div className="notif-item-content">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                          <span className="notif-item-title">
                                            {order.order_type || 'Order'} #{order.slip_number || order.id}
                                          </span>
                                          <span className="notif-delay-pill">
                                            {order.elapsed_minutes || 30}m pending
                                          </span>
                                        </div>
                                        <span className="notif-item-desc">
                                          {order.customer_name ? `${order.customer_name} • ` : ''}Pending for {order.elapsed_minutes || 30} mins
                                        </span>
                                        <span className="notif-item-time">
                                          {formatNotifTime(order.created_at)}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* 2. Stock Alerts Section */}
                              {alerts.length > 0 && (
                                <div className="notif-group" style={{ marginTop: delayedAlerts.length > 0 ? 8 : 0 }}>
                                  <div className="notif-section-label stock-label">
                                    <AlertTriangle size={13} strokeWidth={2.5} />
                                    <span>Low Stock Alerts &bull; {alerts.length}</span>
                                  </div>
                                  {alerts.map(item => (
                                    <div 
                                      key={`stock-${item.id}`} 
                                      className="notif-item"
                                      onClick={() => {
                                        navigate('/stock-management');
                                        setIsNotifOpen(false);
                                      }}
                                    >
                                      <button 
                                        className="notif-item-clear"
                                        onClick={(e) => handleClearItem(e, item.id)}
                                        title="Clear this notification"
                                      >
                                        <X size={14} />
                                      </button>
                                      <div className="notif-item-icon">
                                        <AlertTriangle size={18} />
                                      </div>
                                      <div className="notif-item-content">
                                        <span className="notif-item-title">Low Stock: {item.name}</span>
                                        <span className="notif-item-desc">
                                          Currently {Number(item.quantity).toFixed(2)} {item.unit}
                                        </span>
                                        <span className="notif-item-time">
                                          {formatNotifTime(item.low_stock_at)}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
            
            {/* Global Refresh & Sync Button */}
            <button
              type="button"
              className="icon-btn"
              title="Refresh & Sync All Data"
              disabled={isGlobalRefreshing}
              onClick={async () => {
                if (isGlobalRefreshing) return;
                setIsGlobalRefreshing(true);
                try {
                  if (window.electronAPI?.isElectron && navigator.onLine) {
                    await axios.post('/api/desktop/sync').catch(() => {});
                  }
                  await Promise.allSettled([
                    loadData(true),
                    fetchLiveCount()
                  ]);
                  window.dispatchEvent(new CustomEvent('app_global_refresh'));
                  toast.success('Application data refreshed & synchronized!', { id: 'global-refresh' });
                } catch (err) {
                  toast.error('Refresh failed: ' + (err?.message || 'Unknown error'), { id: 'global-refresh' });
                } finally {
                  setIsGlobalRefreshing(false);
                }
              }}
              style={{ marginRight: 6 }}
            >
              <RefreshCw size={18} strokeWidth={2.2} className={isGlobalRefreshing ? 'spin' : ''} />
            </button>
            <div className="profile-wrapper" style={{ position: 'relative' }}>
              <button
                className={`user-avatar-btn ${isProfileOpen ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsNotifOpen(false);
                  setIsProfileOpen(!isProfileOpen);
                }}
                title={user?.username || 'Admin'}
              >
                {user?.username?.[0]?.toUpperCase() || 'A'}
              </button>

              {isProfileOpen && (
                <div className="profile-dropdown" onClick={(e) => e.stopPropagation()}>
                  <div className="dropdown-header">
                    <div className="dropdown-avatar">
                      {user?.username?.[0]?.toUpperCase() || 'A'}
                    </div>
                    <div className="dropdown-user-info">
                      <span className="dropdown-username">{user?.username || 'Admin'}</span>
                      <span className="dropdown-email">{user?.email || BRAND_EMAIL}</span>
                    </div>
                  </div>
                  <div className="dropdown-divider"></div>
                  <div className="dropdown-menu">
                    {user?.role?.toLowerCase() !== 'stock manager' && (
                      <>
                        <button className="dropdown-item" onClick={() => { setIsShiftCloseOpen(true); setIsProfileOpen(false); }}>
                          <Clock size={16} />
                          <span>Shift Closing</span>
                        </button>
                        <button className="dropdown-item" onClick={() => { setIsDailyCloseOpen(true); setIsProfileOpen(false); }}>
                          <CalendarDays size={16} />
                          <span>Day Closing</span>
                        </button>
                      </>
                    )}
                    <button className="dropdown-item" onClick={() => { navigate('/settings'); setIsProfileOpen(false); }}>
                      <Settings size={16} />
                      <span>My Account</span>
                    </button>
                    <button
                      className="dropdown-item"
                      disabled={isGlobalRefreshing}
                      onClick={async () => {
                        setIsProfileOpen(false);
                        if (isGlobalRefreshing) return;
                        setIsGlobalRefreshing(true);
                        try {
                          if (window.electronAPI?.isElectron && navigator.onLine) {
                            await axios.post('/api/desktop/sync').catch(() => {});
                          }
                          await Promise.allSettled([
                            loadData(true),
                            fetchLiveCount()
                          ]);
                          window.dispatchEvent(new CustomEvent('app_global_refresh'));
                          toast.success('Application data refreshed & synchronized!', { id: 'global-refresh' });
                        } catch (err) {
                          toast.error('Refresh failed: ' + (err?.message || 'Unknown error'), { id: 'global-refresh' });
                        } finally {
                          setIsGlobalRefreshing(false);
                        }
                      }}
                    >
                      <RefreshCw size={16} className={isGlobalRefreshing ? 'spin' : ''} />
                      <span>{isGlobalRefreshing ? 'Refreshing...' : 'Refresh & Sync Data'}</span>
                    </button>
                    <button className="dropdown-item" onClick={() => { navigate('/help-support'); setIsProfileOpen(false); }}>
                      <HelpCircle size={16} />
                      <span>Help & Support</span>
                    </button>
                  </div>
                  <div className="dropdown-divider"></div>
                  <div className="dropdown-footer">
                    <button className="dropdown-logout-btn" onClick={handleLogout}>
                      <LogOut size={16} />
                      <span>Logout</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page */}
        <main className="page-content">
          <Outlet />
        </main>
      </div>

      {/* Global In-App Auto-Update Installation & Verification Overlay */}
      {updateOverlay && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.58)',
            backdropFilter: 'blur(4px)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            pointerEvents: 'all'
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: 16,
              padding: '26px 28px',
              maxWidth: 440,
              width: '100%',
              boxShadow: '0 25px 60px rgba(15, 23, 42, 0.35)',
              border: '1px solid #e2e8f0',
              textAlign: 'center'
            }}
          >
            {updateOverlay.state === 'installing' && (
              <>
                <div style={{ display: 'inline-flex', padding: 12, borderRadius: '50%', background: 'rgba(2, 132, 199, 0.1)', color: '#0284c7', marginBottom: 12 }}>
                  <RefreshCw size={28} className="spin" />
                </div>
                <h3 style={{ margin: '0 0 4px', fontSize: 18, fontWeight: 800, color: '#0f172a' }}>
                  Installing Update...
                </h3>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0284c7', marginBottom: 10 }}>
                  {updateOverlay.stage || 'Preparing Update'} • Version v{updateOverlay.version}
                </div>
                <p style={{ margin: '0 0 14px', fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
                  {updateOverlay.step || 'POS interactions are temporarily locked while the update installs. Do not close the application.'}
                </p>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 600, color: '#334155', marginBottom: 5 }}>
                  <span>{updateOverlay.stage || 'Installing'}</span>
                  <span>{updateOverlay.percent ?? 0}%</span>
                </div>
                <div style={{ width: '100%', height: 8, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ width: `${updateOverlay.percent ?? 0}%`, height: '100%', background: 'linear-gradient(90deg, #0284c7, #16a34a)', transition: 'width 0.3s ease' }} />
                </div>
              </>
            )}

            {updateOverlay.state === 'installed' && (
              <>
                <div style={{ fontSize: 28, marginBottom: 8 }}>✅</div>
                <h3 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800, color: '#15803d' }}>
                  Update Completed
                </h3>
                <p style={{ margin: '0 0 16px', fontSize: 13, color: '#475569', lineHeight: 1.5 }}>
                  {BRAND_NAME} has been updated{updateOverlay.previousVersion ? ` from v${updateOverlay.previousVersion}` : ''} to <strong>v{updateOverlay.version}</strong>. All database records and settings are intact.
                </p>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => setUpdateOverlay(null)}>
                  Continue to POS
                </button>
              </>
            )}

            {updateOverlay.state === 'error' && (
              <>
                <div style={{ display: 'inline-flex', padding: 12, borderRadius: '50%', background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', marginBottom: 10 }}>
                  <AlertTriangle size={26} />
                </div>
                <h3 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800, color: '#dc2626' }}>
                  Installation Failed
                </h3>
                <p style={{ margin: '0 0 16px', fontSize: 12.5, color: '#475569', lineHeight: 1.5, wordBreak: 'break-word' }}>
                  {updateOverlay.error || 'The update installer could not complete. Your existing POS data and downloaded update remain intact.'}
                </p>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => setUpdateOverlay(null)}>
                    Unlock POS
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => window.electronAPI.installUpdate()}
                  >
                    <RefreshCw size={14} /> Retry Installation
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Real-time Order Delay Toast Notifications */}
      {toastAlerts.length > 0 && (
        <div className="toast-alerts-container">
          {toastAlerts.map(toastItem => (
            <div key={toastItem.id} className="toast-alert-card">
              <div className="toast-alert-icon">
                <Clock size={20} strokeWidth={2.4} />
              </div>
              <div className="toast-alert-body">
                <div className="toast-alert-header">
                  <span className="toast-alert-title">{toastItem.title}</span>
                  <span className="toast-alert-badge">{toastItem.elapsedMinutes}m Delayed</span>
                </div>
                <div className="toast-alert-msg">{toastItem.message}</div>
                <div className="toast-alert-actions">
                  <button 
                    className="toast-action-btn"
                    onClick={() => {
                      setToastAlerts(prev => prev.filter(t => t.id !== toastItem.id));
                      navigate('/hold-payments', { state: { orderId: toastItem.orderId } });
                    }}
                  >
                    <span>View Order</span>
                    <ArrowRight size={13} strokeWidth={2.4} />
                  </button>
                </div>
              </div>
              <button 
                className="toast-close-btn"
                onClick={() => setToastAlerts(prev => prev.filter(t => t.id !== toastItem.id))}
                title="Dismiss alert"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <ShiftCloseModal isOpen={isShiftCloseOpen} onClose={() => setIsShiftCloseOpen(false)} />
      <DailyCloseModal isOpen={isDailyCloseOpen} onClose={() => setIsDailyCloseOpen(false)} />
    </div>
  )
}
