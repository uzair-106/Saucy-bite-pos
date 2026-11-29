import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
  Printer,
  Store,
  Clock,
  MapPin,
  Phone,
  Globe,
  ShieldCheck,
  Save,
  RefreshCw,
  Check,
  Eye,
  AlertCircle,
  FileText
} from 'lucide-react'
import toast from 'react-hot-toast'
import axios from 'axios'
import PrinterSettingsCard from '../components/PrinterSettingsCard'
import { BRAND_LOGO, BRAND_NAME, BRAND_TAGLINE } from '../branding'
import { CURRENCY } from '../config'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'

export const DEFAULT_PRINT_SETTINGS = {
  show_logo: true,
  show_name_top: true,
  restaurant_name: 'Saucy Bite',
  show_tagline: true,
  restaurant_tagline: 'THE TASTE SPECIALIST',
  show_opening_time: true,
  opening_time: '11:00 AM - 01:00 AM',
  show_address_top: true,
  restaurant_address: 'Ahmad Town, Jaranwala Road, Khurrianwala',

  // Bottom Section
  show_name_bottom: true,
  show_address_bottom: true,
  show_contact_number: true,
  restaurant_phone: '0306-7086964 / 0306-4446961',
  show_additional_contact: true,
  additional_contact: '0329-4265308',

  // Company / Developer Branding (Admin Only)
  show_company_website: true,
  company_website: 'aziboptic.com',
  show_company_phone: true,
  company_phone: '0300-1234567'
}

