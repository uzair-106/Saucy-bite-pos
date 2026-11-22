import { useState, useEffect } from 'react'
import { Printer, Wifi, Usb, CheckCircle2, RefreshCw, Save, AlertCircle } from 'lucide-react'
import toast from 'react-hot-toast'
import axios from 'axios'
import { useAuth } from '../contexts/AuthContext'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'

export const DEFAULT_PRINTER_SETTINGS = {
  printer_type: 'usb', // 'usb' or 'network'
  printer_ip: '',
  printer_port: 9100
}

export default function PrinterSettingsCard() {
  const { getToken } = useAuth()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [printerSettings, setPrinterSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('printer_settings')
      return saved ? { ...DEFAULT_PRINTER_SETTINGS, ...JSON.parse(saved) } : DEFAULT_PRINTER_SETTINGS
    } catch {
      return DEFAULT_PRINTER_SETTINGS
    }
  })

  useEffect(() => {
    const fetchSettings = async () => {
      setLoading(true)
      try {
        const res = await axios.get(`${API}/api/settings/printer_settings`)
        if (res.data?.success && res.data?.value) {
          const merged = { ...DEFAULT_PRINTER_SETTINGS, ...res.data.value }
          setPrinterSettings(merged)
          localStorage.setItem('printer_settings', JSON.stringify(merged))
        }
      } catch (err) {
        console.error('Error fetching printer settings:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchSettings()
  }, [])

  const handleSave = async (e) => {
    if (e) e.preventDefault()
    if (printerSettings.printer_type === 'network' && !printerSettings.printer_ip.trim()) {
      toast.error('Please enter a valid Thermal Printer IP Address')
      return
    }

    setSaving(true)
    try {
      await axios.post(`${API}/api/settings/printer_settings`, printerSettings, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      localStorage.setItem('printer_settings', JSON.stringify(printerSettings))
      toast.success('Printer settings saved successfully!')
    } catch (err) {
      console.error('Error saving printer settings:', err)
      localStorage.setItem('printer_settings', JSON.stringify(printerSettings))
      toast.success('Printer settings saved locally!')
    } finally {
      setSaving(false)
    }
  }

  const handleTestNetworkPrinter = async () => {
    if (!printerSettings.printer_ip.trim()) {
      toast.error('Please enter a Thermal Printer IP Address to test')
      return
    }

    setTesting(true)
    try {
      const res = await axios.post(`${API}/api/settings/print/network`, {
        ip: printerSettings.printer_ip.trim(),
        port: Number(printerSettings.printer_port) || 9100,
        text: `\n================================\n   SAUCY BITE - TEST PRINT\n================================\nPrinter IP: ${printerSettings.printer_ip}\nStatus: ONLINE & CONNECTED\nTime: ${new Date().toLocaleString()}\n================================\n`
      }, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      if (res.data?.success) {
        toast.success(`Success! Connected to ${printerSettings.printer_ip}`)
      }
    } catch (err) {
      toast.error(err.response?.data?.error || `Could not connect to ${printerSettings.printer_ip}`)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="settings-card fade-in">
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(37, 99, 235, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
            <Printer size={20} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Printer Settings</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary, #6b7280)' }}>
              Configure customer slip receipt printer mode
            </p>
          </div>
        </div>
      </div>

      <div style={{ padding: '20px 24px' }}>
        <div style={{ marginBottom: 20 }}>
          <label style={{ display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--text-main, #111827)', marginBottom: 12 }}>
            Select Printer Type
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
            {/* 1. USB Printer (Default) */}
            <div 
              onClick={() => setPrinterSettings(prev => ({ ...prev, printer_type: 'usb' }))}
              style={{
                border: printerSettings.printer_type === 'usb' ? '2px solid #2563eb' : '1px solid #e5e7eb',
                background: printerSettings.printer_type === 'usb' ? '#eff6ff' : '#ffffff',
                borderRadius: 12,
                padding: '16px 18px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 14,
                transition: 'all 0.2s',
                boxShadow: printerSettings.printer_type === 'usb' ? '0 2px 8px rgba(37,99,235,0.1)' : 'none'
              }}
            >
              <div style={{
                width: 36, height: 36, borderRadius: 8,
                background: printerSettings.printer_type === 'usb' ? '#2563eb' : '#f3f4f6',
                color: printerSettings.printer_type === 'usb' ? '#fff' : '#6b7280',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
              }}>
                <Usb size={20} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontWeight: 700, fontSize: 15, color: '#111827' }}>USB Printer</span>
                  <span style={{ fontSize: 11, background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: 6, fontWeight: 600 }}>Default</span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: '#4b5563', lineHeight: 1.4 }}>
                  Direct printing via USB thermal receipt printer or system print dialog.
                </p>
              </div>
            </div>

            {/* 2. Thermal Network Printer */}
            <div 
              onClick={() => setPrinterSettings(prev => ({ ...prev, printer_type: 'network' }))}
              style={{
                border: printerSettings.printer_type === 'network' ? '2px solid #2563eb' : '1px solid #e5e7eb',
                background: printerSettings.printer_type === 'network' ? '#eff6ff' : '#ffffff',
                borderRadius: 12,
                padding: '16px 18px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 14,
                transition: 'all 0.2s',
                boxShadow: printerSettings.printer_type === 'network' ? '0 2px 8px rgba(37,99,235,0.1)' : 'none'
              }}
            >
              <div style={{
                width: 36, height: 36, borderRadius: 8,
                background: printerSettings.printer_type === 'network' ? '#2563eb' : '#f3f4f6',
                color: printerSettings.printer_type === 'network' ? '#fff' : '#6b7280',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
              }}>
                <Wifi size={20} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontWeight: 700, fontSize: 15, color: '#111827' }}>Thermal Network Printer</span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: '#4b5563', lineHeight: 1.4 }}>
                  Direct network printing over local Wi-Fi / Ethernet LAN via Printer IP.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* IP Address and Network configuration (only visible when Thermal Network Printer is selected) */}
        {printerSettings.printer_type === 'network' && (
          <div style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            padding: '18px 20px',
            marginBottom: 20
          }}>
            <h4 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
              Thermal Network Printer Configuration
            </h4>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                  Thermal Printer IP Address <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input 
                  type="text" 
                  value={printerSettings.printer_ip} 
                  onChange={e => setPrinterSettings(prev => ({ ...prev, printer_ip: e.target.value }))}
                  placeholder="e.g. 192.168.1.100"
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                  Port (Default: 9100)
                </label>
                <input 
                  type="number" 
                  value={printerSettings.printer_port || 9100} 
                  onChange={e => setPrinterSettings(prev => ({ ...prev, printer_port: Number(e.target.value) }))}
                  placeholder="9100"
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748b' }}>
                <AlertCircle size={15} color="#0284c7" />
                <span>Ensure thermal printer is connected to same Wi-Fi / Router network.</span>
              </div>

              <button
                type="button"
                onClick={handleTestNetworkPrinter}
                disabled={testing}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#1e293b',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: testing ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6
                }}
              >
                {testing ? <RefreshCw size={14} className="spin" /> : <Printer size={14} />}
                {testing ? 'Testing...' : 'Test Printer Connection'}
              </button>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, borderTop: '1px solid #f1f5f9', paddingTop: 16 }}>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 22px',
              borderRadius: 8,
              border: 'none',
              background: '#2563eb',
              color: '#fff',
              fontWeight: 600,
              fontSize: 14,
              cursor: saving ? 'not-allowed' : 'pointer',
              boxShadow: '0 2px 6px rgba(37, 99, 235, 0.2)'
            }}
          >
            {saving ? <RefreshCw size={16} className="spin" /> : <Save size={16} />}
            {saving ? 'Saving...' : 'Save Printer Settings'}
          </button>
        </div>
      </div>
    </div>
  )
}
