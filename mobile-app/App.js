import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, StatusBar } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { UtensilsCrossed, Clock, LayoutDashboard, Menu, Wifi, WifiOff, RefreshCw } from 'lucide-react-native'
import { AppProvider, useApp } from './src/context/AppContext'
import PairingScreen from './src/screens/PairingScreen'
import LoginScreen from './src/screens/LoginScreen'
import POSScreen from './src/screens/POSScreen'
import HoldOrdersScreen from './src/screens/HoldOrdersScreen'
import DashboardScreen from './src/screens/DashboardScreen'
import MoreScreens from './src/screens/MoreScreens'
import { THEME, BRAND_NAME } from './src/constants/theme'
import { getRoleFlags } from './src/utils/helpers'

function MainShell() {
  const {
    booting,
    deviceId,
    deviceToken,
    user,
    isLocked,
    connected,
    holdOrders,
    loadAllPosData,
    toastMsg,
  } = useApp()

  const [skipPairScreen, setSkipPairScreen] = useState(false)
  const [activeTab, setActiveTab] = useState('pos') // 'pos' | 'orders' | 'dashboard' | 'more'

  if (booting) {
    return (
      <View style={styles.centerScreen}>
        <ActivityIndicator size="large" color={THEME.primary} />
        <Text style={{ color: '#fff', marginTop: 12, fontWeight: '700' }}>Loading {BRAND_NAME} POS...</Text>
      </View>
    )
  }

  if (isLocked) {
    return (
      <View style={styles.centerScreen}>
        <Text style={{ color: THEME.danger, fontSize: 20, fontWeight: '900' }}>License Locked</Text>
        <Text style={{ color: '#cbd5e1', textAlign: 'center', marginTop: 8, paddingHorizontal: 24 }}>
          This POS system has been locked by administrator. Contact developer support to reactivate.
        </Text>
      </View>
    )
  }

  if ((!deviceId || !deviceToken) && !skipPairScreen && !user) {
    return <PairingScreen onSkipToCloudLogin={() => setSkipPairScreen(true)} />
  }

  if (!user) {
    return <LoginScreen onSwitchServer={() => setSkipPairScreen(false)} />
  }

  const { isStockManager, isAdmin } = getRoleFlags(user)
  const effectiveTab = isStockManager && !isAdmin && activeTab === 'pos' ? 'more' : activeTab

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={THEME.navy} />
      {/* Persistent Top App Header */}
      <View style={styles.appHeader}>
        <View>
          <Text style={styles.headerBrand}>{BRAND_NAME} POS</Text>
          <Text style={styles.headerMeta}>
            {user.username} ({user.role}) • {connected ? 'Connected' : 'Reconnecting...'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {connected ? <Wifi size={16} color="#4ade80" /> : <WifiOff size={16} color="#f87171" />}
          <TouchableOpacity onPress={loadAllPosData} style={styles.headerRefresh}>
            <RefreshCw size={15} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Main Screen Content */}
      <View style={{ flex: 1 }}>
        {effectiveTab === 'pos' && <POSScreen />}
        {effectiveTab === 'orders' && <HoldOrdersScreen onSwitchToPos={() => setActiveTab('pos')} />}
        {effectiveTab === 'dashboard' && <DashboardScreen />}
        {effectiveTab === 'more' && <MoreScreens />}
      </View>

      {/* Toast Notification Overlay */}
      {toastMsg ? (
        <View
          style={[
            styles.toastBanner,
            toastMsg.type === 'danger' && { backgroundColor: THEME.danger },
            toastMsg.type === 'success' && { backgroundColor: THEME.green },
            toastMsg.type === 'warning' && { backgroundColor: THEME.warning },
          ]}
        >
          <Text style={styles.toastText}>{toastMsg.message}</Text>
        </View>
      ) : null}

      {/* Bottom Tab Navigation */}
      <View style={styles.bottomNav}>
        {(!isStockManager || isAdmin) && (
          <>
            <TouchableOpacity
              style={[styles.navBtn, effectiveTab === 'pos' && styles.navBtnActive]}
              onPress={() => setActiveTab('pos')}
            >
              <UtensilsCrossed size={18} color={effectiveTab === 'pos' ? THEME.primary : THEME.textMuted} />
              <Text style={[styles.navLabel, effectiveTab === 'pos' && styles.navLabelActive]}>POS</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.navBtn, effectiveTab === 'orders' && styles.navBtnActive]}
              onPress={() => setActiveTab('orders')}
            >
              <Clock size={18} color={effectiveTab === 'orders' ? THEME.primary : THEME.textMuted} />
              <Text style={[styles.navLabel, effectiveTab === 'orders' && styles.navLabelActive]}>
                Live ({holdOrders.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.navBtn, effectiveTab === 'dashboard' && styles.navBtnActive]}
              onPress={() => setActiveTab('dashboard')}
            >
              <LayoutDashboard size={18} color={effectiveTab === 'dashboard' ? THEME.primary : THEME.textMuted} />
              <Text style={[styles.navLabel, effectiveTab === 'dashboard' && styles.navLabelActive]}>Stats</Text>
            </TouchableOpacity>
          </>
        )}

        <TouchableOpacity
          style={[styles.navBtn, effectiveTab === 'more' && styles.navBtnActive]}
          onPress={() => setActiveTab('more')}
        >
          <Menu size={18} color={effectiveTab === 'more' ? THEME.primary : THEME.textMuted} />
          <Text style={[styles.navLabel, effectiveTab === 'more' && styles.navLabelActive]}>More</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  )
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <MainShell />
      </AppProvider>
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  centerScreen: { flex: 1, backgroundColor: THEME.navy, alignItems: 'center', justifyContent: 'center' },
  safeArea: { flex: 1, backgroundColor: THEME.navy },
  appHeader: {
    backgroundColor: THEME.navy,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerBrand: { color: '#fff', fontSize: 16, fontWeight: '900' },
  headerMeta: { color: '#cbd5e1', fontSize: 11 },
  headerRefresh: { backgroundColor: 'rgba(255,255,255,0.12)', padding: 7, borderRadius: 8 },
  bottomNav: {
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: THEME.border,
    flexDirection: 'row',
  },
  navBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 2,
  },
  navBtnActive: { backgroundColor: '#fef2f2' },
  navLabel: { fontSize: 11, fontWeight: '700', color: THEME.textMuted },
  navLabelActive: { color: THEME.primary, fontWeight: '800' },
  toastBanner: {
    position: 'absolute',
    top: 58,
    left: 14,
    right: 14,
    backgroundColor: THEME.navy,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    elevation: 8,
    zIndex: 100,
  },
  toastText: { color: '#fff', fontWeight: '800', fontSize: 12.5, textAlign: 'center' },
})
