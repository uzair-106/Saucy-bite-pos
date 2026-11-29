import { useState, useEffect } from 'react'
import axios from '../api'
import toast from 'react-hot-toast'
import { RefreshCw, Database, ShieldCheck, Download, HardDrive, Pause, Play, Terminal } from 'lucide-react'

export default function DeveloperDesktopPanel() {
  const isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron)
  const [status, setStatus] = useState(null)
  const [licenseStatus, setLicenseStatus] = useState(null)
  const [appVersion, setAppVersion] = useState('Web / 1.0.0')
  const [updateInfo, setUpdateInfo] = useState(null)
  const [backups, setBackups] = useState([])
  const [busy, setBusy] = useState('')
  const [editingDbUrls, setEditingDbUrls] = useState(false)
  const [dbUrlForm, setDbUrlForm] = useState({ localUrl: '', neonUrl: '' })
  const [confirmOp, setConfirmOp] = useState(null) // { type: 'pull' | 'push' | 'sync', title, message }
  const [syncReport, setSyncReport] = useState(null)
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false)

  const loadAll = async () => {
    try {
      const [stRes, bkpRes] = await Promise.all([
        axios.get('/api/desktop/status'),
        axios.get('/api/desktop/backups').catch(() => ({ data: [] }))
      ])
      setStatus(stRes.data)
      setBackups(Array.isArray(bkpRes.data) ? bkpRes.data : [])
    } catch (err) {
      console.warn('Desktop status load error:', err.message)
    }

    if (isElectron) {
      window.electronAPI.getLicenseStatus().then(setLicenseStatus).catch(() => {})
      window.electronAPI.getAppVersion().then(v => setAppVersion(`v${v}`)).catch(() => {})
    }
  }

  useEffect(() => {
    loadAll()
    if (!isElectron) return
    window.electronAPI.getUpdateStatus?.().then((initial) => {
      if (initial && initial.state && initial.state !== 'idle') {
        setUpdateInfo(initial)
      }
    }).catch(() => {})
    const unsub = window.electronAPI.onUpdateStatus((info) => {
      setUpdateInfo(info)
      if (info?.state === 'installing') {
        setIsInstallingUpdate(true)
      } else if (info?.state === 'error' || info?.state === 'installed' || info?.state === 'downloaded') {
        if (info?.state !== 'downloaded') setIsInstallingUpdate(false)
      }
      if (info?.state === 'up-to-date') {
        toast.success(`You are on the latest version (${info.version ? 'v' + info.version : appVersion})!`, { id: 'updater-toast' })
      } else if (info?.state === 'available') {
        toast.success(`Update Available: v${info.version}`, { id: 'updater-toast' })
      } else if (info?.state === 'downloaded') {
        toast.success(`Update v${info.version} is ready to install!`, { id: 'updater-toast' })
      } else if (info?.state === 'installed') {
        toast.success(`Successfully updated to v${info.version}!`, { id: 'updater-toast' })
      } else if (info?.state === 'error' && info.error) {
        toast.error(info.error, { id: 'updater-toast' })
      }
    })
    return () => { if (typeof unsub === 'function') unsub() }
  }, [])

  const handleSyncConfig = async (patch) => {
    setBusy('sync-cfg')
    try {
      await axios.post('/api/desktop/sync-config', patch)
      toast.success('Sync settings updated')
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to update sync config')
    } finally {
      setBusy('')
    }
  }

  const handleSyncNow = async () => {
    setBusy('sync-now')
    try {
      const res = await axios.post('/api/desktop/sync-now')
      if (res.data?.success) {
        toast.success(`Synced ${res.data.syncedCount || 0} record(s) between Local & Neon!`)
      } else {
        toast.error(res.data?.error || res.data?.reason || 'Sync did not complete')
      }
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Sync failed')
    } finally {
      setBusy('')
    }
  }

  const handlePushToCloud = async () => {
    setBusy('push-cloud')
    try {
      const res = await axios.post('/api/desktop/push-to-cloud')
      if (res.data?.success) {
        setSyncReport(res.data)
        toast.success(`Pushed ${res.data.pushedCount || 0} record(s) from Local to Neon!`)
      } else {
        toast.error(res.data?.error || res.data?.reason || 'Push did not complete')
      }
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Push to Neon failed')
    } finally {
      setBusy('')
    }
  }

  const handlePullFromCloud = async () => {
    setBusy('pull-cloud')
    try {
      const res = await axios.post('/api/desktop/pull-from-cloud')
      if (res.data?.success) {
        setSyncReport(res.data)
        toast.success(`Pulled ${res.data.pulledCount || 0} record(s) from Neon to Local!`)
      } else {
        toast.error(res.data?.error || res.data?.reason || 'Pull did not complete')
      }
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Pull from Neon failed')
    } finally {
      setBusy('')
    }
  }

  const handleNeonBackupNow = async () => {
    setBusy('neon-backup')
    try {
      const res = await axios.post('/api/desktop/neon-backup')
      if (res.data?.success) {
        toast.success(`Neon backup completed: ${res.data.backedUpCount || 0} record(s) backed up!`)
      } else {
        toast.error(res.data?.error || res.data?.reason || 'Neon backup failed')
      }
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Neon backup failed')
    } finally {
      setBusy('')
    }
  }

  const handleInstallAndRestart = async () => {
    if (isInstallingUpdate) return
    setIsInstallingUpdate(true)
    setUpdateInfo(prev => ({
      ...(prev || {}),
      state: 'installing',
      percent: 15,
      step: 'Initiating update installation...'
    }))
    try {
      const res = await window.electronAPI.installUpdate()
      if (res && res.success === false) {
        setIsInstallingUpdate(false)
        setUpdateInfo(prev => ({ ...(prev || {}), state: 'error', error: res.error || 'Installation failed.' }))
        toast.error(res.error || 'Installation failed.', { id: 'updater-toast' })
      }
    } catch (err) {
      setIsInstallingUpdate(false)
      const msg = err?.message || 'Failed to launch installer.'
      setUpdateInfo(prev => ({ ...(prev || {}), state: 'error', error: msg }))
      toast.error(msg, { id: 'updater-toast' })
    }
  }

  const handleTestDb = async (target, customUrl = null) => {
    setBusy(`db-${target}`)
    try {
      const res = await axios.post('/api/desktop/test-db', { target, url: customUrl })
      if (res.data?.ok) {
        toast.success(`${target.toUpperCase()} PostgreSQL connected (${res.data.latencyMs}ms)`)
      } else {
        toast.error(`${target.toUpperCase()} DB Error: ${res.data?.error}`)
      }
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Test failed')
    } finally {
      setBusy('')
    }
  }

  const handleSaveDbUrls = async (e) => {
    e.preventDefault()
    setBusy('db-save')
    try {
      await axios.post('/api/desktop/db-config', {
        ...(dbUrlForm.localUrl.trim() ? { localUrl: dbUrlForm.localUrl.trim() } : {}),
        ...(dbUrlForm.neonUrl.trim() ? { neonUrl: dbUrlForm.neonUrl.trim() } : {})
      })
      toast.success('Database URLs updated!')
      setEditingDbUrls(false)
      setDbUrlForm({ localUrl: '', neonUrl: '' })
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save DB config')
    } finally {
      setBusy('')
    }
  }

  const handleBackup = async () => {
    setBusy('backup')
    try {
      const res = await axios.post('/api/desktop/backup')
      toast.success(`Backup saved: ${res.data.fileName}`)
      await loadAll()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Backup failed')
    } finally {
      setBusy('')
    }
  }

  const handleCheckUpdates = async () => {
    if (!isElectron) return toast('GitHub auto-updater is active in the Windows Electron app only.', { id: 'updater-toast' })
    setBusy('update')
    setUpdateInfo({ state: 'checking' })
    toast.loading('Checking GitHub for updates...', { id: 'updater-toast' })
    try {
      const res = await window.electronAPI.checkForUpdates()
      if (res && !res.success && res.error) {
        toast.error(res.error, { id: 'updater-toast' })
        setUpdateInfo({ state: 'error', error: res.error })
      }
    } catch (err) {
      toast.error('Update check failed: ' + (err.message || 'Unknown error'), { id: 'updater-toast' })
      setUpdateInfo({ state: 'error', error: err.message || 'Unknown error' })
    } finally {
      setBusy('')
    }
  }

  const handleVerifyLicense = async () => {
    if (!isElectron) return toast('Hardware license lock is active in the Windows Electron app.')
    setBusy('license')
    try {
      const res = await window.electronAPI.verifyLicense()
      if (res.success) {
        setLicenseStatus(res.status)
        toast.success('License verified successfully!')
      } else {
        toast.error(res.error || 'Verification failed')
        // Still refresh the displayed status so we show the current state
        window.electronAPI.getLicenseStatus().then(setLicenseStatus).catch(() => {})
      }
    } catch (err) {
      toast.error('License check failed: ' + (err.message || 'Unknown error'))
    } finally {
      setBusy('')
    }
  }

  const sync = status?.sync || {}
  const db = status?.db || {}
  const isLiveMode = sync.appMode ? sync.appMode === 'live_system' : (sync.onlineSync !== false && !sync.paused)
  const effectiveReport = syncReport || sync.lastReport

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 16 }}>
      {/* Confirmation Modal for Push / Pull */}
      {confirmOp && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16
        }}>
          <div style={{ background: '#fff', borderRadius: 12, padding: 20, maxWidth: 440, width: '100%', boxShadow: '0 20px 45px rgba(0,0,0,0.25)' }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>{confirmOp.title}</div>
            <p style={{ fontSize: 13, color: '#475569', lineHeight: 1.5, margin: '0 0 16px' }}>{confirmOp.message}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setConfirmOp(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  const op = confirmOp.type
                  setConfirmOp(null)
                  if (op === 'pull') handlePullFromCloud()
                  else if (op === 'push') handlePushToCloud()
                  else if (op === 'install_update') handleInstallAndRestart()
                }}
              >
                Confirm &amp; Proceed
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1. Application Setup Mode & Sync Dashboard */}
      <div className="form-group" style={{ background: 'var(--surface-2, #f8f9fa)', padding: 18, borderRadius: 10, border: '1px solid var(--border-color, #e0e0e0)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <RefreshCw size={16} /> Application Mode &amp; Sync Dashboard
            </div>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
              Current Mode:{' '}
              <strong style={{ color: isLiveMode ? '#16a34a' : '#d97706' }}>
                {isLiveMode ? 'Mode B: Live System (Desktop + Web)' : 'Mode A: Desktop Only (Local System)'}
              </strong>
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${!isLiveMode ? 'btn-primary' : 'btn-secondary'}`}
              disabled={busy === 'sync-cfg'}
              onClick={() => handleSyncConfig({ appMode: 'desktop_only', onlineSync: false, paused: true })}
            >
              <HardDrive size={14} /> Desktop Only (Local)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${isLiveMode ? 'btn-success' : 'btn-secondary'}`}
              disabled={busy === 'sync-cfg'}
              onClick={() => handleSyncConfig({ appMode: 'live_system', onlineSync: true, paused: false })}
            >
              <Play size={14} /> Live System (Desktop + Web)
            </button>
          </div>
        </div>

        {/* Sync Status Metrics Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 12 }}>
          <div style={{ background: '#fff', padding: 10, borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, color: '#64748b' }}>Last Successful Sync</div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>
              {sync.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleString() : 'Never'}
            </div>
          </div>
          <div style={{ background: '#fff', padding: 10, borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, color: '#64748b' }}>Pending Sync Records</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: (sync.pendingSyncCount || 0) > 0 ? '#d97706' : '#16a34a', marginTop: 2 }}>
              {sync.pendingSyncCount ?? sync.pendingQueue ?? 0}
            </div>
          </div>
          <div style={{ background: '#fff', padding: 10, borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, color: '#64748b' }}>Failed Sync Records</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: (sync.failedQueueCount || 0) > 0 ? '#dc2626' : '#16a34a', marginTop: 2 }}>
              {sync.failedQueueCount ?? 0}
            </div>
          </div>
          <div style={{ background: '#fff', padding: 10, borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, color: '#64748b' }}>{isLiveMode ? 'Next Scheduled Sync' : 'Next 12:00 AM Backup'}</div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>
              {isLiveMode
                ? (sync.schedule === 'realtime' || sync.schedule === 'quick' ? 'Real-Time (5s)' : (sync.nextSyncAt ? new Date(sync.nextSyncAt).toLocaleTimeString() : 'Manual'))
                : (sync.neonBackupEnabled && sync.nextBackupAt ? new Date(sync.nextBackupAt).toLocaleString() : 'Disabled')}
            </div>
          </div>
        </div>

        {/* Mode-Specific Controls */}
        {isLiveMode ? (
          <div style={{ background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Live System Synchronization Interval</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {[
                { id: 'realtime', label: 'Real-Time Sync (Instant)' },
                { id: '1h', label: 'Every 1 hour' },
                { id: '2h', label: 'Every 2 hours' },
                { id: '4h', label: 'Every 4 hours' },
                { id: '6h', label: 'Every 6 hours' }
              ].map(opt => {
                const active = sync.schedule === opt.id || (opt.id === 'realtime' && sync.schedule === 'quick')
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy === 'sync-cfg'}
                    className={`btn btn-xs ${active ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handleSyncConfig({ schedule: opt.id })}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <div style={{ background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Optional Neon Cloud Backup (Daily at 12:00 AM)</div>
                <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                  Local operations always continue working offline. When enabled, incremental backups run daily at 12:00 AM with automatic retry.
                </div>
                <div style={{ fontSize: 11.5, marginTop: 4, color: '#475569' }}>
                  Backup Status: <strong>{sync.lastBackupStatus || 'idle'}</strong>
                  {sync.lastBackupAt ? ` • Last Backup: ${new Date(sync.lastBackupAt).toLocaleString()}` : ''}
                  {sync.lastBackupError ? <span style={{ color: '#dc2626' }}> • Error: {sync.lastBackupError}</span> : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-xs ${sync.neonBackupEnabled ? 'btn-success' : 'btn-secondary'}`}
                  disabled={busy === 'sync-cfg'}
                  onClick={() => handleSyncConfig({ neonBackupEnabled: !sync.neonBackupEnabled })}
                >
                  Enable Neon Cloud Backup: {sync.neonBackupEnabled ? 'ON' : 'OFF'}
                </button>
                {sync.neonBackupEnabled && (
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    disabled={busy === 'neon-backup'}
                    onClick={handleNeonBackupNow}
                  >
                    <RefreshCw size={12} className={busy === 'neon-backup' ? 'spin' : ''} /> {busy === 'neon-backup' ? 'Backing Up...' : 'Sync / Backup Now'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Sync Action Buttons + Progress */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-sm btn-primary" disabled={busy === 'sync-now' || busy === 'pull-cloud' || busy === 'push-cloud'} onClick={handleSyncNow}>
            <RefreshCw size={14} className={busy === 'sync-now' ? 'spin' : ''} /> {busy === 'sync-now' ? 'Syncing...' : 'Manual Sync Now'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={busy === 'sync-now' || busy === 'pull-cloud' || busy === 'push-cloud'}
            onClick={() => setConfirmOp({
              type: 'push',
              title: 'Push Local → Neon PostgreSQL?',
              message: 'This will push all pending local records to Neon PostgreSQL while preserving existing cloud records and preventing duplicates. Proceed?'
            })}
          >
            <RefreshCw size={14} className={busy === 'push-cloud' ? 'spin' : ''} /> {busy === 'push-cloud' ? 'Pushing...' : 'Push Local → Neon'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={busy === 'sync-now' || busy === 'pull-cloud' || busy === 'push-cloud'}
            onClick={() => setConfirmOp({
              type: 'pull',
              title: 'Pull Neon → Local PostgreSQL?',
              message: 'This will align schemas, import missing/updated records from Neon inside a transaction, and preserve any newer unsynced local edits. Proceed?'
            })}
          >
            <RefreshCw size={14} className={busy === 'pull-cloud' ? 'spin' : ''} /> {busy === 'pull-cloud' ? 'Pulling...' : 'Pull Neon → Local'}
          </button>
        </div>

        {(busy === 'sync-now' || busy === 'pull-cloud' || busy === 'push-cloud' || busy === 'neon-backup') && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: '#0284c7', marginBottom: 4 }}>
              Synchronizing database records &amp; verifying integrity...
            </div>
            <div style={{ width: '100%', height: 6, background: '#e2e8f0', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: '75%', height: '100%', background: 'linear-gradient(90deg, #0284c7, #38bdf8)', transition: 'width 0.3s' }} />
            </div>
          </div>
        )}

        {sync.lastError && <p style={{ margin: '8px 0 0', fontSize: 12, color: '#dc2626' }}>Last Sync Error: {sync.lastError}</p>}

        {effectiveReport && (
          <div style={{ marginTop: 10, background: '#fff', padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              Last Sync Report ({effectiveReport.direction === 'pull_neon_to_local' ? 'Pull Neon → Local' : 'Push Local → Neon'}) — {new Date(effectiveReport.at).toLocaleTimeString()}
            </div>
            <div>
              Processed: <strong>{effectiveReport.pulledCount ?? effectiveReport.pushedCount ?? 0}</strong> record(s)
              {' • '}Conflicts Preserved: <strong>{effectiveReport.conflicts?.length || 0}</strong>
              {effectiveReport.skippedLocalNewer ? ` (Kept Local Newer: ${effectiveReport.skippedLocalNewer})` : ''}
            </div>
          </div>
        )}
      </div>

      {/* 2. Local vs Neon PostgreSQL & Backup */}
      <div className="form-group" style={{ background: 'var(--surface-2, #f8f9fa)', padding: 18, borderRadius: 10, border: '1px solid var(--border-color, #e0e0e0)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Database size={16} /> Local &amp; Neon PostgreSQL Connections
          </div>
          <button type="button" className="btn btn-xs btn-secondary" onClick={() => setEditingDbUrls(!editingDbUrls)}>
            {editingDbUrls ? 'Cancel Edit' : 'Update Connection URLs'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginBottom: 12 }}>
          <div style={{ background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 12, fontWeight: 700 }}>Local PostgreSQL ({db.dbMode === 'local' ? 'ACTIVE' : 'Standby'})</div>
            <div style={{ fontSize: 11, color: '#64748b', wordBreak: 'break-all', marginTop: 2 }}>{db.localMasked || 'Not set'}</div>
            <div style={{ fontSize: 12, color: db.localStatus?.ok ? '#16a34a' : '#dc2626', margin: '4px 0' }}>
              {db.localStatus?.ok ? `Connected (${db.localStatus.latencyMs}ms)` : (db.localStatus?.error || 'Not tested')}
            </div>
            <button type="button" className="btn btn-xs btn-secondary" onClick={() => handleTestDb('local')}>
              Test Local DB
            </button>
          </div>
          <div style={{ background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 12, fontWeight: 700 }}>Neon PostgreSQL (NEON_DATABASE_URL)</div>
            <div style={{ fontSize: 11, color: '#64748b', wordBreak: 'break-all', marginTop: 2 }}>{db.cloudMasked || 'Not set'}</div>
            <div style={{ fontSize: 12, color: db.cloudStatus?.ok ? '#16a34a' : '#dc2626', margin: '4px 0' }}>
              {db.cloudStatus?.ok ? `Connected (${db.cloudStatus.latencyMs}ms)` : (db.cloudStatus?.error || 'Offline / Unreachable')}
            </div>
            <button type="button" className="btn btn-xs btn-secondary" onClick={() => handleTestDb('neon')}>
              Test Neon DB
            </button>
          </div>
        </div>

        {editingDbUrls && (
          <form onSubmit={handleSaveDbUrls} style={{ background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #cbd5e1', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 600 }}>LOCAL_DATABASE_URL (Leave blank to keep current)</label>
              <input
                type="password"
                className="form-control"
                placeholder="postgres://postgres:postgres@127.0.0.1:5432/saucy_bite"
                value={dbUrlForm.localUrl}
                onChange={e => setDbUrlForm({ ...dbUrlForm, localUrl: e.target.value })}
                style={{ fontSize: 12 }}
              />
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 600 }}>NEON_DATABASE_URL (with ?sslmode=require)</label>
              <input
                type="password"
                className="form-control"
                placeholder="postgres://user:pass@ep-xxx.neon.tech/neondb?sslmode=require"
                value={dbUrlForm.neonUrl}
                onChange={e => setDbUrlForm({ ...dbUrlForm, neonUrl: e.target.value })}
                style={{ fontSize: 12 }}
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn btn-xs btn-primary" disabled={busy === 'db-save'}>
                {busy === 'db-save' ? 'Saving...' : 'Save URLs'}
              </button>
              {dbUrlForm.neonUrl.trim() && (
                <button type="button" className="btn btn-xs btn-secondary" onClick={() => handleTestDb('neon', dbUrlForm.neonUrl.trim())}>
                  Test Entered Neon URL
                </button>
              )}
            </div>
          </form>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Recent Backups: <strong>{backups.length}</strong> {backups[0] ? `(Latest: ${backups[0].fileName})` : ''}
          </span>
          <button type="button" className="btn btn-sm btn-secondary" disabled={busy === 'backup'} onClick={handleBackup}>
            <HardDrive size={14} /> {busy === 'backup' ? 'Running pg_dump...' : 'Backup Local DB (pg_dump)'}
          </button>
        </div>
      </div>

      {/* 3. License Status & GitHub Auto-Updater */}
      <div className="form-group" style={{ background: 'var(--surface-2, #f8f9fa)', padding: 18, borderRadius: 10, border: '1px solid var(--border-color, #e0e0e0)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <ShieldCheck size={16} /> Desktop License Status
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <div>Status: <strong>{licenseStatus ? (licenseStatus.valid ? 'Active' : licenseStatus.reason) : 'Desktop Mode Only'}</strong></div>
              {licenseStatus?.machineId && <div>Machine ID: <code>{licenseStatus.machineId}</code></div>}
              {licenseStatus?.valid && <div>Offline Grace Remaining: <strong>{licenseStatus.graceDaysRemaining} day(s)</strong></div>}
              {licenseStatus?.expiresAt && <div>Expires: {new Date(licenseStatus.expiresAt).toLocaleDateString()}</div>}
            </div>
            <button type="button" className="btn btn-xs btn-secondary" style={{ marginTop: 8 }} onClick={handleVerifyLicense}>
              Force License Re-Check
            </button>
          </div>

          <div>
            <style>{`
              @keyframes updaterBorderGlow {
                0%, 100% {
                  box-shadow: 0 0 0 2px rgba(2, 132, 199, 0.35), 0 0 12px rgba(2, 132, 199, 0.45);
                  border-color: #38bdf8;
                }
                50% {
                  box-shadow: 0 0 0 4px rgba(14, 165, 233, 0.65), 0 0 20px rgba(14, 165, 233, 0.75);
                  border-color: #0284c7;
                }
              }
              @keyframes updaterInstallGlow {
                0%, 100% {
                  box-shadow: 0 0 0 2px rgba(22, 163, 74, 0.35), 0 0 12px rgba(22, 163, 74, 0.45);
                  border-color: #4ade80;
                }
                50% {
                  box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.65), 0 0 20px rgba(34, 197, 94, 0.75);
                  border-color: #16a34a;
                }
              }
              .btn-update-download-glow {
                animation: updaterBorderGlow 1.6s ease-in-out infinite;
                border: 2px solid #0284c7 !important;
                background: linear-gradient(135deg, #0284c7, #0369a1) !important;
                color: #ffffff !important;
                font-weight: 700 !important;
              }
              .btn-update-install-glow {
                animation: updaterInstallGlow 1.6s ease-in-out infinite;
                border: 2px solid #16a34a !important;
                background: linear-gradient(135deg, #16a34a, #15803d) !important;
                color: #ffffff !important;
                font-weight: 700 !important;
              }
            `}</style>
            <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <Download size={16} /> GitHub Auto-Updates ({appVersion})
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <div>
                Updater State:{' '}
                <strong style={{
                  color: updateInfo?.state === 'error' ? '#dc2626' :
                         updateInfo?.state === 'available' ? '#0284c7' :
                         (updateInfo?.state === 'downloaded' || updateInfo?.state === 'installed') ? '#16a34a' :
                         updateInfo?.state === 'up-to-date' ? '#16a34a' : 'inherit'
                }}>
                  {updateInfo?.state === 'up-to-date' ? 'Up to Date' :
                   updateInfo?.state === 'available' ? 'Update Available' :
                   updateInfo?.state === 'downloading' ? 'Downloading...' :
                   updateInfo?.state === 'downloaded' ? 'Ready to Install' :
                   updateInfo?.state === 'installing' ? 'Installing & Restarting...' :
                   updateInfo?.state === 'installed' ? 'Updated Successfully' :
                   updateInfo?.state === 'checking' ? 'Checking GitHub...' :
                   (updateInfo?.state || 'Ready')}
                </strong>{' '}
                {updateInfo?.version ? `(v${updateInfo.version})` : ''}
              </div>

              {updateInfo?.state === 'available' && (
                <div style={{
                  marginTop: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'rgba(2, 132, 199, 0.08)',
                  border: '1px solid rgba(2, 132, 199, 0.35)',
                  color: '#0369a1'
                }}>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>
                    Update Available — Version v{updateInfo.version}
                  </div>
                  <div style={{ fontSize: 11, marginTop: 2 }}>
                    A newer version is ready on GitHub. Click Download Update below to fetch it.
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-update-download-glow"
                      onClick={() => window.electronAPI.downloadUpdate()}
                    >
                      <Download size={14} /> Download Update (v{updateInfo.version})
                    </button>
                  </div>
                </div>
              )}

              {updateInfo?.state === 'downloading' && updateInfo?.percent !== undefined && (
                <div style={{
                  marginTop: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'rgba(2, 132, 199, 0.06)',
                  border: '1px solid rgba(2, 132, 199, 0.25)'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600 }}>Downloading update...</span>
                    <strong>
                      {updateInfo.percent}%
                      {updateInfo.total > 0 ? ` (${(updateInfo.transferred / 1048576).toFixed(1)} / ${(updateInfo.total / 1048576).toFixed(1)} MB)` : ''}
                    </strong>
                  </div>
                  <div style={{ width: '100%', height: 8, background: '#e2e8f0', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ width: `${updateInfo.percent}%`, height: '100%', background: 'linear-gradient(90deg, #0284c7, #38bdf8)', transition: 'width 0.2s' }} />
                  </div>
                </div>
              )}

              {(updateInfo?.state === 'downloaded' || updateInfo?.state === 'installing') && (
                <div style={{
                  marginTop: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'rgba(22, 163, 74, 0.08)',
                  border: '1px solid rgba(22, 163, 74, 0.35)',
                  color: '#15803d'
                }}>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>
                    {updateInfo?.state === 'installing' || isInstallingUpdate
                      ? `Installing Update — Version v${updateInfo.version}...`
                      : `Update Ready to Install — Version v${updateInfo.version}`}
                  </div>
                  <div style={{ fontSize: 11, marginTop: 2 }}>
                    {updateInfo?.state === 'installing' || isInstallingUpdate
                      ? (updateInfo?.step || 'Closing backend & launching installer. Approve Windows UAC if prompted...')
                      : `Download verified. Click Install Update to close the app, approve Windows UAC, install v${updateInfo.version}, and restart automatically.`}
                  </div>
                  {(updateInfo?.state === 'installing' || isInstallingUpdate) && (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}>
                        <span>Installation progress</span>
                        <strong>{updateInfo?.percent ?? 15}%</strong>
                      </div>
                      <div style={{ width: '100%', height: 7, background: '#dcfce7', borderRadius: 4, overflow: 'hidden' }}>
                        <div style={{ width: `${updateInfo?.percent ?? 15}%`, height: '100%', background: '#16a34a', transition: 'width 0.3s' }} />
                      </div>
                    </div>
                  )}
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${isInstallingUpdate ? 'btn-secondary' : 'btn-update-install-glow'}`}
                      disabled={isInstallingUpdate || updateInfo?.state === 'installing'}
                      onClick={() => setConfirmOp({
                        type: 'install_update',
                        title: `Install Update v${updateInfo.version}?`,
                        message: `Active POS interactions will be locked while v${updateInfo.version} is prepared and installed. Approve the Windows UAC prompt when asked, and the POS will restart automatically.`
                      })}
                    >
                      <RefreshCw size={14} className={isInstallingUpdate || updateInfo?.state === 'installing' ? 'spin' : ''} />{' '}
                      {isInstallingUpdate || updateInfo?.state === 'installing' ? 'Installing...' : `Install Update (v${updateInfo.version})`}
                    </button>
                  </div>
                </div>
              )}

              {updateInfo?.state === 'installed' && (
                <div style={{
                  marginTop: 8,
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'rgba(22, 163, 74, 0.08)',
                  border: '1px solid rgba(22, 163, 74, 0.35)',
                  color: '#15803d',
                  fontSize: 12,
                  fontWeight: 600
                }}>
                  Verified: Application updated{updateInfo.previousVersion ? ` from v${updateInfo.previousVersion}` : ''} to v{updateInfo.version} ({appVersion}).
                </div>
              )}

              {updateInfo?.error && (
                <div style={{ color: '#dc2626', marginTop: 6, wordBreak: 'break-word', fontSize: 11, fontWeight: 600 }}>
                  ⚠️ {updateInfo.error}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                disabled={busy === 'update' || updateInfo?.state === 'checking' || updateInfo?.state === 'downloading' || updateInfo?.state === 'installing'}
                onClick={handleCheckUpdates}
              >
                {busy === 'update' || updateInfo?.state === 'checking' ? (
                  <>
                    <RefreshCw size={12} className="spin" /> Checking for Updates...
                  </>
                ) : (
                  <>
                    <RefreshCw size={12} /> Check for Updates
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Safe Diagnostics Logs */}
      <div className="form-group" style={{ background: 'var(--surface-2, #f8f9fa)', padding: 18, borderRadius: 10, border: '1px solid var(--border-color, #e0e0e0)' }}>
        <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Terminal size={15} /> Safe Diagnostics Logs (Secrets Redacted)
        </div>
        <div style={{ maxHeight: 140, overflowY: 'auto', background: '#0f172a', color: '#e2e8f0', borderRadius: 8, padding: 10, fontSize: 11, fontFamily: 'monospace' }}>
          {(!sync.logs || sync.logs.length === 0) ? (
            <div style={{ color: '#94a3b8' }}>No diagnostic entries recorded yet.</div>
          ) : (
            sync.logs.map((l, i) => (
              <div key={i} style={{ marginBottom: 3 }}>
                <span style={{ color: '#94a3b8' }}>[{new Date(l.time).toLocaleTimeString()}]</span>{' '}
                <span style={{ color: l.level === 'error' ? '#f87171' : l.level === 'warn' ? '#fbbf24' : '#34d399' }}>[{l.level.toUpperCase()}]</span>{' '}
                <span>{l.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
