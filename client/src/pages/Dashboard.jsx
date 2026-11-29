import { useEffect, useState } from 'react'
import axios from '../api'
import * as XLSX from 'xlsx'
import {
  Chart as ChartJS,
  CategoryScale, LinearScale, PointElement, LineElement,
  ArcElement, Title, Tooltip, Legend, Filler,
} from 'chart.js'
import { Line, Doughnut } from 'react-chartjs-2'
import { 
  TrendingUp, 
  TrendingDown,
  LineChart,
  Receipt, 
  Clock, 
  Users, 
  Flame, 
  Printer, 
  Download, 
  RefreshCw, 
  MoreVertical, 
  Edit3, 
  X, 
  Check, 
  FileDown, 
  Wallet, 
  ShoppingBag,
  Target
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import toast from 'react-hot-toast'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, ArcElement, Title, Tooltip, Legend, Filler)

import { CURRENCY } from '../config'
import { BRAND_NAME, BRAND_PRIMARY, BRAND_SECONDARY, BRAND_LOGO } from '../branding'

const PALETTE = [BRAND_PRIMARY, BRAND_SECONDARY, '#10b981', '#3b82f6', '#8b5cf6', '#f97316']

const statCards = [
  { key: 'totalSale', yesterdayKey: 'yesterdaySale', label: 'Total Sale', icon: <TrendingUp size={22} strokeWidth={2.2} />, prefix: CURRENCY, format: v => Math.round(v).toLocaleString() },
  { key: 'netProfit', yesterdayKey: 'yesterdayNetProfit', label: 'Net Profit', icon: <LineChart size={22} strokeWidth={2.2} />, prefix: CURRENCY, format: v => Math.round(v).toLocaleString() },
  { key: 'totalOrders', yesterdayKey: 'yesterdayOrders', label: 'Total Orders', icon: <Receipt size={22} strokeWidth={2.2} />, prefix: '', format: v => v },
  { key: 'guestsToday', yesterdayKey: 'yesterdayOrders', label: 'Guest Today', icon: <Users size={22} strokeWidth={2.2} />, prefix: '', format: v => v },
]

function StatCard({ stat, value, yesterdayValue = 0, loading }) {
  const isUp = (value ?? 0) >= yesterdayValue;
  return (
    <div className="stat-card">
      <div className="stat-card-header">
        <p>{stat.label}</p>
        <div className="stat-icon">
          {stat.icon}
        </div>
      </div>
      <div className="stat-info">
        {loading
          ? <div className="skeleton" style={{ height: 32, width: 90, borderRadius: 6 }} />
          : <h3>{stat.prefix}{stat.format(value ?? 0)}</h3>
        }
        <div className="trend">
          {isUp ? <TrendingUp size={13} color="#10b981" /> : <TrendingDown size={13} color="#ef4444" />}
          <span style={{ marginLeft: 4 }}>vs yesterday ({stat.prefix}{stat.format(yesterdayValue)})</span>
        </div>
      </div>
    </div>
  )
}

