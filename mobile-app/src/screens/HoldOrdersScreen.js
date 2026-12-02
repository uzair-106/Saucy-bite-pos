import React, { useState, useMemo } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  Modal,
  ActivityIndicator,
} from 'react-native'
import {
  RefreshCw,
  Edit3,
  CheckCircle2,
  Ban,
  Banknote,
  CreditCard,
  BookOpen,
  X,
} from 'lucide-react-native'
import { useApp } from '../context/AppContext'
import { apiRequest } from '../services/api'
import { THEME, CURRENCY } from '../constants/theme'
import { formatMoney, getElapsedTimeString, getRoleFlags } from '../utils/helpers'

export default function HoldOrdersScreen({ onSwitchToPos }) {
  const {
    user,
    holdOrders,
    tableSelectionEnabled,
    khataCustomers,
    loadOrderForEdit,
    settleHeldOrder,
    loadAllPosData,
    nowTick,
    showToast,
  } = useApp()

  const { isAdmin } = getRoleFlags(user)
  const [filter, setFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [settleOrder, setSettleOrder] = useState(null)
  const [payMethod, setPayMethod] = useState('Cash')
  const [khataId, setKhataId] = useState('')
  const [cancelTarget, setCancelTarget] = useState(null)
  const [cancelReason, setCancelReason] = useState('')
  const [busy, setBusy] = useState(false)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return holdOrders.filter((o) => {
      const fOk = filter === 'All' || (o.order_type || '').toLowerCase() === filter.toLowerCase()
      const qOk =
        !q ||
        String(o.order_number || o.slip_number || o.id).toLowerCase().includes(q) ||
        (o.table_number || '').toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q)
      return fOk && qOk
    })
  }, [holdOrders, filter, search])

  const handleSettleConfirm = async () => {
    if (!settleOrder) return
    if (payMethod === 'Khata' && !khataId && !settleOrder.khata_customer_id) {
      showToast('Select a Khata customer first.', 'warning')
      return
    }
    setBusy(true)
    try {
      await settleHeldOrder(settleOrder.id, payMethod, payMethod === 'Khata' ? (khataId || settleOrder.khata_customer_id) : null)
      showToast('Order settled & table released!', 'success')
      setSettleOrder(null)
    } catch (err) {
      showToast(err.message || 'Failed to settle order', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const handleCancelOrVoid = async () => {
    if (!cancelTarget) return
    setBusy(true)
    try {
      if (isAdmin) {
        await apiRequest(`/api/orders/${cancelTarget.id}/void`, {
          method: 'PATCH',
          body: { type: 'Cancelled', reason: cancelReason || 'Voided from Android App' },
        })
        showToast('Order cancelled', 'success')
      } else {
        await apiRequest(`/api/orders/${cancelTarget.id}/request-cancel`, {
          method: 'PATCH',
          body: { reason: cancelReason || 'Cancel requested from Android App' },
        })
        showToast('Cancellation request sent to Admin', 'info')
      }
      setCancelTarget(null)
      setCancelReason('')
      loadAllPosData()
    } catch (err) {
      showToast(err.message || 'Action failed', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search #, Table, Customer..."
          value={search}
          onChangeText={setSearch}
        />
        <TouchableOpacity style={styles.refreshBtn} onPress={loadAllPosData}>
          <RefreshCw size={16} color={THEME.navy} />
        </TouchableOpacity>
      </View>

      <View style={styles.filterRow}>
        {['All', 'Dine-in', 'Takeaway', 'Delivery'].map((f) => {
          const active = filter === f
          return (
            <TouchableOpacity key={f} style={[styles.filterChip, active && styles.filterChipActive]} onPress={() => setFilter(f)}>
              <Text style={[styles.filterText, active && { color: '#fff' }]}>{f}</Text>
            </TouchableOpacity>
          )
        })}
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        {filtered.length === 0 ? (
          <Text style={styles.empty}>No active held orders.</Text>
        ) : (
          filtered.map((o) => (
            <View key={o.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.orderNum}>
                    #{o.order_number || o.slip_number || String(o.id).slice(0, 6)} • {o.order_type}
                  </Text>
                  {o.is_edited ? (
                    <View style={styles.tBadge}>
                      <Text style={styles.tBadgeText}>T</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.amount}>{formatMoney(o.grand_total, CURRENCY)}</Text>
              </View>

              <Text style={styles.meta}>
                {tableSelectionEnabled && o.table_number ? `${o.table_number} • ` : ''}
                {o.customer_name ? `${o.customer_name} • ` : ''}
                {getElapsedTimeString(o.created_at, nowTick)}
              </Text>

              {Array.isArray(o.items) && o.items.length > 0 && (
                <View style={styles.itemsBox}>
                  {o.items.map((it, idx) => (
                    <Text key={idx} style={styles.itemLine}>
                      {it.qty}x {it.item_name} — {formatMoney(it.qty * it.unit_price, CURRENCY)}
                    </Text>
                  ))}
                </View>
              )}

              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: '#f1f5f9' }]}
                  onPress={() => {
                    loadOrderForEdit(o)
                    onSwitchToPos()
                  }}
                >
                  <Edit3 size={14} color={THEME.navy} />
                  <Text style={[styles.btnText, { color: THEME.navy }]}>Edit</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: THEME.success }]}
                  onPress={() => {
                    setPayMethod(o.khata_customer_id ? 'Khata' : 'Cash')
                    setKhataId(o.khata_customer_id ? String(o.khata_customer_id) : '')
                    setSettleOrder(o)
                  }}
                >
                  <CheckCircle2 size={14} color="#fff" />
                  <Text style={styles.btnText}>Pay & Settle</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: '#fee2e2', flex: 0.55 }]}
                  onPress={() => setCancelTarget(o)}
                >
                  <Ban size={14} color={THEME.danger} />
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Pay & Settle Modal */}
      <Modal visible={!!settleOrder} transparent animationType="fade" onRequestClose={() => setSettleOrder(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Pay & Settle Order</Text>
              <TouchableOpacity onPress={() => setSettleOrder(null)}><X size={20} color={THEME.textMuted} /></TouchableOpacity>
            </View>
            <Text style={{ fontSize: 16, fontWeight: '900', color: THEME.primary, marginBottom: 12 }}>
              Total: {formatMoney(settleOrder?.grand_total, CURRENCY)}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              {[
                { id: 'Cash', Icon: Banknote },
                { id: 'Online', Icon: CreditCard },
                { id: 'Khata', Icon: BookOpen },
              ].map(({ id, Icon }) => (
                <TouchableOpacity
                  key={id}
                  style={[styles.payOption, payMethod === id && { backgroundColor: THEME.primary }]}
                  onPress={() => setPayMethod(id)}
                >
                  <Icon size={14} color={payMethod === id ? '#fff' : THEME.text} />
                  <Text style={{ fontWeight: '700', color: payMethod === id ? '#fff' : THEME.text }}>{id}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {payMethod === 'Khata' && (
              <ScrollView style={{ maxHeight: 130, marginBottom: 12 }}>
                {khataCustomers.map((k) => (
                  <TouchableOpacity
                    key={k.id}
                    style={[styles.khataOpt, String(khataId) === String(k.id) && { backgroundColor: '#dcfce7' }]}
                    onPress={() => setKhataId(String(k.id))}
                  >
                    <Text style={{ fontWeight: '700' }}>{k.name}</Text>
                    <Text style={{ fontSize: 11.5 }}>{formatMoney(k.balance || 0, CURRENCY)}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
            <TouchableOpacity style={styles.confirmBtn} onPress={handleSettleConfirm} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>Confirm Pay & Release</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Cancel / Void Modal */}
      <Modal visible={!!cancelTarget} transparent animationType="fade" onRequestClose={() => setCancelTarget(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>{isAdmin ? 'Void / Cancel Order' : 'Request Cancellation'}</Text>
              <TouchableOpacity onPress={() => setCancelTarget(null)}><X size={20} color={THEME.textMuted} /></TouchableOpacity>
            </View>
            <TextInput
              style={styles.reasonInput}
              placeholder="Reason..."
              value={cancelReason}
              onChangeText={setCancelReason}
            />
            <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: THEME.danger }]} onPress={handleCancelOrVoid} disabled={busy}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>{isAdmin ? 'Cancel Order' : 'Send Cancel Request'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.bg },
  topBar: { flexDirection: 'row', gap: 8, padding: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: THEME.border },
  searchInput: { flex: 1, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: THEME.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, fontSize: 13 },
  refreshBtn: { padding: 9, backgroundColor: '#f1f5f9', borderRadius: 8, justifyContent: 'center' },
  filterRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
  filterChip: { flex: 1, paddingVertical: 6, borderRadius: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: THEME.border, alignItems: 'center' },
  filterChipActive: { backgroundColor: THEME.primary, borderColor: THEME.primary },
  filterText: { fontSize: 12, fontWeight: '700', color: THEME.text },
  list: { padding: 12, gap: 10 },
  empty: { textAlign: 'center', color: THEME.textMuted, marginTop: 30 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: THEME.border, gap: 6 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { fontSize: 14, fontWeight: '800', color: THEME.text },
  tBadge: { backgroundColor: THEME.yellow, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  tBadgeText: { fontSize: 10.5, fontWeight: '900', color: THEME.navy },
  amount: { fontSize: 15, fontWeight: '900', color: THEME.primary },
  meta: { fontSize: 12, color: THEME.textMuted, fontWeight: '600' },
  itemsBox: { backgroundColor: '#f8fafc', padding: 8, borderRadius: 8, gap: 2 },
  itemLine: { fontSize: 12, color: THEME.text },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 18 },
  modal: { backgroundColor: '#fff', borderRadius: 14, padding: 16 },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  payOption: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, backgroundColor: '#f1f5f9', borderRadius: 8 },
  khataOpt: { flexDirection: 'row', justifyContent: 'space-between', padding: 8, borderBottomWidth: 1, borderBottomColor: THEME.border },
  confirmBtn: { backgroundColor: THEME.success, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  reasonInput: { borderWidth: 1, borderColor: THEME.border, borderRadius: 8, padding: 10, marginBottom: 12 },
})
