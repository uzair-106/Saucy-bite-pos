import React, { useEffect, useState, useCallback } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native'
import { RefreshCw, TrendingUp, Receipt, Users, LineChart } from 'lucide-react-native'
import { apiRequest } from '../services/api'
import { THEME, CURRENCY } from '../constants/theme'
import { formatMoney } from '../utils/helpers'

export default function DashboardScreen() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest('/api/stats')
      setStats(data)
    } catch (_) {
      setStats(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const cards = [
    { label: 'Total Sale', value: formatMoney(stats?.totalSale || 0, CURRENCY), sub: `Yesterday: ${formatMoney(stats?.yesterdaySale || 0, CURRENCY)}`, Icon: TrendingUp, color: THEME.primary },
    { label: 'Net Profit', value: formatMoney(stats?.netProfit || 0, CURRENCY), sub: `Product Cost: ${formatMoney(stats?.totalProductCost || 0, CURRENCY)}`, Icon: LineChart, color: THEME.success },
    { label: 'Total Orders', value: String(stats?.totalOrders || 0), sub: `Yesterday: ${stats?.yesterdayOrders || 0}`, Icon: Receipt, color: THEME.blue },
    { label: 'Guests Today', value: String(stats?.guestsToday || 0), sub: `Target: ${formatMoney(stats?.targetRevenue || 0, CURRENCY)}`, Icon: Users, color: THEME.warning },
  ]

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Dashboard Overview</Text>
        <TouchableOpacity style={styles.refreshBtn} onPress={load}>
          <RefreshCw size={15} color={THEME.navy} />
          <Text style={{ fontWeight: '700', fontSize: 12 }}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={THEME.primary} style={{ marginTop: 30 }} />
      ) : (
        <>
          <View style={styles.grid}>
            {cards.map((c) => {
              const Icon = c.Icon
              return (
                <View key={c.label} style={styles.statCard}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.cardLabel}>{c.label}</Text>
                    <Icon size={18} color={c.color} />
                  </View>
                  <Text style={styles.cardVal}>{c.value}</Text>
                  <Text style={styles.cardSub}>{c.sub}</Text>
                </View>
              )
            })}
          </View>

          {Array.isArray(stats?.topSellingItems) && stats.topSellingItems.length > 0 && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Top Selling Items Today</Text>
              {stats.topSellingItems.slice(0, 8).map((it, idx) => (
                <View key={idx} style={styles.row}>
                  <Text style={{ fontWeight: '700', flex: 1 }}>{idx + 1}. {it.item_name}</Text>
                  <Text style={{ color: THEME.textMuted, marginRight: 10 }}>x{it.total_qty}</Text>
                  <Text style={{ fontWeight: '800', color: THEME.primary }}>{formatMoney(it.total_sales || 0, CURRENCY)}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.bg },
  content: { padding: 12, gap: 12 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '900', color: THEME.text },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: THEME.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCard: { width: '48%', backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: THEME.border, gap: 4 },
  cardLabel: { fontSize: 12, fontWeight: '700', color: THEME.textMuted },
  cardVal: { fontSize: 18, fontWeight: '900', color: THEME.text },
  cardSub: { fontSize: 11, color: THEME.textMuted },
  sectionCard: { backgroundColor: '#fff', borderRadius: 12, padding: 14, borderWidth: 1, borderColor: THEME.border },
  sectionTitle: { fontSize: 14.5, fontWeight: '800', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
})
