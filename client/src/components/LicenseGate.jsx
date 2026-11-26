import { useState, useEffect } from 'react'
import { ShieldAlert, KeyRound, RefreshCw, Wifi } from 'lucide-react'
import toast from 'react-hot-toast'

export default function LicenseGate({ children }) {
  const isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron)
  const [status, setStatus] = useState(null)
  const [licenseKey, setLicenseKey] = useState('')
  const [busy, setBusy] = useState(false)

  const checkLicense = async () => {
    if (!isElectron) return
    try {
      const res = await window.electronAPI.getLicenseStatus()
      setStatus(res)
    } catch (err) {
      console.error('License check error:', err)
    }
  }

  useEffect(() => {
    if (isElectron) {
      checkLicense()
    }
  }, [isElectron])

  if (!isElectron) return children
  if (!status) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif' }}>
        Verifying Desktop License...
      </div>
    )
  }

  if (status.valid) return children

  const handleActivate = async (e) => {
    e.preventDefault()
    if (!licenseKey.trim()) return toast.error('Please enter your license key')
    setBusy(true)
    try {
      const res = await window.electronAPI.activateLicense({ licenseKey: licenseKey.trim() })
      if (res.success) {
        toast.success('License activated!')
        setStatus(res.status)
      } else {
        toast.error(res.error || 'Activation failed')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyOnline = async () => {
    setBusy(true)
    try {
      const res = await window.electronAPI.verifyLicense()
      if (res.success) {
        toast.success('License verified online!')
        setStatus(res.status)
      } else {
        toast.error(res.error || 'Online verification failed')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: 20 }}>
      <div style={{ maxWidth: 460, width: '100%', background: '#fff', borderRadius: 14, padding: 28, boxShadow: '0 10px 30px rgba(0,0,0,0.08)', border: '1px solid #e2e8f0', textAlign: 'center' }}>
        <ShieldAlert size={54} color="#dc2626" style={{ marginBottom: 12 }} />
        <h2 style={{ margin: '0 0 6px 0', color: '#0f172a', fontSize: 22 }}>License Verification Required</h2>
        <p style={{ color: '#64748b', fontSize: 13.5, margin: '0 0 16px 0', lineHeight: 1.5 }}>
          {status.message || 'Your license has expired or offline grace period was exceeded. Connect to the internet to renew or verify.'}
        </p>

        <div style={{ background: '#f1f5f9', padding: '10px 12px', borderRadius: 8, fontSize: 12, color: '#334155', marginBottom: 18, textAlign: 'left' }}>
          <div><strong>Machine ID:</strong> <code style={{ userSelect: 'all' }}>{status.machineId}</code></div>
          <div><strong>Status:</strong> {status.reason}</div>
          {status.expiresAt && <div><strong>Expired:</strong> {new Date(status.expiresAt).toLocaleDateString()}</div>}
        </div>

        <form onSubmit={handleActivate} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            type="text"
            className="form-control"
            placeholder="Enter License / Renewal Key"
            value={licenseKey}
            onChange={e => setLicenseKey(e.target.value)}
            style={{ textAlign: 'center', letterSpacing: 1 }}
          />
          <button type="submit" className="btn btn-primary" disabled={busy} style={{ justifyContent: 'center' }}>
            <KeyRound size={16} /> {busy ? 'Activating...' : 'Activate License'}
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleVerifyOnline} style={{ justifyContent: 'center' }}>
            <Wifi size={16} /> <RefreshCw size={14} /> Verify Online
          </button>
        </form>
      </div>
    </div>
  )
}
