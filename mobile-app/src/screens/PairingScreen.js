import React, { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Modal,
} from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { QrCode, Server, Smartphone, X, ArrowRight } from 'lucide-react-native'
import { useApp } from '../context/AppContext'
import { THEME, BRAND_NAME, BRAND_TAGLINE, DEFAULT_CLOUD_API_URL } from '../constants/theme'
import { parseQrPayload } from '../utils/helpers'

export default function PairingScreen({ onSkipToCloudLogin }) {
  const { baseUrl, updateServerUrl, pairWithDesktop, showToast } = useApp()
  const [serverInput, setServerInput] = useState(baseUrl && baseUrl !== DEFAULT_CLOUD_API_URL ? baseUrl : 'http://192.168.1.')
  const [tokenInput, setTokenInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [scannedLock, setScannedLock] = useState(false)
  const [permission, requestPermission] = useCameraPermissions()

  const handleOpenScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission()
      if (!res.granted) {
        showToast('Camera permission is needed to scan Desktop POS QR code.', 'danger')
        return
      }
    }
    setScannedLock(false)
    setScannerOpen(true)
  }

  const handleQrDetected = async ({ data }) => {
    if (scannedLock) return
    setScannedLock(true)
    const parsed = parseQrPayload(data)
    if (!parsed || !parsed.pairingToken) {
      showToast('Invalid QR code. Scan the Mobile Access QR from Desktop Settings.', 'danger')
      setScannerOpen(false)
      return
    }
    setScannerOpen(false)
    setBusy(true)
    try {
      await pairWithDesktop({
        baseUrl: parsed.baseUrl || serverInput,
        pairingToken: parsed.pairingToken,
        mdnsUrl: parsed.mdnsUrl,
      })
      showToast('Device paired with Desktop POS!', 'success')
    } catch (err) {
      showToast(err.message || 'Pairing failed', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleManualPair = async () => {
    const raw = tokenInput.trim()
    if (!raw) {
      showToast('Paste the pairing URL or token from Desktop Settings.', 'warning')
      return
    }
    setBusy(true)
    try {
      const parsed = parseQrPayload(raw)
      await pairWithDesktop({
        baseUrl: parsed?.baseUrl || serverInput.trim(),
        pairingToken: parsed?.pairingToken || raw,
        mdnsUrl: parsed?.mdnsUrl,
      })
      showToast('Device paired with Desktop POS!', 'success')
    } catch (err) {
      showToast(err.message || 'Pairing failed', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleUseCloudOrServer = async () => {
    const url = serverInput.trim() || DEFAULT_CLOUD_API_URL
    await updateServerUrl(url)
    onSkipToCloudLogin()
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.brandHeader}>
        <View style={styles.logoBadge}>
          <Smartphone size={28} color={THEME.accent} />
        </View>
        <Text style={styles.brandTitle}>{BRAND_NAME}</Text>
        <Text style={styles.brandSub}>{BRAND_TAGLINE} • Android POS</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Connect to Saucy Bite POS</Text>
        <Text style={styles.cardDesc}>
          Scan the Admin QR code from Desktop Settings → Mobile Device Access, or paste the pairing link/token below.
        </Text>

        <TouchableOpacity style={styles.qrBtn} onPress={handleOpenScanner} disabled={busy}>
          <QrCode size={20} color="#fff" />
          <Text style={styles.qrBtnText}>Scan Desktop QR Code</Text>
        </TouchableOpacity>

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>OR MANUAL PAIRING</Text>
          <View style={styles.dividerLine} />
        </View>

        <Text style={styles.label}>Desktop LAN Server URL</Text>
        <TextInput
          style={styles.input}
          value={serverInput}
          onChangeText={setServerInput}
          placeholder="http://192.168.x.x:5000"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />

        <Text style={styles.label}>QR Pairing URL or Token</Text>
        <TextInput
          style={styles.input}
          value={tokenInput}
          onChangeText={setTokenInput}
          placeholder="Paste http://.../mobile?pair=... or token"
          autoCapitalize="none"
          autoCorrect={false}
        />

        <TouchableOpacity
          style={[styles.primaryBtn, busy && styles.disabledBtn]}
          onPress={handleManualPair}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.primaryBtnText}>Pair Device</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.cloudBtn} onPress={handleUseCloudOrServer}>
          <Server size={16} color={THEME.navy} />
          <Text style={styles.cloudBtnText}>Continue Without QR (Direct / Cloud Server)</Text>
          <ArrowRight size={15} color={THEME.navy} />
        </TouchableOpacity>
      </View>

      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={styles.scannerContainer}>
          <View style={styles.scannerHeader}>
            <Text style={styles.scannerTitle}>Scan Desktop POS QR Code</Text>
            <TouchableOpacity style={styles.closeBtn} onPress={() => setScannerOpen(false)}>
              <X size={20} color="#fff" />
            </TouchableOpacity>
          </View>
          <CameraView
            style={StyleSheet.absoluteFillObject}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={handleQrDetected}
          />
          <View style={styles.scanFrameOverlay}>
            <View style={styles.scanBox} />
            <Text style={styles.scanHint}>Point camera at Desktop Settings → Mobile QR Code</Text>
          </View>
        </View>
      </Modal>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: THEME.navy,
    justifyContent: 'center',
    padding: 20,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 22,
  },
  logoBadge: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  brandTitle: {
    color: '#fff',
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  brandSub: {
    color: '#94a3b8',
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 2,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.text,
    marginBottom: 6,
  },
  cardDesc: {
    fontSize: 13,
    color: THEME.textMuted,
    lineHeight: 19,
    marginBottom: 16,
  },
  qrBtn: {
    backgroundColor: THEME.primary,
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  qrBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 15,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
    gap: 8,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: THEME.border },
  dividerText: { fontSize: 10.5, fontWeight: '700', color: THEME.textMuted },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.text,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: THEME.text,
    marginBottom: 12,
    backgroundColor: '#f8fafc',
  },
  primaryBtn: {
    backgroundColor: THEME.navy,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 12,
  },
  disabledBtn: { opacity: 0.6 },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  cloudBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
  },
  cloudBtnText: { color: THEME.navy, fontSize: 12.5, fontWeight: '700' },
  scannerContainer: { flex: 1, backgroundColor: '#000' },
  scannerHeader: {
    zIndex: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 48,
    paddingHorizontal: 18,
    paddingBottom: 14,
    backgroundColor: 'rgba(15,23,42,0.8)',
  },
  scannerTitle: { color: '#fff', fontSize: 16, fontWeight: '800' },
  closeBtn: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  scanFrameOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanBox: {
    width: 240,
    height: 240,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: THEME.accent,
    backgroundColor: 'transparent',
  },
  scanHint: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 18,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
  },
})
