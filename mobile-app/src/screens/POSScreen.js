import React, { useState, useMemo } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  FlatList,
  Image,
  Modal,
  ActivityIndicator,
} from 'react-native'
import {
  ArrowLeft,
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  ClipboardList,
  CheckCircle2,
  X,
  Banknote,
  CreditCard,
  BookOpen,
  Clock,
  Bookmark,
  Save,
  Settings2,
} from 'lucide-react-native'
import { useApp } from '../context/AppContext'
import { resolveImageUrl, apiRequest } from '../services/api'
import { THEME, CURRENCY } from '../constants/theme'
import { parseSizeOpt, getElapsedTimeString, formatMoney, generateUuid, getRoleFlags } from '../utils/helpers'

export default function POSScreen() {
  const {
    user,
    categories,
    items,
    tables,
    setTables,
    tableSelectionEnabled,
    showTableSelection,
    setShowTableSelection,
    showMenuImages,
    holdOrders,
    savedOrders,
    khataCustomers,
    posSettings,
    singleItemBehavior,
    cart,
    setCart,
    editingOrderId,
    orderType,
    handleOrderTypeChange,
    tableNumber,
    customerName,
    setCustomerName,
    customerPhone,
    setCustomerPhone,
    customerAddress,
    setCustomerAddress,
    deliveryBoy,
    setDeliveryBoy,
    orderNote,
    setOrderNote,
    selectedKhataCustomer,
    setSelectedKhataCustomer,
    discountVal,
    setDiscountVal,
    discountMode,
    setDiscountMode,
    addToCart,
    updateQty,
    clearCart,
    selectTable,
    submitOrder,
    loadAllPosData,
    nowTick,
    showToast,
  } = useApp()

  const { isAdmin } = getRoleFlags(user)
  const isDiscountEditable = isAdmin || posSettings?.allowDiscountEdit !== false

  const [activeCategory, setActiveCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [sizeModalItem, setSizeModalItem] = useState(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [savedModalOpen, setSavedModalOpen] = useState(false)
  const [confirmMode, setConfirmMode] = useState(null) // null | 'Hold' | 'Settle'
  const [payMethod, setPayMethod] = useState('Cash')
  const [receivedAmt, setReceivedAmt] = useState('')
  const [busy, setBusy] = useState(false)

  // Admin Table Manager modal
  const [tableMgrOpen, setTableMgrOpen] = useState(false)
  const [newTableName, setNewTableName] = useState('')

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((i) => {
      const catOk = activeCategory === 'All' || i.category_name === activeCategory || i.category === activeCategory
      const qOk = !q || i.name.toLowerCase().includes(q)
      return catOk && qOk
    })
  }, [items, activeCategory, search])

  const sortedTables = useMemo(
    () => [...tables].sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0)),
    [tables]
  )

  const subtotal = useMemo(() => cart.reduce((s, c) => s + c.price * c.qty, 0), [cart])
  const rawDisc = parseFloat(discountVal) || 0
  const discountAmt = Math.max(0, Math.min(subtotal, discountMode === 'percent' ? (subtotal * rawDisc) / 100 : rawDisc))
  const finalTotal = Math.max(0, subtotal - discountAmt)
  const totalCount = cart.reduce((s, c) => s + c.qty, 0)

  const handleProductPress = (item) => {
    const opts =
      item.size_options && item.size_options.length > 0
        ? item.size_options.map((s) => parseSizeOpt(s, item.price))
        : [{ name: 'Regular', price: parseFloat(item.price) || 0 }]
    if (opts.length > 1 || singleItemBehavior === 'popup') {
      setSizeModalItem({ ...item, opts })
    } else {
      addToCart(item, opts[0])
    }
  }

  const handleSaveDraft = async () => {
    if (cart.length === 0) return
    try {
      await apiRequest('/api/saved-orders', {
        method: 'POST',
        body: {
          items: cart,
          customer_info: {
            name: customerName,
            phone: customerPhone,
            address: customerAddress,
            orderType,
            tableNumber: orderType === 'Dine-in' && tableSelectionEnabled ? tableNumber : '',
            deliveryBoy,
            orderNote,
          },
          discount_mode: discountMode,
          discount_val: discountVal,
          total_amount: finalTotal,
          idempotency_key: generateUuid(),
        },
      })
      showToast('Draft saved!', 'success')
      loadAllPosData()
    } catch (err) {
      showToast(err.message || 'Could not save draft', 'danger')
    }
  }

  const handleRestoreDraft = async (draft) => {
    setCart(draft.items || [])
    const ci = draft.customer_info || {}
    handleOrderTypeChange(ci.orderType || 'Dine-in')
    setCustomerName(ci.name || '')
    setCustomerPhone(ci.phone || '')
    setCustomerAddress(ci.address || '')
    setDeliveryBoy(ci.deliveryBoy || '')
    setOrderNote(ci.orderNote || '')
    setDiscountMode(draft.discount_mode || 'amount')
    setDiscountVal(draft.discount_val || '')
    setSavedModalOpen(false)
    setCartOpen(true)
    apiRequest(`/api/saved-orders/${draft.id}`, { method: 'DELETE' }).then(loadAllPosData).catch(() => {})
  }

  const handleAddTable = async () => {
    const name = newTableName.trim()
    if (!name) return
    const next = [...tables, { id: Date.now(), name, capacity: 4, floor: 'Main Hall', orderIndex: tables.length + 1 }]
    setTables(next)
    setNewTableName('')
    try {
      await apiRequest('/api/settings/restaurant_tables', { method: 'POST', body: next })
      showToast(`Added ${name}`, 'success')
    } catch (err) {
      showToast(err.message || 'Failed saving table', 'danger')
    }
  }

  const handleDeleteTable = async (id) => {
    const next = tables.filter((t) => t.id !== id).map((t, idx) => ({ ...t, orderIndex: idx + 1 }))
    setTables(next)
    try {
      await apiRequest('/api/settings/restaurant_tables', { method: 'POST', body: next })
      showToast('Table removed', 'info')
    } catch (_) {}
  }

  const handleSubmitOrder = async (mode, withPrint = false) => {
    if (mode === 'Settle' && payMethod === 'Khata' && !selectedKhataCustomer) {
      showToast('Select a Khata customer first.', 'warning')
      return
    }
    setBusy(true)
    try {
      await submitOrder({
        status: mode === 'Hold' ? 'Hold' : 'Completed',
        paymentMethod: mode === 'Hold' ? 'Hold' : payMethod,
        printTicket: withPrint,
      })
      showToast(
        mode === 'Hold'
          ? editingOrderId
            ? 'Table order updated!'
            : 'Order placed into Live Orders!'
          : 'Payment settled & order completed!',
        'success'
      )
      setConfirmMode(null)
      setCartOpen(false)
      setReceivedAmt('')
    } catch (err) {
      showToast(err.message || 'Order failed', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const isViewingTables = showTableSelection && orderType === 'Dine-in' && tableSelectionEnabled

  return (
    <View style={styles.root}>
      {/* Top Bar: Order Types & Back to Tables */}
      <View style={styles.controlsBar}>
        <View style={styles.orderTypeRow}>
          {['Dine-in', 'Takeaway', 'Delivery'].map((t) => {
            const active = orderType === t
            return (
              <TouchableOpacity
                key={t}
                style={[styles.typeChip, active && styles.typeChipActive]}
                onPress={() => handleOrderTypeChange(t)}
              >
                <Text style={[styles.typeChipText, active && styles.typeChipTextActive]}>{t}</Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <View style={styles.rightControls}>
          {orderType === 'Dine-in' && tableSelectionEnabled && !showTableSelection && (
            <TouchableOpacity style={styles.backTablesBtn} onPress={() => setShowTableSelection(true)}>
              <ArrowLeft size={14} color={THEME.primaryDark} />
              <Text style={styles.backTablesText}>
                Back to Tables{tableNumber ? ` (${tableNumber})` : ''}
              </Text>
            </TouchableOpacity>
          )}
          {isViewingTables && tableNumber ? (
            <TouchableOpacity style={styles.returnMenuBtn} onPress={() => setShowTableSelection(false)}>
              <Text style={styles.returnMenuText}>Menu ({tableNumber}) →</Text>
            </TouchableOpacity>
          ) : null}
          {isViewingTables && isAdmin && (
            <TouchableOpacity style={styles.iconCircle} onPress={() => setTableMgrOpen(true)}>
              <Settings2 size={16} color={THEME.navy} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* BODY: Either Dine-In Table Selection OR Menu Items */}
      {isViewingTables ? (
        <ScrollView contentContainerStyle={styles.tableScroll}>
          <View style={styles.tableSummaryRow}>
            <Text style={styles.tableHeaderTitle}>Select Dine-In Table</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Text style={[styles.countPill, { color: THEME.green }]}>
                ● {sortedTables.filter((t) => !holdOrders.some((o) => o.order_type === 'Dine-in' && o.table_number === t.name)).length} Available
              </Text>
              <Text style={[styles.countPill, { color: THEME.blue }]}>
                ● {sortedTables.filter((t) => holdOrders.some((o) => o.order_type === 'Dine-in' && o.table_number === t.name)).length} Booked
              </Text>
            </View>
          </View>

          <View style={styles.tableGrid}>
            {sortedTables.map((tbl) => {
              const activeOrder = holdOrders.find(
                (o) => o.order_type === 'Dine-in' && o.table_number === tbl.name
              )
              const isOccupied = !!activeOrder
              const isSelected = tableNumber === tbl.name
              return (
                <TouchableOpacity
                  key={tbl.id}
                  style={[
                    styles.tableCard,
                    isOccupied ? styles.tableCardOccupied : styles.tableCardAvailable,
                    isSelected && styles.tableCardSelected,
                  ]}
                  onPress={() => selectTable(tbl)}
                  activeOpacity={0.85}
                >
                  {isOccupied && activeOrder?.is_edited ? (
                    <View style={styles.editedTBadge}>
                      <Text style={styles.editedTText}>T</Text>
                    </View>
                  ) : null}
                  <Text style={styles.tableName}>{tbl.name}</Text>
                  {isOccupied ? (
                    <>
                      <View style={styles.bookedPill}>
                        <Text style={styles.bookedPillText}>Booked</Text>
                      </View>
                      <Text style={styles.timerText}>
                        {getElapsedTimeString(activeOrder.created_at, nowTick)}
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.availableText}>Available</Text>
                  )}
                </TouchableOpacity>
              )
            })}
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          {/* Search & Category Tabs */}
          <View style={styles.searchWrap}>
            <Search size={16} color={THEME.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search menu items..."
              value={search}
              onChangeText={setSearch}
            />
            {search ? (
              <TouchableOpacity onPress={() => setSearch('')}>
                <X size={16} color={THEME.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catBar} contentContainerStyle={{ gap: 6, paddingHorizontal: 12 }}>
            {['All', ...categories.map((c) => c.name)].map((cat) => {
              const active = activeCategory === cat
              return (
                <TouchableOpacity
                  key={cat}
                  style={[styles.catChip, active && styles.catChipActive]}
                  onPress={() => setActiveCategory(cat)}
                >
                  <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{cat}</Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>

          <FlatList
            data={filteredItems}
            keyExtractor={(item) => String(item.id)}
            numColumns={2}
            contentContainerStyle={styles.menuGrid}
            columnWrapperStyle={{ gap: 10 }}
            renderItem={({ item }) => {
              const opts =
                item.size_options && item.size_options.length > 0
                  ? item.size_options.map((s) => parseSizeOpt(s, item.price))
                  : [{ name: 'Regular', price: parseFloat(item.price) || 0 }]
              const minPrice = Math.min(...opts.map((o) => o.price))
              return (
                <TouchableOpacity
                  style={styles.productCard}
                  onPress={() => handleProductPress(item)}
                  activeOpacity={0.85}
                >
                  {showMenuImages && item.image_url ? (
                    <Image
                      source={{ uri: resolveImageUrl(item.image_url) }}
                      style={styles.productImg}
                      resizeMode="cover"
                    />
                  ) : null}
                  <Text style={styles.productName} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <View style={styles.productBottom}>
                    <Text style={styles.productPrice}>{formatMoney(minPrice, CURRENCY)}</Text>
                    <View style={styles.addBtn}>
                      <Plus size={14} color="#fff" />
                    </View>
                  </View>
                </TouchableOpacity>
              )
            }}
            ListEmptyComponent={
              <Text style={styles.emptyText}>No matching menu items found.</Text>
            }
          />
        </View>
      )}

      {/* Floating Cart Bar */}
      {(totalCount > 0 || editingOrderId) && (
        <TouchableOpacity style={styles.floatingCartBar} onPress={() => setCartOpen(true)} activeOpacity={0.9}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={styles.cartBadge}>
              <ShoppingCart size={16} color="#fff" />
              <Text style={styles.cartBadgeText}>{totalCount}</Text>
            </View>
            <View>
              <Text style={styles.floatingCartTitle}>
                {editingOrderId ? 'Editing Table Order' : 'View Order Cart'}
              </Text>
              <Text style={styles.floatingCartSub}>
                {orderType}
                {tableSelectionEnabled && orderType === 'Dine-in' && tableNumber ? ` • ${tableNumber}` : ''}
              </Text>
            </View>
          </View>
          <Text style={styles.floatingCartTotal}>{formatMoney(finalTotal, CURRENCY)} →</Text>
        </TouchableOpacity>
      )}

      {/* Size Options Modal */}
      <Modal visible={!!sizeModalItem} transparent animationType="fade" onRequestClose={() => setSizeModalItem(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>{sizeModalItem?.name}</Text>
              <TouchableOpacity onPress={() => setSizeModalItem(null)}>
                <X size={20} color={THEME.textMuted} />
              </TouchableOpacity>
            </View>
            <View style={{ gap: 8 }}>
              {(sizeModalItem?.opts || []).map((opt) => (
                <TouchableOpacity
                  key={opt.name}
                  style={styles.sizeOptionBtn}
                  onPress={() => {
                    addToCart(sizeModalItem, opt)
                    setSizeModalItem(null)
                  }}
                >
                  <Text style={styles.sizeName}>{opt.name}</Text>
                  <Text style={styles.sizePrice}>{formatMoney(opt.price, CURRENCY)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* Cart & Order Sheet Modal */}
      <Modal visible={cartOpen} animationType="slide" onRequestClose={() => setCartOpen(false)}>
        <View style={styles.cartModalRoot}>
          <View style={styles.cartModalHead}>
            <View>
              <Text style={styles.cartModalTitle}>
                {editingOrderId ? 'Editing Order' : 'Order Cart'} ({totalCount} items)
              </Text>
              {tableSelectionEnabled && orderType === 'Dine-in' && (
                <Text style={styles.cartTableMeta}>
                  {tableNumber ? `Dine-In • ${tableNumber}` : 'Dine-In • Select Table from Table Screen'}
                </Text>
              )}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TouchableOpacity style={styles.savedChip} onPress={() => setSavedModalOpen(true)}>
                <Bookmark size={13} color={THEME.blue} />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: THEME.blue }}>
                  Saved ({savedOrders.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setCartOpen(false)} style={{ padding: 6 }}>
                <X size={22} color={THEME.text} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 10 }}>
            {cart.map((c) => (
              <View key={c.cartId} style={styles.cartItemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cartItemName}>{c.name}</Text>
                  <Text style={styles.cartItemSub}>
                    {formatMoney(c.price, CURRENCY)} × {c.qty} = {formatMoney(c.price * c.qty, CURRENCY)}
                  </Text>
                </View>
                <View style={styles.qtyGroup}>
                  <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQty(c.cartId, -1)}>
                    <Minus size={14} color={THEME.text} />
                  </TouchableOpacity>
                  <Text style={styles.qtyNum}>{c.qty}</Text>
                  <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQty(c.cartId, 1)}>
                    <Plus size={14} color={THEME.text} />
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.qtyBtn, { backgroundColor: '#fee2e2' }]} onPress={() => updateQty(c.cartId, -c.qty)}>
                    <Trash2 size={14} color={THEME.danger} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}

            {cart.length > 0 && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <TouchableOpacity style={styles.draftBtn} onPress={handleSaveDraft}>
                  <Save size={14} color={THEME.blue} />
                  <Text style={{ color: THEME.blue, fontWeight: '700', fontSize: 12.5 }}>Save Draft</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.draftBtn, { backgroundColor: '#fee2e2', borderColor: '#fecaca' }]}
                  onPress={() => {
                    clearCart()
                    setCartOpen(false)
                  }}
                >
                  <Trash2 size={14} color={THEME.danger} />
                  <Text style={{ color: THEME.danger, fontWeight: '700', fontSize: 12.5 }}>
                    {editingOrderId ? 'Cancel Edit' : 'Clear Cart'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Customer / Order Fields (No table selector here per workflow rule) */}
            <View style={styles.formSection}>
              <TextInput
                style={styles.formInput}
                placeholder="Customer Name (Optional)"
                value={customerName}
                onChangeText={setCustomerName}
              />
              {(orderType === 'Delivery' || orderType === 'Takeaway') && (
                <TextInput
                  style={styles.formInput}
                  placeholder="Phone Number"
                  keyboardType="phone-pad"
                  value={customerPhone}
                  onChangeText={setCustomerPhone}
                />
              )}
              {orderType === 'Delivery' && (
                <>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Delivery Address"
                    value={customerAddress}
                    onChangeText={setCustomerAddress}
                  />
                  <TextInput
                    style={styles.formInput}
                    placeholder="Delivery Boy Name"
                    value={deliveryBoy}
                    onChangeText={setDeliveryBoy}
                  />
                </>
              )}
              <TextInput
                style={styles.formInput}
                placeholder="Order Note (e.g. Less spicy)"
                value={orderNote}
                onChangeText={setOrderNote}
              />

              {isDiscountEditable && (
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    style={[styles.formInput, { flex: 1, marginBottom: 0 }]}
                    placeholder={`Discount (${discountMode === 'percent' ? '%' : CURRENCY})`}
                    keyboardType="numeric"
                    value={discountVal}
                    onChangeText={setDiscountVal}
                  />
                  <TouchableOpacity
                    style={[styles.modePill, discountMode === 'amount' && styles.modePillActive]}
                    onPress={() => setDiscountMode('amount')}
                  >
                    <Text style={[styles.modePillText, discountMode === 'amount' && { color: '#fff' }]}>{CURRENCY}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modePill, discountMode === 'percent' && styles.modePillActive]}
                    onPress={() => setDiscountMode('percent')}
                  >
                    <Text style={[styles.modePillText, discountMode === 'percent' && { color: '#fff' }]}>%</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </ScrollView>

          {/* Sticky Totals & Separate Place Order vs Pay & Settle Actions */}
          <View style={styles.cartFooter}>
            <View style={styles.totalRow}>
              <Text style={{ color: THEME.textMuted, fontWeight: '600' }}>Subtotal</Text>
              <Text style={{ fontWeight: '700' }}>{formatMoney(subtotal, CURRENCY)}</Text>
            </View>
            {discountAmt > 0 && (
              <View style={styles.totalRow}>
                <Text style={{ color: THEME.danger, fontWeight: '600' }}>Discount</Text>
                <Text style={{ color: THEME.danger, fontWeight: '700' }}>-{formatMoney(discountAmt, CURRENCY)}</Text>
              </View>
            )}
            <View style={[styles.totalRow, { marginTop: 4, marginBottom: 10 }]}>
              <Text style={{ fontSize: 17, fontWeight: '900' }}>TOTAL</Text>
              <Text style={{ fontSize: 18, fontWeight: '900', color: THEME.primary }}>{formatMoney(finalTotal, CURRENCY)}</Text>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: THEME.navy, flex: 1 }]}
                disabled={cart.length === 0 || busy}
                onPress={() => setConfirmMode('Hold')}
              >
                <ClipboardList size={17} color="#fff" />
                <Text style={styles.actionBtnText}>Place Order</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: THEME.success, flex: 1.25 }]}
                disabled={cart.length === 0 || busy}
                onPress={() => {
                  setPayMethod(selectedKhataCustomer ? 'Khata' : 'Cash')
                  setConfirmMode('Settle')
                }}
              >
                <CheckCircle2 size={17} color="#fff" />
                <Text style={styles.actionBtnText}>Pay & Settle</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Confirm Place Order / Pay & Settle Modal */}
      <Modal visible={!!confirmMode} transparent animationType="fade" onRequestClose={() => setConfirmMode(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>
                {confirmMode === 'Hold' ? 'Confirm Place Order' : 'Pay & Settle Order'}
              </Text>
              <TouchableOpacity onPress={() => setConfirmMode(null)}>
                <X size={20} color={THEME.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.summaryBanner}>
              <Text style={{ fontWeight: '700', color: THEME.text }}>Payable Total</Text>
              <Text style={{ fontSize: 18, fontWeight: '900', color: THEME.primary }}>{formatMoney(finalTotal, CURRENCY)}</Text>
            </View>

            {confirmMode === 'Settle' && (
              <>
                <Text style={styles.subLabel}>Select Payment Method</Text>
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                  {[
                    { id: 'Cash', Icon: Banknote },
                    { id: 'Online', Icon: CreditCard },
                    { id: 'Pending', Icon: Clock },
                    { id: 'Khata', Icon: BookOpen },
                  ].map(({ id, Icon }) => {
                    const active = payMethod === id
                    return (
                      <TouchableOpacity
                        key={id}
                        style={[styles.payChip, active && styles.payChipActive]}
                        onPress={() => setPayMethod(id)}
                      >
                        <Icon size={14} color={active ? '#fff' : THEME.text} />
                        <Text style={[styles.payChipText, active && { color: '#fff' }]}>{id}</Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>

                {payMethod === 'Khata' && (
                  <ScrollView style={{ maxHeight: 130, marginBottom: 10, borderWidth: 1, borderColor: '#bbf7d0', borderRadius: 8, padding: 6 }}>
                    {khataCustomers.map((k) => {
                      const sel = selectedKhataCustomer?.id === k.id
                      return (
                        <TouchableOpacity
                          key={k.id}
                          style={[styles.khataRow, sel && { backgroundColor: '#dcfce7' }]}
                          onPress={() => setSelectedKhataCustomer(k)}
                        >
                          <Text style={{ fontWeight: '700', fontSize: 12.5 }}>{k.name}</Text>
                          <Text style={{ fontSize: 11.5, color: THEME.textMuted }}>
                            Bal: {formatMoney(k.balance || 0, CURRENCY)}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </ScrollView>
                )}

                {(payMethod === 'Cash' || payMethod === 'Online') && (
                  <View style={{ marginBottom: 10 }}>
                    <TextInput
                      style={styles.formInput}
                      placeholder="Cash Received (Optional)"
                      keyboardType="numeric"
                      value={receivedAmt}
                      onChangeText={setReceivedAmt}
                    />
                    {parseFloat(receivedAmt) > 0 && (
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: parseFloat(receivedAmt) >= finalTotal ? THEME.success : THEME.danger }}>
                        {parseFloat(receivedAmt) >= finalTotal
                          ? `Change Return: ${formatMoney(parseFloat(receivedAmt) - finalTotal, CURRENCY)}`
                          : `Due Balance: ${formatMoney(finalTotal - parseFloat(receivedAmt), CURRENCY)}`}
                      </Text>
                    )}
                  </View>
                )}
              </>
            )}

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: THEME.navyLight, flex: 1 }]}
                disabled={busy}
                onPress={() => handleSubmitOrder(confirmMode, false)}
              >
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.actionBtnText}>{confirmMode === 'Hold' ? 'Place Order' : 'Pay & Settle'}</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: THEME.primary, flex: 1.1 }]}
                disabled={busy}
                onPress={() => handleSubmitOrder(confirmMode, true)}
              >
                <Text style={styles.actionBtnText}>{confirmMode === 'Hold' ? 'Place & Print' : 'Settle & Print'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Saved Drafts Modal */}
      <Modal visible={savedModalOpen} transparent animationType="fade" onRequestClose={() => setSavedModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Saved Draft Orders</Text>
              <TouchableOpacity onPress={() => setSavedModalOpen(false)}>
                <X size={20} color={THEME.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 300 }}>
              {savedOrders.length === 0 ? (
                <Text style={{ color: THEME.textMuted, fontSize: 13 }}>No saved drafts yet.</Text>
              ) : (
                savedOrders.map((d) => (
                  <TouchableOpacity key={d.id} style={styles.draftItem} onPress={() => handleRestoreDraft(d)}>
                    <View>
                      <Text style={{ fontWeight: '800', fontSize: 13 }}>{d.reference_no}</Text>
                      <Text style={{ fontSize: 11.5, color: THEME.textMuted }}>
                        {d.item_count} items • {formatMoney(d.total_amount, CURRENCY)}
                      </Text>
                    </View>
                    <Text style={{ color: THEME.primary, fontWeight: '800', fontSize: 12 }}>Load →</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Admin Table Manager Modal */}
      <Modal visible={tableMgrOpen} transparent animationType="fade" onRequestClose={() => setTableMgrOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Manage Tables</Text>
              <TouchableOpacity onPress={() => setTableMgrOpen(false)}>
                <X size={20} color={THEME.textMuted} />
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <TextInput
                style={[styles.formInput, { flex: 1, marginBottom: 0 }]}
                placeholder="New table name (e.g. Table 5)"
                value={newTableName}
                onChangeText={setNewTableName}
              />
              <TouchableOpacity style={[styles.actionBtn, { backgroundColor: THEME.primary, paddingHorizontal: 14 }]} onPress={handleAddTable}>
                <Text style={styles.actionBtnText}>Add</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 260 }}>
              {sortedTables.map((t) => (
                <View key={t.id} style={styles.draftItem}>
                  <Text style={{ fontWeight: '700' }}>{t.name}</Text>
                  <TouchableOpacity onPress={() => handleDeleteTable(t.id)}>
                    <Trash2 size={16} color={THEME.danger} />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.bg },
  controlsBar: {
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
    gap: 8,
  },
  orderTypeRow: { flexDirection: 'row', gap: 6 },
  typeChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  typeChipActive: { backgroundColor: THEME.primary },
  typeChipText: { fontSize: 12.5, fontWeight: '700', color: THEME.text },
  typeChipTextActive: { color: '#fff' },
  rightControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  backTablesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  backTablesText: { fontSize: 12.5, fontWeight: '800', color: THEME.primaryDark },
  returnMenuBtn: {
    backgroundColor: THEME.navy,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  returnMenuText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  iconCircle: { padding: 6, backgroundColor: '#f1f5f9', borderRadius: 8 },
  tableScroll: { padding: 12, paddingBottom: 90 },
  tableSummaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  tableHeaderTitle: { fontSize: 15, fontWeight: '800', color: THEME.text },
  countPill: { fontSize: 12, fontWeight: '700' },
  tableGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tableCard: {
    width: '31%',
    minHeight: 102,
    borderRadius: 14,
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    elevation: 3,
  },
  tableCardAvailable: { backgroundColor: THEME.green },
  tableCardOccupied: { backgroundColor: THEME.blue },
  tableCardSelected: { borderWidth: 3, borderColor: '#fff' },
  editedTBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: THEME.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  editedTText: { color: THEME.navy, fontSize: 11, fontWeight: '900' },
  tableName: { color: '#fff', fontSize: 14.5, fontWeight: '800', textAlign: 'center' },
  bookedPill: {
    backgroundColor: 'rgba(255,255,255,0.24)',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 6,
    marginBottom: 4,
  },
  bookedPillText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },
  timerText: { color: '#fff', fontSize: 10, fontWeight: '700', textAlign: 'center' },
  availableText: { color: '#fff', fontSize: 11, fontWeight: '700', marginTop: 6 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    margin: 12,
    marginBottom: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    gap: 8,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 13.5 },
  catBar: { maxHeight: 40, marginBottom: 6 },
  catChip: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    justifyContent: 'center',
  },
  catChipActive: { backgroundColor: THEME.primary, borderColor: THEME.primary },
  catChipText: { fontSize: 12, fontWeight: '700', color: THEME.text },
  catChipTextActive: { color: '#fff' },
  menuGrid: { padding: 12, paddingBottom: 95, gap: 10 },
  productCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    justifyContent: 'space-between',
    gap: 6,
    elevation: 1,
  },
  productImg: { width: '100%', height: 90, borderRadius: 8, backgroundColor: '#f1f5f9' },
  productName: { fontSize: 13.5, fontWeight: '700', color: THEME.text },
  productBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  productPrice: { fontSize: 13, fontWeight: '800', color: THEME.primary },
  addBtn: {
    backgroundColor: THEME.primary,
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: { textAlign: 'center', color: THEME.textMuted, marginTop: 30, fontSize: 13 },
  floatingCartBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    backgroundColor: THEME.navy,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    elevation: 6,
  },
  cartBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.primary, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, gap: 5 },
  cartBadgeText: { color: '#fff', fontWeight: '900', fontSize: 13 },
  floatingCartTitle: { color: '#fff', fontWeight: '800', fontSize: 13.5 },
  floatingCartSub: { color: '#cbd5e1', fontSize: 11 },
  floatingCartTotal: { color: THEME.accent, fontWeight: '900', fontSize: 15 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16 },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: THEME.text },
  sizeOptionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: THEME.border,
  },
  sizeName: { fontWeight: '700', fontSize: 14 },
  sizePrice: { fontWeight: '800', fontSize: 14, color: THEME.primary },
  cartModalRoot: { flex: 1, backgroundColor: '#f8fafc' },
  cartModalHead: {
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cartModalTitle: { fontSize: 17, fontWeight: '900', color: THEME.text },
  cartTableMeta: { fontSize: 12, fontWeight: '700', color: THEME.blue, marginTop: 2 },
  savedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eff6ff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  cartItemRow: {
    backgroundColor: '#fff',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cartItemName: { fontWeight: '700', fontSize: 13.5, color: THEME.text },
  cartItemSub: { fontSize: 11.5, color: THEME.textMuted, marginTop: 2 },
  qtyGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyBtn: { width: 28, height: 28, borderRadius: 8, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  qtyNum: { fontWeight: '800', fontSize: 13.5, minWidth: 18, textAlign: 'center' },
  draftBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingVertical: 8,
    borderRadius: 10,
  },
  formSection: { backgroundColor: '#fff', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: THEME.border, marginTop: 6 },
  formInput: {
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: '#f8fafc',
    marginBottom: 8,
  },
  modePill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#f1f5f9' },
  modePillActive: { backgroundColor: THEME.primary },
  modePillText: { fontWeight: '800', fontSize: 12.5, color: THEME.text },
  cartFooter: {
    backgroundColor: '#fff',
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: THEME.border,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
  },
  actionBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  summaryBanner: {
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  subLabel: { fontSize: 12, fontWeight: '700', color: THEME.textMuted, marginBottom: 6 },
  payChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  payChipActive: { backgroundColor: THEME.primary },
  payChipText: { fontSize: 11.5, fontWeight: '700', color: THEME.text },
  khataRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  draftItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
})
