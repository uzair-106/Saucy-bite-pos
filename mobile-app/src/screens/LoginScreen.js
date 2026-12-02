import React, { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native'
import { Eye, EyeOff, Lock, LogIn, User, Unlink } from 'lucide-react-native'
import { useApp } from '../context/AppContext'
import { apiRequest } from '../services/api'
import { THEME, BRAND_NAME, BRAND_TAGLINE } from '../constants/theme'

export default function LoginScreen({ onSwitchServer }) {
  const { baseUrl, deviceId, loginUser, unpairDevice, showToast } = useApp()
  const [step, setStep] = useState('login') // 'login' | 'forgot' | 'otp'
  const [usernameOrEmail, setUsernameOrEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const handleLogin = async () => {
    if (!usernameOrEmail.trim() || !password) {
      showToast('Enter username/email and password.', 'warning')
      return
    }
    setBusy(true)
    try {
      const res = await loginUser(usernameOrEmail.trim(), password)
      showToast(`Welcome ${res.user.username} (${res.user.role})`, 'success')
    } catch (err) {
      showToast(err.message || 'Login failed', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleForgot = async () => {
    if (!email.trim()) return showToast('Enter your account email.', 'warning')
    setBusy(true)
    try {
      const res = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: email.trim() },
        skipAuthCheck: true,
      })
      showToast(res.message || 'OTP sent to email', 'success')
      setStep('otp')
    } catch (err) {
      showToast(err.message || 'Failed to request reset', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleReset = async () => {
    if (!otp.trim() || !newPassword) return showToast('Enter OTP and new password.', 'warning')
    setBusy(true)
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { email: email.trim(), otp: otp.trim(), newPassword },
        skipAuthCheck: true,
      })
      showToast('Password updated! Please sign in.', 'success')
      setStep('login')
    } catch (err) {
      showToast(err.message || 'Reset failed', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={styles.brand}>{BRAND_NAME}</Text>
        <Text style={styles.sub}>{BRAND_TAGLINE}</Text>
        <View style={styles.serverPill}>
          <Text style={styles.serverPillText} numberOfLines={1}>
            {deviceId ? `Paired: ${baseUrl}` : `Server: ${baseUrl}`}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        {step === 'login' && (
          <>
            <Text style={styles.title}>Staff Sign In</Text>
            <Text style={styles.desc}>Sign in with your Saucy Bite POS credentials. Role permissions apply automatically.</Text>

            <Text style={styles.label}>Username or Email</Text>
            <View style={styles.inputWrap}>
              <User size={16} color={THEME.textMuted} />
              <TextInput
                style={styles.inputInner}
                value={usernameOrEmail}
                onChangeText={setUsernameOrEmail}
                placeholder="Username or Email"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <Text style={styles.label}>Password</Text>
            <View style={styles.inputWrap}>
              <Lock size={16} color={THEME.textMuted} />
              <TextInput
                style={styles.inputInner}
                value={password}
                onChangeText={setPassword}
                placeholder="Password"
                secureTextEntry={!showPass}
                autoCapitalize="none"
              />
              <TouchableOpacity onPress={() => setShowPass(!showPass)}>
                {showPass ? <EyeOff size={18} color={THEME.textMuted} /> : <Eye size={18} color={THEME.textMuted} />}
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.submitBtn} onPress={handleLogin} disabled={busy}>
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <LogIn size={18} color="#fff" />
                  <Text style={styles.submitText}>Sign In</Text>
                </>
              )}
            </TouchableOpacity>

            <View style={styles.footerRow}>
              <TouchableOpacity onPress={() => setStep('forgot')}>
                <Text style={styles.linkText}>Forgot Password?</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                onPress={async () => {
                  if (deviceId) await unpairDevice()
                  else onSwitchServer()
                }}
              >
                <Unlink size={13} color={THEME.danger} />
                <Text style={[styles.linkText, { color: THEME.danger }]}>
                  {deviceId ? 'Unpair Device' : 'Change Server / QR'}
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {step === 'forgot' && (
          <>
            <Text style={styles.title}>Reset Password</Text>
            <Text style={styles.desc}>Enter your registered email to receive an OTP code.</Text>
            <TextInput
              style={styles.plainInput}
              value={email}
              onChangeText={setEmail}
              placeholder="Account Email"
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <TouchableOpacity style={styles.submitBtn} onPress={handleForgot} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Send OTP</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setStep('login')} style={{ alignItems: 'center', marginTop: 10 }}>
              <Text style={styles.linkText}>Back to Sign In</Text>
            </TouchableOpacity>
          </>
        )}

        {step === 'otp' && (
          <>
            <Text style={styles.title}>Enter OTP & New Password</Text>
            <TextInput style={styles.plainInput} value={otp} onChangeText={setOtp} placeholder="6-digit OTP" keyboardType="numeric" />
            <TextInput style={styles.plainInput} value={newPassword} onChangeText={setNewPassword} placeholder="New Password" secureTextEntry />
            <TouchableOpacity style={styles.submitBtn} onPress={handleReset} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Reset Password</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setStep('login')} style={{ alignItems: 'center', marginTop: 10 }}>
              <Text style={styles.linkText}>Cancel</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: THEME.navy, justifyContent: 'center', padding: 20 },
  header: { alignItems: 'center', marginBottom: 20 },
  brand: { color: '#fff', fontSize: 28, fontWeight: '900' },
  sub: { color: THEME.accent, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.5, marginTop: 2 },
  serverPill: {
    marginTop: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    maxWidth: '90%',
  },
  serverPillText: { color: '#cbd5e1', fontSize: 11.5, fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 20, elevation: 8 },
  title: { fontSize: 20, fontWeight: '800', color: THEME.text, marginBottom: 4 },
  desc: { fontSize: 12.5, color: THEME.textMuted, marginBottom: 16, lineHeight: 18 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.text, marginBottom: 5 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: '#f8fafc',
    marginBottom: 12,
    gap: 8,
  },
  inputInner: { flex: 1, paddingVertical: 10, fontSize: 14, color: THEME.text },
  plainInput: {
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    backgroundColor: '#f8fafc',
    marginBottom: 12,
  },
  submitBtn: {
    backgroundColor: THEME.primary,
    borderRadius: 10,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  submitText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 },
  linkText: { color: THEME.primary, fontSize: 12.5, fontWeight: '700' },
})
