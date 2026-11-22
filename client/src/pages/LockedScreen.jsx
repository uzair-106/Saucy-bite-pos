import { ShieldAlert } from 'lucide-react'

export default function LockedScreen() {
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#f8f9fa', color: '#333', textAlign: 'center', padding: '20px' }}>
      <ShieldAlert size={80} color="#e31837" style={{ marginBottom: '20px' }} />
      <h1 style={{ fontSize: '32px', marginBottom: '10px', color: '#e31837' }}>System Locked</h1>
      <p style={{ fontSize: '20px', color: '#666' }}>Please pay your pending/dues payment to restore access.</p>
    </div>
  )
}