export default function Dashboard() {
  const { user } = useAuth()
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [targetRevenue, setTargetRevenue] = useState(15000)
  const [targetInput, setTargetInput] = useState('15000')
  const [isTargetModalOpen, setIsTargetModalOpen] = useState(false)
  const [isTargetMenuOpen, setIsTargetMenuOpen] = useState(false)
  const [savingTarget, setSavingTarget] = useState(false)

  const role = user?.role?.toLowerCase()
  const isAdmin = role === 'admin' || role === 'developer'

  const loadStats = () => {
    setLoading(true)
    axios.get('/api/stats')
      .then(r => {
        setStats(r.data)
        if (r.data?.targetRevenue) {
          setTargetRevenue(r.data.targetRevenue)
          setTargetInput(r.data.targetRevenue.toString())
        }
      })
      .catch(() => setStats({
        totalSale: 0, dailyRevenue: 0, netProfit: 0, totalProductCost: 0, totalOrders: 0, guestsToday: 0,
        last7Days: Array.from({ length: 7 }, (_, i) => ({ label: `Day ${i+1}`, total: 0 })),
        topItems: [],
      }))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadStats()
    const interval = setInterval(loadStats, 180000) // Auto-refresh every 3 mins
    const onRefresh = () => loadStats()
    window.addEventListener('app_global_refresh', onRefresh)
    window.addEventListener('order_placed', onRefresh)
    return () => {
      clearInterval(interval)
      window.removeEventListener('app_global_refresh', onRefresh)
      window.removeEventListener('order_placed', onRefresh)
    }
  }, [])

  useEffect(() => {
    const closeTargetMenu = () => setIsTargetMenuOpen(false)
    window.addEventListener('click', closeTargetMenu)
    return () => window.removeEventListener('click', closeTargetMenu)
  }, [])

  const handleSaveTarget = async (e) => {
    if (e) e.preventDefault()
    const num = parseFloat(targetInput)
    if (isNaN(num) || num <= 0) {
      return toast.error('Please enter a valid positive target amount')
    }
    setSavingTarget(true)
    try {
      await axios.post('/api/settings/target_revenue', { target: num })
      setTargetRevenue(num)
      setIsTargetModalOpen(false)
      setIsTargetMenuOpen(false)
      toast.success('Target Revenue updated successfully!')
      loadStats()
    } catch (err) {
      toast.error('Failed to save target revenue: ' + (err?.response?.data?.error || err.message))
    } finally {
      setSavingTarget(false)
    }
  }

  const exportExcel = () => {
    const data = [
      { Metric: "Today Total Sale (Revenue)", Value: stats?.totalSale || 0, Unit: CURRENCY },
      { Metric: "Today Net Profit", Value: stats?.netProfit || (stats?.totalSale - stats?.totalProductCost) || 0, Unit: CURRENCY },
      { Metric: "Total Orders Delivered", Value: stats?.totalOrders || 0, Unit: "Orders" },
      { Metric: "Total Product Cost (COGS)", Value: stats?.totalProductCost || 0, Unit: CURRENCY },
      { Metric: "Targeted Revenue", Value: targetRevenue, Unit: CURRENCY },
      { Metric: "Completion Revenue %", Value: targetRevenue > 0 ? `${(((stats?.totalSale || 0) / targetRevenue) * 100).toFixed(1)}%` : "0%", Unit: "%" },
    ]
    const ws = XLSX.utils.json_to_sheet(data)
    ws['!cols'] = [{ wch: 32 }, { wch: 16 }, { wch: 10 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Dashboard Stats")
    XLSX.writeFile(wb, `${BRAND_NAME}-Dashboard-Summary-${new Date().toISOString().split('T')[0]}.xlsx`)
    toast.success('Excel file exported!')
  }

  const handlePrint = () => {
    window.print()
  }

  const exportPDF = () => {
    const netProfitVal = stats?.netProfit ?? Math.max(0, (stats?.totalSale || 0) - (stats?.totalProductCost || 0))
    const completionPercent = targetRevenue > 0 ? (((stats?.totalSale || 0) / targetRevenue) * 100).toFixed(1) : 0

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>${BRAND_NAME} - Dashboard Summary Report</title>
          <style>
            @page { size: auto; margin: 15mm; }
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 10px; color: #222; margin: 0; }
            .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid ${BRAND_PRIMARY}; padding-bottom: 12px; margin-bottom: 20px; }
            .header h1 { margin: 0; color: ${BRAND_PRIMARY}; font-size: 24px; font-weight: 800; }
            .header p { margin: 4px 0 0; color: #666; font-size: 12px; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; }
            .card { border: 1px solid #e5e7eb; padding: 14px 18px; border-radius: 8px; background: #fafafa; }
            .label { font-size: 11px; color: #6b7280; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px; margin-bottom: 4px; }
            .value { font-size: 22px; font-weight: 800; color: #111827; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
            th, td { border: 1px solid #e5e7eb; padding: 8px 12px; text-align: left; }
            th { background: #f3f4f6; color: #374151; font-weight: 700; }
            .footer { margin-top: 30px; font-size: 11px; color: #9ca3af; text-align: center; border-top: 1px solid #e5e7eb; padding-top: 10px; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>${BRAND_NAME}</h1>
              <p>Dashboard Financial & Operations Summary Report</p>
            </div>
            <div style="text-align: right; font-size: 12px; color: #555;">
              <div><strong>Date:</strong> ${new Date().toLocaleDateString()}</div>
              <div><strong>Generated:</strong> ${new Date().toLocaleTimeString()}</div>
            </div>
          </div>

          <div class="grid">
            <div class="card"><div class="label">Today Total Sale (Revenue)</div><div class="value">${CURRENCY}${stats?.totalSale?.toLocaleString() || '0'}</div></div>
            <div class="card"><div class="label">Today Net Profit</div><div class="value" style="color: #10b981;">${CURRENCY}${netProfitVal.toLocaleString()}</div></div>
            <div class="card"><div class="label">Total Orders Delivered</div><div class="value">${stats?.totalOrders || '0'}</div></div>
            <div class="card"><div class="label">Total Product Cost (COGS)</div><div class="value" style="color: #f59e0b;">${CURRENCY}${stats?.totalProductCost?.toLocaleString() || '0'}</div></div>
            <div class="card"><div class="label">Targeted Revenue</div><div class="value">${CURRENCY}${targetRevenue.toLocaleString()}</div></div>
            <div class="card"><div class="label">Completion Revenue %</div><div class="value" style="color: ${BRAND_PRIMARY};">${completionPercent}%</div></div>
          </div>

          <h3 style="font-size: 15px; margin-bottom: 8px;">Top Selling Menu Items</h3>
          <table>
            <thead>
              <tr>
                <th>Sr.</th>
                <th>Item Name</th>
                <th>Total Quantity Sold</th>
              </tr>
            </thead>
            <tbody>
              ${(stats?.topItems || []).map((it, idx) => `
                <tr>
                  <td style="width: 40px; color: #666;">${idx + 1}</td>
                  <td><strong>${it.name}</strong></td>
                  <td>${it.value}</td>
                </tr>
              `).join('')}
              ${(!stats?.topItems || stats?.topItems.length === 0) ? `<tr><td colspan="3" style="text-align: center; color: #888;">No sales recorded yet</td></tr>` : ''}
            </tbody>
          </table>

          <div class="footer">
            ${BRAND_NAME} Management System — Confidential Business Report
          </div>
        </body>
      </html>
    `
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
          if (document.body.contains(iframe)) {
            document.body.removeChild(iframe)
          }
        }, 1000)
      }, 500)
    } catch (err) {
      console.warn('Iframe printing failed:', err)
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe)
      }
    }
  }

  const lineData = {
    labels: stats?.last7Days?.map(d => d.label) ?? [],
    datasets: [{
      label: `Sales (${CURRENCY})`,
      data: stats?.last7Days?.map(d => d.total) ?? [],
      borderColor: BRAND_PRIMARY,
      backgroundColor: `${BRAND_PRIMARY}15`,
      borderWidth: 2.5,
      pointBackgroundColor: BRAND_PRIMARY,
      pointRadius: 5,
      pointHoverRadius: 7,
      fill: true,
      tension: 0.4,
    }],
  }

  const lineOpts = {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false } },
    scales: {
      x: { grid: { display: false } },
      y: { grid: { color: 'rgba(0,0,0,0.05)' }, beginAtZero: true,
        ticks: { callback: v => `${CURRENCY}${v}` } },
    },
  }

  const donutData = {
    labels: stats?.topItems?.map(f => f.name) ?? [],
    datasets: [{
      data: stats?.topItems?.map(f => f.value) ?? [],
      backgroundColor: PALETTE,
      borderWidth: 0,
      hoverOffset: 8,
    }],
  }

  const donutOpts = {
    responsive: true, maintainAspectRatio: false,
    cutout: '68%',
    plugins: { legend: { position: 'bottom', labels: { padding: 16, font: { size: 12 } } } },
  }

  const netProfitValue = stats?.netProfit ?? Math.max(0, (stats?.totalSale || 0) - (stats?.totalProductCost || 0))
  const completionPercentValue = targetRevenue > 0 ? (((stats?.totalSale || 0) / targetRevenue) * 100).toFixed(1) : '0'

  return (
    <>
      {/* Stat Cards with Top-Right Icons */}
      <div className="stat-cards">
        {statCards.map(s => {
          const val = s.key === 'netProfit' ? netProfitValue : stats?.[s.key]
          const yVal = stats?.[s.yesterdayKey] ?? 0
          return (
            <StatCard key={s.key} stat={s} value={val} yesterdayValue={yVal} loading={loading} />
          )
        })}
      </div>

      {/* Charts */}
      <div className="charts-grid">
        <div className="chart-card">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><TrendingUp size={20} color="var(--red)" /> Sales — Last 7 Days</h3>
          <div style={{ height: 280 }}>
            {loading
              ? <div className="skeleton" style={{ height: '100%' }} />
              : <Line data={lineData} options={lineOpts} />
            }
          </div>
        </div>
        <div className="chart-card">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Flame size={20} color="#FF6B35" fill="#FF6B35" /> Top Selling Items</h3>
          <div className="donut-chart-container" style={{ height: 280, position: 'relative' }}>
            {loading
              ? <div className="skeleton" style={{ height: '100%' }} />
              : stats?.topItems?.length > 0
                ? (
                  <>
                    <Doughnut data={donutData} options={donutOpts} />
                    <div className="donut-logo-overlay" style={{
                      position: 'absolute',
                      top: '36%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                      pointerEvents: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.25s ease-in-out',
                    }}>
                      <img 
                        src={BRAND_LOGO} 
                        alt="Logo" 
                        style={{ 
                          width: 60, 
                          height: 60, 
                          objectFit: 'cover', 
                          borderRadius: '50%', 
                          boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
                          border: '2px solid white',
                          background: 'white'
                        }} 
                      />
                    </div>
                  </>
                )
                : <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'100%', color:'#9ca3af' }}>No sales data yet</div>
            }
          </div>
        </div>
      </div>

      {/* Today's Summary */}
      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}><Receipt size={20} /> Today's Summary</h3>
            <span className="badge badge-success">Live</span>
          </div>
          
          <div className="no-print" style={{ display:'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-secondary btn-sm" onClick={loadStats} disabled={loading} title="Refresh Stats">
              <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
            </button>
            <button className="btn btn-secondary btn-sm" onClick={handlePrint} title="Print Dashboard Report">
              <Printer size={14} /> Print
            </button>
            <button className="btn btn-secondary btn-sm" onClick={exportPDF} title="Export PDF Report">
              <FileDown size={14} /> Export PDF
            </button>
            <button className="btn btn-secondary btn-sm" onClick={exportExcel} title="Export Excel File">
              <Download size={14} /> Export Excel
            </button>
          </div>
        </div>

        <div className="summary-grid" style={{ marginTop: 14 }}>
          {/* 1. Today Total Sale */}
          <div style={{ background: 'white', borderRadius: 12, padding: '18px 20px', border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Today Total Sale (Revenue)</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--primary)' }}>
              {loading ? '...' : `${CURRENCY}${(stats?.totalSale || 0).toLocaleString()}`}
            </div>
          </div>

          {/* 2. Total Orders Delivered */}
          <div style={{ background: 'white', borderRadius: 12, padding: '18px 20px', border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Orders Delivered</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--secondary)' }}>
              {loading ? '...' : (stats?.totalOrders || 0).toString()}
            </div>
          </div>

          {/* 3. Total Product Cost (COGS) */}
          <div style={{ background: 'white', borderRadius: 12, padding: '18px 20px', border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Product Cost (COGS)</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#f59e0b' }}>
              {loading ? '...' : `${CURRENCY}${(stats?.totalProductCost || 0).toLocaleString()}`}
            </div>
          </div>

          {/* 4. Targeted Revenue (Editable) */}
          <div style={{ background: 'white', borderRadius: 12, padding: '18px 20px', border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: '6px', position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Targeted Revenue
              </div>
              {isAdmin && (
                <div style={{ position: 'relative' }}>
                  <button 
                    type="button"
                    className="no-print"
                    onClick={(e) => { e.stopPropagation(); setIsTargetMenuOpen(!isTargetMenuOpen); }}
                    style={{ padding: '2px 4px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, display: 'flex', alignItems: 'center' }}
                    title="Edit Target Revenue"
                  >
                    <MoreVertical size={16} color="var(--text-secondary)" />
                  </button>
                  {isTargetMenuOpen && (
                    <div 
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: 24,
                        background: 'white',
                        border: '1px solid #e5e7eb',
                        borderRadius: 8,
                        boxShadow: '0 4px 14px rgba(0,0,0,0.12)',
                        zIndex: 25,
                        padding: 4,
                        minWidth: 110
                      }}
                    >
                      <button
                        type="button"
                        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 6, border: 'none', background: 'transparent', padding: '6px 10px', fontSize: 13, cursor: 'pointer', borderRadius: 4, color: 'var(--text-primary)' }}
                        onClick={() => { setIsTargetModalOpen(true); setIsTargetMenuOpen(false); }}
                      >
                        <Edit3 size={14} color="var(--primary)" /> Edit Target
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-muted)' }}>
              {`${CURRENCY}${targetRevenue.toLocaleString()}`}
            </div>
          </div>

          {/* 5. Today Net Profit */}
          <div style={{ background: 'white', borderRadius: 12, padding: '18px 20px', border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Today Net Profit</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#10b981' }}>
              {loading ? '...' : `${CURRENCY}${netProfitValue.toLocaleString()}`}
            </div>
          </div>

          {/* 6. Completion Revenue % */}
          <div style={{ background: 'white', borderRadius: 12, padding: '18px 20px', border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Completion Revenue %</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--primary)' }}>
              {loading ? '...' : `${completionPercentValue}%`}
            </div>
          </div>
        </div>
      </div>

      {/* Edit Target Revenue Modal */}
      {isTargetModalOpen && (
        <div className="modal-overlay" onClick={e => { if (e.target.classList.contains('modal-overlay')) setIsTargetModalOpen(false) }}>
          <div className="modal" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Target size={18} style={{ color: 'var(--primary)' }} /> Edit Target Revenue
              </h3>
              <button className="modal-close" onClick={() => setIsTargetModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveTarget} style={{ padding: 20 }}>
              <p style={{ margin: '0 0 16px 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                Set your daily sales target. This value is saved in the database and updates completion metrics immediately.
              </p>

              <div className="form-group" style={{ marginBottom: 20 }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Target Revenue Amount ({CURRENCY})
                </label>
                <div className="input-with-icon">
                  <CircleDollarSign size={16} />
                  <input
                    type="number"
                    min="1"
                    step="any"
                    autoFocus
                    required
                    value={targetInput}
                    onChange={e => setTargetInput(e.target.value)}
                    placeholder="e.g. 15000"
                    style={{ padding: '8px 12px 8px 36px', fontSize: 14, width: '100%' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setIsTargetModalOpen(false)}
                  disabled={savingTarget}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary" 
                  disabled={savingTarget}
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  {savingTarget ? 'Saving...' : <><Check size={16} /> Save Target</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
