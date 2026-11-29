import { useState, useEffect, useCallback } from 'react'
import axios from '../api'
import toast from 'react-hot-toast'
import { Smartphone, QrCode, RefreshCw, ShieldOff, Wifi, Copy, Check, RotateCcw, Power } from 'lucide-react'

export default function MobileAccessPanel() {
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [config, setConfig] = useState({
    enabled: false,
    staticHostOverride: '',
    mdnsHost: '',
    lanIps: [],
    port: 5000,
    hasActiveToken: false,
    tokenExpiresAt: null,
    devices: []
  })
  const [qrData, setQrData] = useState(null) // { qrDataUrl, pairingUrl, expiresAt }
  const [staticHostInput, setStaticHostInput] = useState('')
  const [copied, setCopied] = useState(false)

  const loadConfig = useCallback(async () => {
    try {
      const res = await axios.get('/api/mobile-access/config')
      if (res.data?.success) {
        setConfig(res.data)
        setStaticHostInput(res.data.staticHostOverride || '')
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to load Mobile Access settings')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadConfig()
  }, [loadConfig])

  const handleToggle = async () => {
    setBusy('toggle')
    const next = !config.enabled
    try {
      await axios.post('/api/mobile-access/toggle', { enabled: next })
      toast.success(next ? 'Mobile Access enabled on local Wi-Fi!' : 'Mobile Access disabled.')
      await loadConfig()
      if (next && !qrData) {
        await handleRegenerateQr(true)
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to update Mobile Access')
    } finally {
      setBusy('')
    }
  }

  const handleRegenerateQr = async (silent = false) => {
    setBusy('qr')
    try {
      const res = await axios.post('/api/mobile-access/regenerate-qr')
      if (res.data?.success) {
        setQrData(res.data)
        if (!silent) toast.success('New pairing QR code generated (valid 24 hours).')
        await loadConfig()
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to generate QR code')
    } finally {
      setBusy('')
    }
  }

  const handleRevokeQr = async () => {
    setBusy('revoke-qr')
    try {
      await axios.post('/api/mobile-access/revoke-qr')
      setQrData(null)
      toast.success('Active QR pairing tokens revoked.')
      await loadConfig()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to revoke QR')
    } finally {
      setBusy('')
    }
  }

  const handleSaveStaticHost = async (e) => {
    e.preventDefault()
    setBusy('host')
    try {
      await axios.post('/api/mobile-access/static-host', { staticHostOverride: staticHostInput.trim() })
      toast.success('Preferred LAN host saved!')
      await loadConfig()
      if (qrData) await handleRegenerateQr(true)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save host')
    } finally {
      setBusy('')
    }
  }

  const handleDeviceAction = async (id, action) => {
    setBusy(`dev-${id}`)
    try {
      await axios.post(`/api/mobile-access/devices/${id}/${action}`)
      toast.success(
        action === 'revoke' ? 'Device access revoked.' :
        action === 'disconnect' ? 'Device marked disconnected.' :
        'Device re-enabled for pairing.'
      )
      await loadConfig()
    } catch (err) {
      toast.error(err?.response?.data?.error || `Failed to ${action} device`)
    } finally {
      setBusy('')
    }
  }

  const copyPairingUrl = () => {
    if (!qrData?.pairingUrl) return
    navigator.clipboard?.writeText(qrData.pairingUrl)
    setCopied(true)
    toast.success('Pairing URL copied!')
    setTimeout(() => setCopied(false), 2000)
  }

  if (loading) {
    return <div className="settings-card fade-in" style={{ padding: 24 }}>Loading Mobile Device Access settings...</div>
  }

  return (
    <div className="settings-card fade-in" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Smartphone size={20} /> Mobile Device Access (Local Wi-Fi / LAN)
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Allow authorized mobile phones on the same Wi-Fi/Ethernet to pair with this Desktop POS without internet or Neon.
          </p>
        </div>
        <button
          type="button"
          className={`btn btn-sm ${config.enabled ? 'btn-success' : 'btn-secondary'}`}
          disabled={busy === 'toggle'}
          onClick={handleToggle}
        >
          <Power size={14} /> Enable Mobile Access: {config.enabled ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* Network Address & mDNS Info */}
      <div style={{ background: 'var(--surface-2, #f8fafc)', padding: 14, borderRadius: 10, border: '1px solid #e2e8f0' }}>
        <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <Wifi size={15} /> Desktop Local Network Address
        </div>
        <div style={{ fontSize: 12, color: '#475569', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div>mDNS Local Hostname: <code>http://{config.mdnsHost}:{config.port}/mobile</code></div>
          <div>
            Detected LAN IP(s):{' '}
            {config.lanIps?.length
              ? config.lanIps.map(ip => <code key={ip} style={{ marginRight: 8 }}>{ip}:{config.port}</code>)
              : <span>No active LAN IPv4 detected</span>}
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
            Tip: For best stability, configure a DHCP reservation in your router for this PC&apos;s MAC address or enter a static LAN IP below. Paired phones also auto-recover via mDNS (<code>{config.mdnsHost}</code>).
          </div>
        </div>
        <form onSubmit={handleSaveStaticHost} style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            className="form-control"
            placeholder="Optional static IP or hostname (e.g. 192.168.1.50)"
            value={staticHostInput}
            onChange={e => setStaticHostInput(e.target.value)}
            style={{ maxWidth: 320, fontSize: 12.5 }}
          />
          <button type="submit" className="btn btn-xs btn-secondary" disabled={busy === 'host'}>
            {busy === 'host' ? 'Saving...' : 'Save Preferred Host'}
          </button>
        </form>
      </div>

      {/* Admin-Only QR Code Section */}
      {config.enabled && (
        <div style={{ background: '#fff', padding: 16, borderRadius: 10, border: '1px solid #cbd5e1', display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ minWidth: 200, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            {qrData?.qrDataUrl ? (
              <img
                src={qrData.qrDataUrl}
                alt="Mobile Pairing QR Code"
                style={{ width: 200, height: 200, borderRadius: 10, border: '1px solid #e2e8f0', padding: 6, background: '#fff' }}
              />
            ) : (
              <div style={{ width: 200, height: 200, borderRadius: 10, border: '2px dashed #cbd5e1', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 12, textAlign: 'center', padding: 12 }}>
                <QrCode size={36} style={{ marginBottom: 8, opacity: 0.5 }} />
                Click &quot;Generate QR Code&quot; to pair a mobile device
              </div>
            )}
          </div>

          <div style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>One-Time Mobile Pairing QR Code (Admin Only)</div>
            <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
              Scan this QR code with an Android or iPhone camera on the same Wi-Fi network. It opens the mobile POS, securely pairs the phone once (no DB secrets in QR), and prompts the staff member to log in with their own POS credentials.
            </p>
            {qrData?.pairingUrl && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f8fafc', padding: '6px 10px', borderRadius: 6, border: '1px solid #e2e8f0', fontSize: 11.5 }}>
                <code style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{qrData.pairingUrl}</code>
                <button type="button" className="btn btn-xs btn-secondary" onClick={copyPairingUrl}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy === 'qr'} onClick={() => handleRegenerateQr(false)}>
                <RefreshCw size={14} className={busy === 'qr' ? 'spin' : ''} /> {qrData ? 'Regenerate QR Code' : 'Generate QR Code'}
              </button>
              {config.hasActiveToken && (
                <button type="button" className="btn btn-sm btn-secondary" disabled={busy === 'revoke-qr'} onClick={handleRevokeQr}>
                  <ShieldOff size={14} /> Revoke QR Token
                </button>
              )}
            </div>
            {config.tokenExpiresAt && (
              <div style={{ fontSize: 11, color: '#64748b' }}>
                Active pairing token expires: {new Date(config.tokenExpiresAt).toLocaleString()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Connected / Paired Devices Management Table */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
            Paired &amp; Connected Mobile Devices ({config.devices?.length || 0})
          </h3>
          <button type="button" className="btn btn-xs btn-secondary" onClick={loadConfig}>
            <RefreshCw size={12} /> Refresh Devices
          </button>
        </div>

        <div className="table-wrap" style={{ border: '1px solid #e2e8f0', borderRadius: 10 }}>
          <table>
            <thead>
              <tr>
                <th>Device</th>
                <th>Assigned User</th>
                <th>Role</th>
                <th>Local IP</th>
                <th>Connection</th>
                <th>Pairing</th>
                <th>Last Active</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(!config.devices || config.devices.length === 0) ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>
                    No mobile devices paired yet. Enable Mobile Access and scan the QR code from a phone.
                  </td>
                </tr>
              ) : (
                config.devices.map(dev => {
                  const isRecentlyActive = dev.is_connected && dev.last_active_at && (Date.now() - new Date(dev.last_active_at).getTime() < 120000)
                  return (
                    <tr key={dev.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{dev.device_name}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{dev.device_type}</div>
                      </td>
                      <td>{dev.assigned_username || 'Pending Login'}</td>
                      <td>{dev.assigned_role ? <span className="badge badge-info">{dev.assigned_role}</span> : '—'}</td>
                      <td><code>{dev.ip_address || '—'}</code></td>
                      <td>
                        <span className={`badge ${isRecentlyActive ? 'badge-success' : 'badge-warning'}`}>
                          {isRecentlyActive ? 'Connected' : 'Idle / Offline'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${dev.status === 'paired' ? 'badge-success' : 'badge-danger'}`}>
                          {dev.status === 'paired' ? 'Paired' : 'Revoked'}
                        </span>
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        {dev.last_active_at ? new Date(dev.last_active_at).toLocaleString() : '—'}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {dev.status === 'paired' ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-xs btn-secondary"
                                disabled={busy === `dev-${dev.id}`}
                                onClick={() => handleDeviceAction(dev.id, 'disconnect')}
                              >
                                Disconnect
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-danger"
                                disabled={busy === `dev-${dev.id}`}
                                onClick={() => handleDeviceAction(dev.id, 'revoke')}
                              >
                                Revoke
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              disabled={busy === `dev-${dev.id}`}
                              onClick={() => handleDeviceAction(dev.id, 'repair')}
                            >
                              <RotateCcw size={12} /> Re-Pair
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
    </div>
  )
}