export default function PrintSlipSettings() {
  const { user, getToken } = useAuth()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState(() => {
    try {
      const cached = localStorage.getItem('print_slip_settings')
      return cached ? { ...DEFAULT_PRINT_SETTINGS, ...JSON.parse(cached) } : DEFAULT_PRINT_SETTINGS
    } catch {
      return DEFAULT_PRINT_SETTINGS
    }
  })

  const userRole = (user?.role || '').toLowerCase()
  const isDeveloper = userRole === 'developer'
  const isAdmin = isDeveloper

  useEffect(() => {
    const fetchSettings = async () => {
      setLoading(true)
      try {
        const res = await axios.get(`${API}/api/settings/print_slip_settings`)
        if (res.data?.success && res.data?.value) {
          const merged = { ...DEFAULT_PRINT_SETTINGS, ...res.data.value }
          setSettings(merged)
          localStorage.setItem('print_slip_settings', JSON.stringify(merged))
        }
      } catch (err) {
        console.error('Error loading print slip settings:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchSettings()
  }, [])

  const handleChange = (field, value) => {
    setSettings(prev => ({ ...prev, [field]: value }))
  }

  const handleSave = async (e) => {
    if (e) e.preventDefault()
    if (!isDeveloper) {
      toast.error('Only Developer role can modify complete print slip settings.')
      return
    }

    setSaving(true)
    try {
      await axios.post(`${API}/api/settings/print_slip_settings`, settings, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      localStorage.setItem('print_slip_settings', JSON.stringify(settings))
      toast.success('Print Slip Settings saved successfully!')
    } catch (err) {
      console.error('Error saving print settings:', err)
      // Save locally as fallback
      localStorage.setItem('print_slip_settings', JSON.stringify(settings))
      toast.success('Settings saved to local storage!')
    } finally {
      setSaving(false)
    }
  }

  const handlePrintTest = () => {
    const now = new Date()
    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${settings.restaurant_name || 'Saucy Bite'} Receipt</title>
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
      width: 100%;
      max-width: 72mm;
      box-sizing: border-box;
      margin: 0;
      padding: 0 2mm 0 1mm;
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
      border-top: 1px dashed #000;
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
      border-bottom: 1px dashed #000;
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
      padding-right: 6px;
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
    ${settings.show_logo ? `<img src="${BRAND_LOGO}" style="width: 48%; max-height: 80px; object-fit: contain; margin: 0 auto 3px auto; display: block;" />` : ''}
    ${settings.show_name_top ? `<div class="restaurant-name">${settings.restaurant_name || 'Saucy Bite'}</div>` : ''}
    ${settings.show_tagline && settings.restaurant_tagline ? `<div class="tagline">${settings.restaurant_tagline}</div>` : ''}
    ${settings.show_opening_time && settings.opening_time ? `<p class="sub">Open: ${settings.opening_time}</p>` : ''}
    ${settings.show_address_top && settings.restaurant_address ? `<p class="sub">${settings.restaurant_address}</p>` : ''}
    
    <div class="order-title">Order #1024</div>
    <div class="table-title">Table: Table 01</div>
    <p class="sub">${now.toLocaleDateString()} ${now.toLocaleTimeString()}</p>
    <div class="order-type-badge">DINE-IN</div>
  </div>

  <div class="divider"></div>
  <div class="meta-section">
    <div class="meta-line"><strong>Customer:</strong> <span>Ahmad Raza</span></div>
    <div class="meta-line"><strong>Phone:</strong> <span>0300-1234567</span></div>
    <div class="meta-line"><strong>Order Taker:</strong> <span>uzair</span></div>
  </div>

  <div class="divider"></div>
  <div class="table-header">
    <span class="col-name">Item</span>
    <span class="col-qty">QTY</span>
    <span class="col-price">Amount</span>
  </div>
  <div class="item-row"><span class="col-name">1. Special Pizza Large</span><span class="col-qty">1</span><span class="col-price">${CURRENCY}1400.00</span></div>
  <div class="item-row"><span class="col-name">2. Zinger Burger</span><span class="col-qty">2</span><span class="col-price">${CURRENCY}760.00</span></div>
  <div class="item-row"><span class="col-name">3. 1.5 Litre Drink</span><span class="col-qty">1</span><span class="col-price">${CURRENCY}220.00</span></div>
  <div class="divider"></div>
  <div class="total-row"><span>Total Items</span><span>4</span></div>
  <div class="total-row"><span>Subtotal</span><span>${CURRENCY}2380.00</span></div>
  <div class="total-row grand"><span>TOTAL</span><span>${CURRENCY}2380.00</span></div>
  <div class="total-row"><span>Payment</span><span>Cash</span></div>

  <div class="dotted"></div>
  <div class="center footer">
    <p>Thank you for your order!</p>
    <p>Come back soon 🍕</p>
    ${settings.show_name_bottom && settings.restaurant_name ? `<p style="margin-top: 4px; font-weight: 700;">${settings.restaurant_name}</p>` : ''}
    ${settings.show_address_bottom && settings.restaurant_address ? `<p class="sub">${settings.restaurant_address}</p>` : ''}
    ${settings.show_contact_number && settings.restaurant_phone ? `<p class="sub">Tel: ${settings.restaurant_phone}</p>` : ''}
    ${settings.show_additional_contact && settings.additional_contact ? `<p class="sub">Mobile: ${settings.additional_contact}</p>` : ''}
    
    ${((settings.show_company_website && settings.company_website) || (settings.show_company_phone && settings.company_phone)) ? `
      <div style="margin-top: 8px; padding-top: 5px; border-top: 1px dashed #000; font-size: 9.5px; color: #000; font-weight: 500; white-space: nowrap;">
        Software by ${[
          settings.show_company_website && settings.company_website ? settings.company_website : '',
          settings.show_company_phone && settings.company_phone ? settings.company_phone : ''
        ].filter(Boolean).join(' / ')}
      </div>
    ` : ''}
  </div>
</div>
</body>
</html>`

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
      console.warn('Iframe printing error:', err)
      if (document.body.contains(iframe)) document.body.removeChild(iframe)
    }
  }

  if (!isDeveloper) {
    return (
      <div style={{ maxWidth: 800, margin: '40px auto', padding: '24px', background: '#fff', borderRadius: 12, border: '1px solid #fee2e2', boxShadow: '0 4px 12px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: '#fef2f2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626' }}>
            <AlertCircle size={24} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, color: '#991b1b' }}>Developer Access Required</h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6b7280' }}>
              The complete Print Slip Settings page is restricted to Developer accounts only. Authorized users can configure basic printer connection settings under Printer Settings.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '16px 20px 40px' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 42, height: 42, borderRadius: 10, background: 'rgba(245, 158, 11, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706' }}>
              <Printer size={24} />
            </div>
            <div>
              <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: 'var(--text-main, #111827)' }}>Print Slip Settings</h1>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted, #6b7280)' }}>
                Customize header, footer, contact numbers, and branding displayed on printed customer receipts.
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            onClick={handlePrintTest}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 16px',
              borderRadius: 8,
              border: '1px solid #d1d5db',
              background: '#fff',
              color: '#374151',
              fontWeight: 600,
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            <Printer size={16} /> Test Print Slip
          </button>

          {isDeveloper && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '9px 20px',
                borderRadius: 8,
                border: 'none',
                background: '#2563eb',
                color: '#fff',
                fontWeight: 600,
                fontSize: 13,
                cursor: saving ? 'not-allowed' : 'pointer',
                boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)'
              }}
            >
              {saving ? <RefreshCw size={16} className="spin" /> : <Save size={16} />}
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          )}
        </div>
      </div>

      {/* Main Grid: Controls on Left, Live Preview on Right */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(320px, 1fr)', gap: 24, alignItems: 'start' }}>

        {/* Controls Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

          {/* Printer Hardware Connection (USB vs Thermal Network Printer) */}
          <PrinterSettingsCard />

          {/* 1. TOP SECTION CARD */}
          <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e5e7eb', padding: '20px 22px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, borderBottom: '1px solid #f3f4f6', paddingBottom: 12 }}>
              <Store size={20} color="#2563eb" />
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#111827' }}>Top Section Settings</h3>
                <span style={{ fontSize: 12, color: '#6b7280' }}>Control the restaurant header printed at the top of slips</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Show Logo */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Restaurant Logo</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>Display official restaurant logo at the very top</div>
                </div>
                <label className="switch" style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                  <input
                    type="checkbox"
                    checked={settings.show_logo}
                    onChange={e => handleChange('show_logo', e.target.checked)}
                    style={{ opacity: 0, width: 0, height: 0 }}
                  />
                  <span style={{
                    position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: settings.show_logo ? '#2563eb' : '#ccc',
                    borderRadius: 24, transition: '.3s'
                  }}>
                    <span style={{
                      position: 'absolute', height: 18, width: 18, left: settings.show_logo ? 23 : 3, bottom: 3,
                      backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                    }} />
                  </span>
                </label>
              </div>

              {/* Show Restaurant Name */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Restaurant Name</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>Print restaurant name header (e.g. Saucy Bite)</div>
                  </div>
                  <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                    <input
                      type="checkbox"
                      checked={settings.show_name_top}
                      onChange={e => handleChange('show_name_top', e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: settings.show_name_top ? '#2563eb' : '#ccc',
                      borderRadius: 24, transition: '.3s'
                    }}>
                      <span style={{
                        position: 'absolute', height: 18, width: 18, left: settings.show_name_top ? 23 : 3, bottom: 3,
                        backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                      }} />
                    </span>
                  </label>
                </div>
                {settings.show_name_top && (
                  <input
                    type="text"
                    value={settings.restaurant_name}
                    onChange={e => handleChange('restaurant_name', e.target.value)}
                    placeholder="Restaurant Name (e.g. Saucy Bite)"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                  />
                )}
              </div>

              {/* Show Tagline */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Tagline</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>Subtitle below restaurant name</div>
                  </div>
                  <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                    <input
                      type="checkbox"
                      checked={settings.show_tagline}
                      onChange={e => handleChange('show_tagline', e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: settings.show_tagline ? '#2563eb' : '#ccc',
                      borderRadius: 24, transition: '.3s'
                    }}>
                      <span style={{
                        position: 'absolute', height: 18, width: 18, left: settings.show_tagline ? 23 : 3, bottom: 3,
                        backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                      }} />
                    </span>
                  </label>
                </div>
                {settings.show_tagline && (
                  <input
                    type="text"
                    value={settings.restaurant_tagline}
                    onChange={e => handleChange('restaurant_tagline', e.target.value)}
                    placeholder="Tagline (e.g. THE TASTE SPECIALIST)"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                  />
                )}
              </div>

              {/* Show Opening Time */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Opening Time</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>Print daily business hours on top</div>
                  </div>
                  <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                    <input
                      type="checkbox"
                      checked={settings.show_opening_time}
                      onChange={e => handleChange('show_opening_time', e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: settings.show_opening_time ? '#2563eb' : '#ccc',
                      borderRadius: 24, transition: '.3s'
                    }}>
                      <span style={{
                        position: 'absolute', height: 18, width: 18, left: settings.show_opening_time ? 23 : 3, bottom: 3,
                        backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                      }} />
                    </span>
                  </label>
                </div>
                {settings.show_opening_time && (
                  <input
                    type="text"
                    value={settings.opening_time}
                    onChange={e => handleChange('opening_time', e.target.value)}
                    placeholder="e.g. 11:00 AM - 01:00 AM"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                  />
                )}
              </div>

              {/* Show Restaurant Address at Top */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Restaurant Address (Top)</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>Print branch location below header</div>
                  </div>
                  <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                    <input
                      type="checkbox"
                      checked={settings.show_address_top}
                      onChange={e => handleChange('show_address_top', e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: settings.show_address_top ? '#2563eb' : '#ccc',
                      borderRadius: 24, transition: '.3s'
                    }}>
                      <span style={{
                        position: 'absolute', height: 18, width: 18, left: settings.show_address_top ? 23 : 3, bottom: 3,
                        backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                      }} />
                    </span>
                  </label>
                </div>
                {settings.show_address_top && (
                  <input
                    type="text"
                    value={settings.restaurant_address}
                    onChange={e => handleChange('restaurant_address', e.target.value)}
                    placeholder="Restaurant Address"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                  />
                )}
              </div>

            </div>
          </div>

          {/* 2. CUSTOMER & ORDER INFORMATION (INFO BOX) */}
          <div style={{ background: '#f8fafc', borderRadius: 12, border: '1px solid #e2e8f0', padding: '16px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <FileText size={18} color="#0284c7" />
              <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a' }}>Customer & Order Information Behavior</div>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
              Customer details (Name, Phone, Address, Order Taker, Delivery Boy, Notes) are dynamically printed only when provided. If any field is empty, it is automatically omitted without creating blank space. Order items, quantities, subtotal, discount, grand total, and payment method always print cleanly.
            </p>
          </div>

          {/* 3. BOTTOM SECTION CARD */}
          <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e5e7eb', padding: '20px 22px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, borderBottom: '1px solid #f3f4f6', paddingBottom: 12 }}>
              <MapPin size={20} color="#16a34a" />
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#111827' }}>Bottom Section Settings</h3>
                <span style={{ fontSize: 12, color: '#6b7280' }}>Configure contact numbers and details printed at bottom</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Show Name at Bottom */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Restaurant Name at Bottom</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>Print restaurant name above contact lines</div>
                </div>
                <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                  <input
                    type="checkbox"
                    checked={settings.show_name_bottom}
                    onChange={e => handleChange('show_name_bottom', e.target.checked)}
                    style={{ opacity: 0, width: 0, height: 0 }}
                  />
                  <span style={{
                    position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: settings.show_name_bottom ? '#2563eb' : '#ccc',
                    borderRadius: 24, transition: '.3s'
                  }}>
                    <span style={{
                      position: 'absolute', height: 18, width: 18, left: settings.show_name_bottom ? 23 : 3, bottom: 3,
                      backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                    }} />
                  </span>
                </label>
              </div>

              {/* Show Address at Bottom */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Restaurant Address at Bottom</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>Repeat location info in footer</div>
                </div>
                <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                  <input
                    type="checkbox"
                    checked={settings.show_address_bottom}
                    onChange={e => handleChange('show_address_bottom', e.target.checked)}
                    style={{ opacity: 0, width: 0, height: 0 }}
                  />
                  <span style={{
                    position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: settings.show_address_bottom ? '#2563eb' : '#ccc',
                    borderRadius: 24, transition: '.3s'
                  }}>
                    <span style={{
                      position: 'absolute', height: 18, width: 18, left: settings.show_address_bottom ? 23 : 3, bottom: 3,
                      backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                    }} />
                  </span>
                </label>
              </div>

              {/* Show Contact Number */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Restaurant Contact Number</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>Primary delivery & order numbers</div>
                  </div>
                  <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                    <input
                      type="checkbox"
                      checked={settings.show_contact_number}
                      onChange={e => handleChange('show_contact_number', e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: settings.show_contact_number ? '#2563eb' : '#ccc',
                      borderRadius: 24, transition: '.3s'
                    }}>
                      <span style={{
                        position: 'absolute', height: 18, width: 18, left: settings.show_contact_number ? 23 : 3, bottom: 3,
                        backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                      }} />
                    </span>
                  </label>
                </div>
                {settings.show_contact_number && (
                  <input
                    type="text"
                    value={settings.restaurant_phone}
                    onChange={e => handleChange('restaurant_phone', e.target.value)}
                    placeholder="0306-7086964 / 0306-4446961"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                  />
                )}
              </div>

              {/* Show Additional Contact Information */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Additional Contact Info</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>Secondary mobile / WhatsApp line</div>
                  </div>
                  <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                    <input
                      type="checkbox"
                      checked={settings.show_additional_contact}
                      onChange={e => handleChange('show_additional_contact', e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: settings.show_additional_contact ? '#2563eb' : '#ccc',
                      borderRadius: 24, transition: '.3s'
                    }}>
                      <span style={{
                        position: 'absolute', height: 18, width: 18, left: settings.show_additional_contact ? 23 : 3, bottom: 3,
                        backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                      }} />
                    </span>
                  </label>
                </div>
                {settings.show_additional_contact && (
                  <input
                    type="text"
                    value={settings.additional_contact}
                    onChange={e => handleChange('additional_contact', e.target.value)}
                    placeholder="Additional phone / WhatsApp (e.g. 0329-4265308)"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* 4. COMPANY BRANDING SETTINGS (DEVELOPER RESTRICTED) */}
          {isDeveloper ? (
            <div style={{ background: '#fff', borderRadius: 12, border: '2px solid #93c5fd', padding: '20px 22px', boxShadow: '0 2px 8px rgba(37,99,235,0.08)', position: 'relative' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, borderBottom: '1px solid #e0e7ff', paddingBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ShieldCheck size={22} color="#2563eb" />
                  <div>
                    <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#1e3a8a' }}>Company Branding Settings</h3>
                    <span style={{ fontSize: 12, color: '#4338ca', fontWeight: 600 }}>Restricted Section — Admin & Developer Only</span>
                  </div>
                </div>
                <span style={{ fontSize: 11, background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: 6, padding: '2px 8px', fontWeight: 700 }}>
                  ADMIN ACCESS
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* Show Company Website */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Company Website</div>
                      <div style={{ fontSize: 12, color: '#6b7280' }}>Display official developer/company site in footer</div>
                    </div>
                    <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                      <input
                        type="checkbox"
                        checked={settings.show_company_website}
                        onChange={e => handleChange('show_company_website', e.target.checked)}
                        style={{ opacity: 0, width: 0, height: 0 }}
                      />
                      <span style={{
                        position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                        backgroundColor: settings.show_company_website ? '#2563eb' : '#ccc',
                        borderRadius: 24, transition: '.3s'
                      }}>
                        <span style={{
                          position: 'absolute', height: 18, width: 18, left: settings.show_company_website ? 23 : 3, bottom: 3,
                          backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                        }} />
                      </span>
                    </label>
                  </div>
                  {settings.show_company_website && (
                    <input
                      type="text"
                      value={settings.company_website}
                      onChange={e => handleChange('company_website', e.target.value)}
                      placeholder="aziboptic.com"
                      style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                    />
                  )}
                </div>

                {/* Show Company Contact Number */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14, color: '#1f2937' }}>Show Company Contact Number</div>
                      <div style={{ fontSize: 12, color: '#6b7280' }}>Display technical support phone line</div>
                    </div>
                    <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                      <input
                        type="checkbox"
                        checked={settings.show_company_phone}
                        onChange={e => handleChange('show_company_phone', e.target.checked)}
                        style={{ opacity: 0, width: 0, height: 0 }}
                      />
                      <span style={{
                        position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                        backgroundColor: settings.show_company_phone ? '#2563eb' : '#ccc',
                        borderRadius: 24, transition: '.3s'
                      }}>
                        <span style={{
                          position: 'absolute', height: 18, width: 18, left: settings.show_company_phone ? 23 : 3, bottom: 3,
                          backgroundColor: 'white', borderRadius: '50%', transition: '.3s'
                        }} />
                      </span>
                    </label>
                  </div>
                  {settings.show_company_phone && (
                    <input
                      type="text"
                      value={settings.company_phone}
                      onChange={e => handleChange('company_phone', e.target.value)}
                      placeholder="e.g. 0300-1234567"
                      style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, marginTop: 4 }}
                    />
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12 }}>
              <AlertCircle size={20} color="#dc2626" />
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, color: '#991b1b' }}>Company Branding Restricted</div>
                <div style={{ fontSize: 12, color: '#b91c1c' }}>Only administrators can view and customize developer branding details.</div>
              </div>
            </div>
          )}

        </div>

        {/* Live Thermal Slip Preview Column */}
        <div style={{ position: 'sticky', top: 20 }}>
          <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e5e7eb', padding: '16px 20px', boxShadow: '0 4px 12px rgba(0,0,0,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, borderBottom: '1px solid #f3f4f6', paddingBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Eye size={18} color="#2563eb" />
                <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0, color: '#111827' }}>Live Thermal Slip Preview</h3>
              </div>
              <span style={{ fontSize: 11, background: '#f3f4f6', color: '#4b5563', padding: '2px 8px', borderRadius: 6, fontWeight: 600 }}>80mm Thermal</span>
            </div>

            {/* Paper Preview */}
            <div style={{
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: 8,
              padding: '14px 12px',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, Tahoma, sans-serif',
              fontSize: 12,
              fontWeight: 400,
              lineHeight: 1.35,
              color: '#000',
              boxShadow: '0 2px 8px rgba(0,0,0,0.06)'
            }}>
              {/* Header */}
              <div style={{ textAlign: 'center' }}>
                {settings.show_logo && (
                  <div style={{ marginBottom: 4 }}>
                    <img
                      src={BRAND_LOGO}
                      alt="Logo"
                      style={{ maxHeight: 65, maxWidth: '50%', objectFit: 'contain', margin: '0 auto', display: 'block' }}
                    />
                  </div>
                )}
                {settings.show_name_top && (
                  <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 0.5, marginBottom: 2, textTransform: 'uppercase' }}>
                    {settings.restaurant_name || 'Saucy Bite'}
                  </div>
                )}
                {settings.show_tagline && settings.restaurant_tagline && (
                  <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 }}>
                    {settings.restaurant_tagline}
                  </div>
                )}
                {settings.show_opening_time && settings.opening_time && (
                  <div style={{ fontSize: 11, fontWeight: 400, color: '#000', fontWeight: 500, marginBottom: 2 }}>Open: {settings.opening_time}</div>
                )}
                {settings.show_address_top && settings.restaurant_address && (
                  <div style={{ fontSize: 11, fontWeight: 400, color: '#000', fontWeight: 500, marginBottom: 4 }}>{settings.restaurant_address}</div>
                )}

                <div style={{ fontSize: 16, fontWeight: 700, margin: '6px 0 2px', letterSpacing: 0.5 }}>Order #1024</div>
                <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 2 }}>Table: Table 01</div>
                <div style={{ fontSize: 11, fontWeight: 400, color: '#000', fontWeight: 500, marginBottom: 2 }}>21/11/2026 11:20 PM</div>
                <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>DINE-IN</div>
              </div>

              {/* Customer Info (Conditional Demo) */}
              <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
              <div style={{ fontSize: 11, lineHeight: 1.4, textAlign: 'left' }}>
                <div style={{ margin: '1px 0' }}>
                  <strong style={{ fontWeight: 600, color: '#000', marginRight: 4 }}>Customer:</strong>
                  <span style={{ fontWeight: 400 }}>Ahmad Raza</span>
                </div>
                <div style={{ margin: '1px 0' }}>
                  <strong style={{ fontWeight: 600, color: '#000', marginRight: 4 }}>Phone:</strong>
                  <span style={{ fontWeight: 400 }}>0300-1234567</span>
                </div>
                <div style={{ margin: '1px 0' }}>
                  <strong style={{ fontWeight: 600, color: '#000', marginRight: 4 }}>Order Taker:</strong>
                  <span style={{ fontWeight: 400 }}>uzair</span>
                </div>
              </div>

              {/* Items */}
              <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, fontWeight: 700, padding: '2px 0', borderBottom: '1px dotted #000', textTransform: 'uppercase' }}>
                <span style={{ flex: '1 1 auto' }}>Item</span>
                <span style={{ width: 32, textAlign: 'center', flex: '0 0 32px' }}>QTY</span>
                <span style={{ width: 68, textAlign: 'right', flex: '0 0 68px' }}>Amount</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2.5px 0', fontSize: 12 }}>
                <span style={{ flex: '1 1 auto', paddingRight: 6, fontWeight: 400 }}>1. Special Pizza Large</span>
                <span style={{ width: 26, textAlign: 'center', flex: '0 0 26px', fontWeight: 600 }}>1</span>
                <span style={{ width: 62, textAlign: 'right', flex: '0 0 62px', fontWeight: 500 }}>{CURRENCY}1400.00</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2.5px 0', fontSize: 12 }}>
                <span style={{ flex: '1 1 auto', paddingRight: 6, fontWeight: 400 }}>2. Zinger Burger</span>
                <span style={{ width: 26, textAlign: 'center', flex: '0 0 26px', fontWeight: 600 }}>2</span>
                <span style={{ width: 62, textAlign: 'right', flex: '0 0 62px', fontWeight: 500 }}>{CURRENCY}760.00</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2.5px 0', fontSize: 12 }}>
                <span style={{ flex: '1 1 auto', paddingRight: 6, fontWeight: 400 }}>3. 1.5 Litre Drink</span>
                <span style={{ width: 26, textAlign: 'center', flex: '0 0 26px', fontWeight: 600 }}>1</span>
                <span style={{ width: 62, textAlign: 'right', flex: '0 0 62px', fontWeight: 500 }}>{CURRENCY}220.00</span>
              </div>

              {/* Totals */}
              <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', fontSize: 12, fontWeight: 400 }}>
                <span>Total Items</span><span style={{ fontWeight: 600 }}>4</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', fontSize: 12, fontWeight: 400 }}>
                <span>Subtotal</span><span style={{ fontWeight: 600 }}>{CURRENCY}2380.00</span>
              </div>
              <div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                fontSize: 15, fontWeight: 700,
                borderTop: '1px solid #000', borderBottom: '1px dotted #000',
                padding: '4px 0', margin: '4px 0'
              }}>
                <span>TOTAL</span><span style={{ fontWeight: 700, fontSize: 15 }}>{CURRENCY}2380.00</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', fontSize: 12, fontWeight: 400 }}>
                <span>Payment</span><span style={{ fontWeight: 600 }}>Cash</span>
              </div>

              {/* Footer */}
              <div style={{ borderTop: '1px dashed #000', margin: '6px 0' }} />
              <div style={{ textAlign: 'center', fontSize: 11, fontWeight: 400, color: '#000', fontWeight: 500, lineHeight: 1.4 }}>
                <div>Thank you for your order!</div>
                <div>Come back soon 🍕</div>

                {settings.show_name_bottom && settings.restaurant_name && (
                  <div style={{ marginTop: 4, fontWeight: 700, color: '#000' }}>{settings.restaurant_name}</div>
                )}
                {settings.show_address_bottom && settings.restaurant_address && (
                  <div>{settings.restaurant_address}</div>
                )}
                {settings.show_contact_number && settings.restaurant_phone && (
                  <div>Tel: {settings.restaurant_phone}</div>
                )}
                {settings.show_additional_contact && settings.additional_contact && (
                  <div>Mobile: {settings.additional_contact}</div>
                )}

                {((settings.show_company_website && settings.company_website) || (settings.show_company_phone && settings.company_phone)) && (
                  <div style={{ marginTop: 8, paddingTop: 5, borderTop: '1px dashed #000', fontSize: 9.5, color: '#000', whiteSpace: 'nowrap' }}>
                    Software by {[
                      settings.show_company_website && settings.company_website ? settings.company_website : '',
                      settings.show_company_phone && settings.company_phone ? settings.company_phone : ''
                    ].filter(Boolean).join(' / ')}
                  </div>
                )}
              </div>
            </div>

            {isDeveloper && (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                style={{
                  width: '100%',
                  marginTop: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '10px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#2563eb',
                  color: '#fff',
                  fontWeight: 600,
                  fontSize: 14,
                  cursor: saving ? 'not-allowed' : 'pointer'
                }}
              >
                {saving ? <RefreshCw size={16} className="spin" /> : <Save size={16} />}
                {saving ? 'Saving...' : 'Save Settings'}
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  )
}
