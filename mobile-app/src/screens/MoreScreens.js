import React, { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
  Modal,
} from 'react-native'
import {
  BarChart3,
  BookOpen,
  Wallet,
  Package,
  UtensilsCrossed,
  ShieldAlert,
  Settings,
  Printer,
  ArrowLeft,
  RefreshCw,
  LogOut,
  Unlink,
  Plus,
  Check,
  X,
} from 'lucide-react-native'
import { useApp } from '../context/AppContext'
import { apiRequest } from '../services/api'
import { THEME, CURRENCY } from '../constants/theme'
import { formatMoney, getRoleFlags } from '../utils/helpers'

export default function MoreScreens() {
  const {
    user,
    deviceId,
    baseUrl,
    logout,
    unpairDevice,
    tableSelectionEnabled,
    setTableSelectionEnabled,
    setShowTableSelection,
    showMenuImages,
    printerCfg,
    setPrinterCfg,
    pendingCount,
    syncPendingOrders,
    loadAllPosData,
    operatorItemPerms,
    stockManagerPerms,
    showToast,
  } = useApp()

  const { isAdmin, isOperator, isStockManager, isDeveloper } = getRoleFlags(user)
  const [section, setSection] = useState(isStockManager && !isAdmin ? 'stock' : 'hub')

  // Sub-section data state
  const [loading, setLoading] = useState(false)
  const [ordersReport, setOrdersReport] = useState([])
  const [khataList, setKhataList] = useState([])
  const [expensesList, setExpensesList] = useState([])
  const [stockList, setStockList] = useState([])
  const [itemsList, setItemsList] = useState([])
  const [cancelReqs, setCancelReqs] = useState([])
  const [discoveredPrinters, setDiscoveredPrinters] = useState([])

  // Add Expense modal
  const [expModal, setExpModal] = useState(false)
  const [expForm, setExpForm] = useState({ title: '', category: 'Misc', amount: '' })

  // Khata Payment modal
  const [khPayModal, setKhPayModal] = useState(null)
  const [khPayAmt, setKhPayAmt] = useState('')

  // Stock Adjust modal
  const [stkModal, setStkModal] = useState(null)
  const [stkQty, setStkQty] = useState('')
  const [stkMode, setStkMode] = useState('add')

  const loadSection = useCallback(async (sec) => {
    if (sec === 'hub' || sec === 'settings') return
    setLoading(true)
    try {
      if (sec === 'reports') {
        const res = await apiRequest('/api/orders', { params: { limit: 100 } })
        setOrdersReport(Array.isArray(res) ? res : [])
      } else if (sec === 'khata') {
        const res = await apiRequest('/api/khata/customers')
        setKhataList(Array.isArray(res) ? res : [])
      } else if (sec === 'expenses') {
        const res = await apiRequest('/api/expenses', { params: { preset: 'this_month' } })
        setExpensesList(Array.isArray(res?.expenses) ? res.expenses : Array.isArray(res) ? res : [])
      } else if (sec === 'stock') {
        const res = await apiRequest('/api/stock')
        setStockList(Array.isArray(res) ? res : [])
      } else if (sec === 'inventory') {
        const res = await apiRequest('/api/items')
        setItemsList(Array.isArray(res) ? res : [])
      } else if (sec === 'cancels') {
        const res = await apiRequest('/api/orders', { params: { cancel_requested: 'true', limit: 50 } })
        setCancelReqs(Array.isArray(res) ? res : [])
      }
    } catch (err) {
      showToast(err.message || 'Failed loading data', 'danger')
    } finally {
      setLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    loadSection(section)
  }, [section, loadSection])

  const handleToggleTableSelection = async (nextVal) => {
    setTableSelectionEnabled(nextVal)
    if (!nextVal) setShowTableSelection(false)
    try {
      await apiRequest('/api/settings/table_selection_settings', { method: 'POST', body: { enabled: nextVal } })
      showToast(`Table Selection ${nextVal ? 'Enabled' : 'Disabled'} across POS`, 'success')
      loadAllPosData()
    } catch (err) {
      showToast(err.message || 'Failed saving setting', 'danger')
    }
  }

  const handleSavePrinter = async () => {
    try {
      await apiRequest('/api/mobile-access/device-printer', { method: 'PUT', body: printerCfg })
      showToast('Device printer config saved!', 'success')
    } catch (err) {
      showToast(err.message || 'Save failed', 'danger')
    }
  }

  const handleDiscoverPrinters = async () => {
    setLoading(true)
    try {
      const res = await apiRequest('/api/mobile-access/printers/discover')
      setDiscoveredPrinters(res.printers || [])
      if ((res.printers || []).length === 0) showToast('No port-9100 printers found on LAN', 'info')
    } catch (err) {
      showToast(err.message || 'Discovery failed', 'danger')
    } finally {
      setLoading(false)
    }
  }

  const handleAddExpense = async () => {
    if (!expForm.title.trim() || !expForm.amount) return
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: {
          title: expForm.title.trim(),
          category: expForm.category,
          amount: parseFloat(expForm.amount),
          expense_date: new Date().toISOString().slice(0, 10),
        },
      })
      showToast('Expense added', 'success')
      setExpModal(false)
      setExpForm({ title: '', category: 'Misc', amount: '' })
      loadSection('expenses')
    } catch (err) {
      showToast(err.message || 'Failed adding expense', 'danger')
    }
  }

  const handleKhataPayment = async () => {
    if (!khPayModal || !khPayAmt) return
    try {
      await apiRequest(`/api/khata/customers/${khPayModal.id}/payments`, {
        method: 'POST',
        body: { amount: parseFloat(khPayAmt), payment_method: 'Cash', notes: 'Received via Android App' },
      })
      showToast('Khata payment recorded', 'success')
      setKhPayModal(null)
      setKhPayAmt('')
      loadSection('khata')
    } catch (err) {
      showToast(err.message || 'Payment failed', 'danger')
    }
  }

  const handleAdjustStock = async () => {
    if (!stkModal || !stkQty) return
    const qty = parseFloat(stkQty)
    if (Number.isNaN(qty) || qty <= 0) return
    try {
      const endpoint = stkMode === 'add' ? `/api/stock/${stkModal.id}/add` : `/api/stock/${stkModal.id}/consume`
      await apiRequest(endpoint, { method: 'POST', body: { quantity: qty, note: 'Android App update' } })
      showToast('Stock updated', 'success')
      setStkModal(null)
      setStkQty('')
      loadSection('stock')
    } catch (err) {
      showToast(err.message || 'Stock update failed', 'danger')
    }
  }

  const handleCancelDecision = async (orderId, action) => {
    try {
      await apiRequest(`/api/orders/${orderId}/cancel-action`, { method: 'PATCH', body: { action } })
      showToast(`Cancel request ${action}d`, 'success')
      loadSection('cancels')
    } catch (err) {
      showToast(err.message || 'Action failed', 'danger')
    }
  }

  const menuCards = [
    ...(isAdmin || isOperator ? [
      { id: 'reports', label: 'Sales & Reports', Icon: BarChart3, color: THEME.blue },
      { id: 'khata', label: 'Khata Ledger', Icon: BookOpen, color: THEME.green },
      { id: 'expenses', label: 'Expenses', Icon: Wallet, color: THEME.warning },
      { id: 'inventory', label: 'Menu Items', Icon: UtensilsCrossed, color: THEME.primary },
    ] : []),
    ...(isAdmin || isStockManager ? [
      { id: 'stock', label: 'Stock Management', Icon: Package, color: THEME.navyLight },
    ] : []),
    ...(isAdmin ? [
      { id: 'cancels', label: 'Cancel Requests', Icon: ShieldAlert, color: THEME.danger },
    ] : []),
    { id: 'settings', label: 'Settings & Printers', Icon: Settings, color: THEME.textMuted },
  ]

  if (section === 'hub') {
    return (
      <ScrollView style={styles.root} contentContainerStyle={{ padding: 12, gap: 12 }}>
        <View style={styles.profileBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.profileName}>{user?.username} ({user?.role})</Text>
            <Text style={styles.profileSub} numberOfLines={1}>Server: {baseUrl}</Text>
            {pendingCount > 0 && (
              <TouchableOpacity onPress={syncPendingOrders} style={{ marginTop: 4 }}>
                <Text style={{ color: THEME.accent, fontWeight: '800', fontSize: 12 }}>
                  {pendingCount} Pending Offline Order(s) — Tap to Sync
                </Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
            <LogOut size={16} color="#fff" />
          </TouchableOpacity>
        </View>

        <View style={styles.grid}>
          {menuCards.map(({ id, label, Icon, color }) => (
            <TouchableOpacity key={id} style={styles.hubCard} onPress={() => setSection(id)}>
              <View style={[styles.hubIconBox, { backgroundColor: `${color}18` }]}>
                <Icon size={22} color={color} />
              </View>
              <Text style={styles.hubLabel}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    )
  }

  return (
    <View style={styles.root}>
      <View style={styles.subHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={() => setSection('hub')}>
          <ArrowLeft size={16} color={THEME.text} />
          <Text style={{ fontWeight: '800' }}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.subTitle}>{menuCards.find((m) => m.id === section)?.label || section}</Text>
        <TouchableOpacity onPress={() => loadSection(section)}>
          <RefreshCw size={16} color={THEME.navy} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={THEME.primary} style={{ marginTop: 30 }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }}>
          {section === 'reports' && ordersReport.map((o) => (
            <View key={o.id} style={styles.listCard}>
              <View style={styles.rowBetween}>
                <Text style={{ fontWeight: '800' }}>#{o.order_number || o.slip_number || String(o.id).slice(0, 6)} • {o.order_type}</Text>
                <Text style={{ fontWeight: '900', color: THEME.primary }}>{formatMoney(o.grand_total, CURRENCY)}</Text>
              </View>
              <Text style={styles.muted}>{o.status} • {o.table_number ? `${o.table_number} • ` : ''}{new Date(o.created_at).toLocaleString()}</Text>
            </View>
          ))}

          {section === 'khata' && khataList.map((k) => (
            <View key={k.id} style={styles.listCard}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={{ fontWeight: '800', fontSize: 14 }}>{k.name}</Text>
                  <Text style={styles.muted}>{k.phone || 'No phone'}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={{ fontWeight: '900', color: THEME.danger }}>{formatMoney(k.balance || 0, CURRENCY)}</Text>
                  <TouchableOpacity style={styles.miniBtn} onPress={() => setKhPayModal(k)}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>Receive Pay</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ))}

          {section === 'expenses' && (
            <>
              <TouchableOpacity style={styles.addRowBtn} onPress={() => setExpModal(true)}>
                <Plus size={16} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '800' }}>Add Expense</Text>
              </TouchableOpacity>
              {expensesList.map((ex) => (
                <View key={ex.id} style={styles.listCard}>
                  <View style={styles.rowBetween}>
                    <Text style={{ fontWeight: '800' }}>{ex.title}</Text>
                    <Text style={{ fontWeight: '900', color: THEME.danger }}>{formatMoney(ex.amount, CURRENCY)}</Text>
                  </View>
                  <Text style={styles.muted}>{ex.category} • {ex.expense_date}</Text>
                </View>
              ))}
            </>
          )}

          {section === 'stock' && stockList.map((s) => (
            <View key={s.id} style={styles.listCard}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={{ fontWeight: '800', fontSize: 14 }}>{s.name}</Text>
                  <Text style={styles.muted}>Qty: {s.quantity} {s.unit} (Min: {s.low_stock_threshold})</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity style={[styles.miniBtn, { backgroundColor: THEME.green }]} onPress={() => { setStkMode('add'); setStkModal(s) }}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>+ Add</Text>
                  </TouchableOpacity>
                  {(isAdmin || stockManagerPerms?.allow_minus) && (
                    <TouchableOpacity style={[styles.miniBtn, { backgroundColor: THEME.warning }]} onPress={() => { setStkMode('minus'); setStkModal(s) }}>
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>- Use</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
          ))}

          {section === 'inventory' && itemsList.map((it) => (
            <View key={it.id} style={styles.listCard}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800' }}>{it.name}</Text>
                  <Text style={styles.muted}>{it.category_name || 'Menu'} • {it.status}</Text>
                </View>
                <Text style={{ fontWeight: '900', color: THEME.primary }}>{formatMoney(it.price, CURRENCY)}</Text>
              </View>
              {(isAdmin || operatorItemPerms?.allow_edit) && (
                <Text style={{ fontSize: 11, color: THEME.blue, marginTop: 2 }}>Editable by {user?.role}</Text>
              )}
            </View>
          ))}

          {section === 'cancels' && (cancelReqs.length === 0 ? (
            <Text style={styles.muted}>No pending cancellation requests.</Text>
          ) : cancelReqs.map((o) => (
            <View key={o.id} style={styles.listCard}>
              <Text style={{ fontWeight: '800' }}>Order #{o.order_number || o.slip_number} ({formatMoney(o.grand_total, CURRENCY)})</Text>
              <Text style={styles.muted}>Reason: {o.cancel_reason || '—'}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                <TouchableOpacity style={[styles.miniBtn, { backgroundColor: THEME.danger, flex: 1, alignItems: 'center' }]} onPress={() => handleCancelDecision(o.id, 'approve')}>
                  <Text style={{ color: '#fff', fontWeight: '800' }}>Approve Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.miniBtn, { backgroundColor: THEME.navyLight, flex: 1, alignItems: 'center' }]} onPress={() => handleCancelDecision(o.id, 'reject')}>
                  <Text style={{ color: '#fff', fontWeight: '800' }}>Reject</Text>
                </TouchableOpacity>
              </View>
            </View>
          )))}

          {section === 'settings' && (
            <>
              <View style={styles.listCard}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ fontWeight: '800', fontSize: 14 }}>Dine-In Table Selection</Text>
                    <Text style={styles.muted}>Synced across Desktop, Web & Mobile</Text>
                  </View>
                  <Switch value={tableSelectionEnabled} onValueChange={handleToggleTableSelection} />
                </View>
              </View>

              {deviceId ? (
                <View style={styles.listCard}>
                  <View style={styles.rowBetween}>
                    <Text style={{ fontWeight: '800', fontSize: 14 }}>LAN Thermal Printers</Text>
                    <TouchableOpacity style={styles.miniBtn} onPress={handleDiscoverPrinters}>
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>Scan LAN</Text>
                    </TouchableOpacity>
                  </View>
                  {discoveredPrinters.map((p) => (
                    <View key={p.ip} style={{ marginTop: 6, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 12 }}>{p.ip}:{p.port}</Text>
                      <TouchableOpacity onPress={() => setPrinterCfg((c) => ({ ...c, kitchenEnabled: true, kitchenIp: p.ip, kitchenPort: p.port }))}>
                        <Text style={{ color: THEME.primary, fontWeight: '800', fontSize: 12 }}>Use Kitchen</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                  <TextInput
                    style={[styles.input, { marginTop: 8 }]}
                    placeholder="Kitchen Printer IP"
                    value={printerCfg.kitchenIp}
                    onChangeText={(v) => setPrinterCfg({ ...printerCfg, kitchenIp: v })}
                  />
                  <TextInput
                    style={styles.input}
                    placeholder="Receipt Printer IP"
                    value={printerCfg.receiptIp}
                    onChangeText={(v) => setPrinterCfg({ ...printerCfg, receiptIp: v })}
                  />
                  <TouchableOpacity style={styles.addRowBtn} onPress={handleSavePrinter}>
                    <Printer size={15} color="#fff" />
                    <Text style={{ color: '#fff', fontWeight: '800' }}>Save Printer Config</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.addRowBtn, { backgroundColor: THEME.danger }]}
                onPress={unpairDevice}
              >
                <Unlink size={16} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '800' }}>{deviceId ? 'Unpair & Switch Server' : 'Change Server URL / QR Pair'}</Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      )}

      {/* Modals for Expense / Khata / Stock */}
      <Modal visible={expModal} transparent animationType="fade" onRequestClose={() => setExpModal(false)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Add Expense</Text>
            <TextInput style={styles.input} placeholder="Title" value={expForm.title} onChangeText={(v) => setExpForm({ ...expForm, title: v })} />
            <TextInput style={styles.input} placeholder="Category" value={expForm.category} onChangeText={(v) => setExpForm({ ...expForm, category: v })} />
            <TextInput style={styles.input} placeholder="Amount" keyboardType="numeric" value={expForm.amount} onChangeText={(v) => setExpForm({ ...expForm, amount: v })} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={[styles.addRowBtn, { flex: 1, backgroundColor: THEME.textMuted }]} onPress={() => setExpModal(false)}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.addRowBtn, { flex: 1 }]} onPress={handleAddExpense}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!khPayModal} transparent animationType="fade" onRequestClose={() => setKhPayModal(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Receive Payment — {khPayModal?.name}</Text>
            <TextInput style={styles.input} placeholder="Amount Received" keyboardType="numeric" value={khPayAmt} onChangeText={setKhPayAmt} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={[styles.addRowBtn, { flex: 1, backgroundColor: THEME.textMuted }]} onPress={() => setKhPayModal(null)}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.addRowBtn, { flex: 1, backgroundColor: THEME.green }]} onPress={handleKhataPayment}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!stkModal} transparent animationType="fade" onRequestClose={() => setStkModal(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>{stkMode === 'add' ? 'Add Stock' : 'Consume Stock'} — {stkModal?.name}</Text>
            <TextInput style={styles.input} placeholder={`Quantity (${stkModal?.unit || ''})`} keyboardType="numeric" value={stkQty} onChangeText={setStkQty} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={[styles.addRowBtn, { flex: 1, backgroundColor: THEME.textMuted }]} onPress={() => setStkModal(null)}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.addRowBtn, { flex: 1 }]} onPress={handleAdjustStock}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Update</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.bg },
  profileBanner: { backgroundColor: THEME.navy, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  profileName: { color: '#fff', fontSize: 15, fontWeight: '800' },
  profileSub: { color: '#cbd5e1', fontSize: 11.5, marginTop: 2 },
  logoutBtn: { backgroundColor: THEME.danger, padding: 10, borderRadius: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  hubCard: { width: '48%', backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: THEME.border, gap: 10, alignItems: 'flex-start' },
  hubIconBox: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  hubLabel: { fontSize: 13.5, fontWeight: '800', color: THEME.text },
  subHeader: { backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: THEME.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  subTitle: { fontSize: 15, fontWeight: '800', color: THEME.text },
  listCard: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: THEME.border, gap: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  muted: { fontSize: 12, color: THEME.textMuted },
  miniBtn: { backgroundColor: THEME.primary, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  addRowBtn: { backgroundColor: THEME.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 10 },
  input: { borderWidth: 1, borderColor: THEME.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#f8fafc', marginBottom: 8 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 18 },
  modal: { backgroundColor: '#fff', borderRadius: 14, padding: 16, gap: 8 },
  modalTitle: { fontSize: 16, fontWeight: '800', marginBottom: 4 },
})
