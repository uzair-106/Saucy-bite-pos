import { useState, useEffect } from 'react'
import { Plus, Trash2, Search, ChefHat, ArrowLeft, Tag, LayoutList, Pencil, CheckCircle2, X, MinusCircle } from 'lucide-react'
import toast from 'react-hot-toast'
import axios from '../api'

export default function ProductCostManagement() {
  const [items, setItems] = useState([])
  const [stockItems, setStockItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  // Recipe Detail State
  const [selectedItem, setSelectedItem] = useState(null)
  const [recipeData, setRecipeData] = useState({ ingredients: [], totalCost: 0, sizeCosts: {}, sizeOptions: [] })
  const [recipeLoading, setRecipeLoading] = useState(false)
  const [itemDeductStock, setItemDeductStock] = useState(true)

  // Inline Add Components State
  const [bulkSearch, setBulkSearch] = useState('')
  const [bulkUnitFilter, setBulkUnitFilter] = useState('all')
  const [bulkSelectedStockIds, setBulkSelectedStockIds] = useState([])
  const [bulkQuantities, setBulkQuantities] = useState({})
  const [bulkSizeLabel, setBulkSizeLabel] = useState('')
  const [bulkSaving, setBulkSaving] = useState(false)

  // Add Ingredient Form
  const [ingredientForm, setIngredientForm] = useState({ stock_id: '', quantity_input: '', size_label: '' })

  // Edit Ingredient State
  const [editingIngredient, setEditingIngredient] = useState(null)
  const [editForm, setEditForm] = useState({ quantity_input: '', size_label: '' })

  useEffect(() => {
    fetchItems()
    fetchStockItems()
  }, [])

  const fetchItems = async () => {
    try {
      const res = await axios.get('/api/items')
      setItems(res.data)
    } catch {
      toast.error('Could not load menu items.')
    } finally {
      setLoading(false)
    }
  }

  const fetchStockItems = async () => {
    try {
      const res = await axios.get('/api/stock?_t=' + Date.now())
      setStockItems(res.data)
    } catch {
      console.error('Failed to load stock')
    }
  }

  const handleOpenRecipe = async (item) => {
    setSelectedItem(item)
    setBulkSearch('')
    setBulkUnitFilter('all')
    setBulkSelectedStockIds([])
    setBulkQuantities({})
    const rawSizesList = item?.size_options || []
    const parsedSizes = rawSizesList.map(s => parseSizeOpt(s).name)
    setBulkSizeLabel(parsedSizes.length > 0 ? parsedSizes[0] : '')
    await fetchRecipe(item.id)
  }

  const handleCloseRecipe = () => {
    setSelectedItem(null)
    setRecipeData({ ingredients: [], totalCost: 0, sizeCosts: {}, sizeOptions: [] })
    setSearch('')
    setBulkSelectedStockIds([])
    setBulkQuantities({})
  }

  const fetchRecipe = async (itemId) => {
    setRecipeLoading(true)
    try {
      const res = await axios.get(`/api/recipes/${itemId}?_t=${Date.now()}`)
      setRecipeData({
        item: res.data.item,
        ingredients: res.data.ingredients || [],
        totalCost: res.data.totalCost || 0,
        sizeCosts: res.data.sizeCosts || {},
        sizeOptions: res.data.sizeOptions || []
      })
      if (res.data.item) {
        setItemDeductStock(res.data.item.deduct_stock !== false)
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    } finally {
      setRecipeLoading(false)
    }
  }

  const handleToggleItemDeductStock = async () => {
    if (!selectedItem) return
    const newVal = !itemDeductStock
    setItemDeductStock(newVal)
    try {
      await axios.patch(`/api/recipes/item/${selectedItem.id}/deduct-stock`, { deduct_stock: newVal })
      toast.success(`Stock deduction for ${selectedItem.name}: ${newVal ? 'ENABLED' : 'DISABLED'}`)
    } catch (err) {
      setItemDeductStock(!newVal)
      toast.error(err?.response?.data?.error || 'Failed to update item stock deduction')
    }
  }

  const handleToggleIngredientDeductStock = async (ing) => {
    const newVal = ing.deduct_stock === false ? true : false
    try {
      await axios.patch(`/api/recipes/${ing.id}/deduct-stock`, { deduct_stock: newVal })
      toast.success(`Deduct stock for ${ing.stock_name}: ${newVal ? 'ON' : 'OFF'}`)
      setRecipeData(prev => ({
        ...prev,
        ingredients: prev.ingredients.map(i => i.id === ing.id ? { ...i, deduct_stock: newVal } : i)
      }))
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to update ingredient deduction')
    }
  }

  const handleToggleBulkStock = (stockId) => {
    setBulkSelectedStockIds(prev => {
      if (prev.includes(stockId)) {
        const next = prev.filter(id => id !== stockId)
        const nextQ = { ...bulkQuantities }
        delete nextQ[stockId]
        setBulkQuantities(nextQ)
        return next
      } else {
        return [...prev, stockId]
      }
    })
  }

  const handleBulkQuantityChange = (stockId, val) => {
    setBulkQuantities(prev => ({
      ...prev,
      [stockId]: val
    }))
  }

  const handleRemoveBulkStock = (stockId) => {
    setBulkSelectedStockIds(prev => prev.filter(id => id !== stockId))
    setBulkQuantities(prev => {
      const next = { ...prev }
      delete next[stockId]
      return next
    })
  }

  const handleSaveBulkIngredients = async () => {
    if (bulkSelectedStockIds.length === 0) {
      return toast.error('Please select at least one ingredient')
    }

    const ingredientsToSave = []
    for (const stockId of bulkSelectedStockIds) {
      const stock = stockItems.find(s => s.id === stockId)
      const rawQty = parseFloat(bulkQuantities[stockId])
      if (isNaN(rawQty) || rawQty <= 0) {
        return toast.error(`Please enter a valid quantity for ${stock?.name || 'ingredient'}`)
      }
      const qty = stock?.unit === 'kg' ? rawQty / 1000 : rawQty
      ingredientsToSave.push({
        stock_id: stockId,
        quantity_used: qty,
        deduct_stock: true
      })
    }

    setBulkSaving(true)
    try {
      await axios.post('/api/recipes/bulk', {
        item_id: selectedItem.id,
        size_label: bulkSizeLabel || null,
        ingredients: ingredientsToSave
      })
      toast.success(`Successfully saved ${ingredientsToSave.length} component(s)!`)
      setBulkSelectedStockIds([])
      setBulkQuantities({})
      fetchRecipe(selectedItem.id)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save ingredients')
    } finally {
      setBulkSaving(false)
    }
  }

  const selectedStock = stockItems.find(s => s.id === parseInt(ingredientForm.stock_id))
  const unit = selectedStock ? selectedStock.unit : ''
  const hasSizes = selectedItem?.size_options?.length > 0

  // Helper to parse "Name:Price"
  const parseSizeOpt = (str) => {
    if (typeof str !== 'string') return { name: '', price: parseFloat(selectedItem?.price) || 0 };
    if (str.includes(':')) {
      const [name, p] = str.split(':');
      return { name, price: parseFloat(p) || parseFloat(selectedItem?.price) || 0 };
    }
    return { name: str, price: parseFloat(selectedItem?.price) || 0 };
  };

  const handleAddIngredient = async (e) => {
    e.preventDefault()
    if (!ingredientForm.stock_id || !ingredientForm.quantity_input) {
      return toast.error('Please select an ingredient and specify quantity')
    }
    let qty = parseFloat(ingredientForm.quantity_input)
    if (isNaN(qty) || qty <= 0) return toast.error('Invalid quantity')
    if (unit === 'kg') qty = qty / 1000

    try {
      await axios.post('/api/recipes', {
        item_id: selectedItem.id,
        stock_id: ingredientForm.stock_id,
        quantity_used: qty,
        size_label: ingredientForm.size_label || null
      })
      toast.success('Ingredient added to recipe')
      setIngredientForm({ stock_id: '', quantity_input: '', size_label: ingredientForm.size_label })
      fetchRecipe(selectedItem.id)
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    }
  }

  const handleRemoveIngredient = async (recipeId) => {
    toast((t) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 200 }}>
        <span style={{ fontWeight: 500 }}>Remove ingredient from recipe?</span>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 5 }}>
          <button className="btn btn-sm btn-secondary" onClick={() => toast.dismiss(t.id)} style={{ padding: '4px 10px', fontSize: 13 }}>Cancel</button>
          <button className="btn btn-sm btn-danger" onClick={async () => {
            toast.dismiss(t.id)
            try {
              await axios.delete(`/api/recipes/${recipeId}`)
              toast.success('Ingredient removed')
              fetchRecipe(selectedItem.id)
            } catch (err) {
              toast.error(err?.response?.data?.error || err.message)
            }
          }} style={{ padding: '4px 10px', fontSize: 13 }}>Remove</button>
        </div>
      </div>
    ), { duration: Infinity, id: 'remove-ingredient' })
  }

  const handleOpenEdit = (ing) => {
    setEditingIngredient(ing)
    setEditForm({
      quantity_input: ing.unit === 'kg'
        ? String(Math.round(Number(ing.quantity_used) * 1000))
        : String(Number(ing.quantity_used)),
      size_label: ing.size_label || ''
    })
  }

  const handleUpdateIngredient = async (e) => {
    e.preventDefault()
    const raw = parseFloat(editForm.quantity_input)
    if (isNaN(raw) || raw <= 0) return toast.error('Enter a valid quantity')
    const qty = editingIngredient.unit === 'kg' ? raw / 1000 : raw
    try {
      await axios.put(`/api/recipes/${editingIngredient.id}`, {
        quantity_used: qty,
        size_label: editForm.size_label || null
      })
      toast.success('Ingredient updated!')
      setEditingIngredient(null)
      fetchRecipe(selectedItem.id)
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message)
    }
  }

  // Group ingredients by size_label
  const groupedIngredients = () => {
    const groups = {}
    recipeData.ingredients.forEach(ing => {
      const key = ing.size_label || '__all__'
      if (!groups[key]) groups[key] = []
      groups[key].push(ing)
    })
    const ordered = {}
    if (groups['__all__']) ordered['__all__'] = groups['__all__']
    ;(recipeData.sizeOptions || []).forEach(size => {
      if (groups[size]) ordered[size] = groups[size]
    })
    Object.keys(groups).forEach(k => { if (!ordered[k]) ordered[k] = groups[k] })
    return ordered
  }

  // ─── DETAIL VIEW ─────────────────────────────────────────────────────
  // Compute sizes at top level so EditModal can access them
  const rawSizes = selectedItem?.size_options || []
  const sizes = rawSizes.map(s => parseSizeOpt(s).name)

  if (selectedItem) {
    const grouped = groupedIngredients()

    const uniqueUnits = Array.from(new Set(stockItems.map(s => s.unit).filter(Boolean)))

    const filteredBulkStock = stockItems.filter(stock => {
      const matchesSearch = stock.name.toLowerCase().includes(bulkSearch.toLowerCase())
      const matchesUnit = bulkUnitFilter === 'all' || stock.unit === bulkUnitFilter
      return matchesSearch && matchesUnit
    })

    const existingStockIdsForCurrentSize = new Set(
      recipeData.ingredients
        .filter(ing => {
          if (!bulkSizeLabel) return !ing.size_label
          return (ing.size_label || '').toLowerCase() === bulkSizeLabel.toLowerCase()
        })
        .map(ing => ing.stock_id)
    )

    return (
      <div className="product-cost-detail">
        {/* Header */}
        <div className="inventory-toolbar" style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={handleCloseRecipe}>
              <ArrowLeft size={18} /> Back to Menu Items
            </button>
            <h2 style={{ margin: 0, color: 'var(--text-primary)', fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ChefHat color="var(--red)" /> Recipe Builder: {selectedItem.name}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {hasSizes && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {sizes.map(s => (
                  <span key={s} style={{
                    padding: '3px 10px', borderRadius: 20, fontSize: 12, fontWeight: 600,
                    background: 'rgba(227,24,55,0.1)', color: 'var(--red)', border: '1px solid rgba(227,24,55,0.25)'
                  }}>{s}</span>
                ))}
              </div>
            )}

            {/* Menu Item Level Deduct Stock Toggle */}
            <div 
              onClick={handleToggleItemDeductStock}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 14px',
                borderRadius: 20,
                background: itemDeductStock ? 'rgba(16, 185, 129, 0.1)' : 'rgba(107, 114, 128, 0.1)',
                border: `1.5px solid ${itemDeductStock ? '#10b981' : '#9ca3af'}`,
                cursor: 'pointer',
                userSelect: 'none',
                transition: 'all 0.2s ease'
              }}
              title="Click to toggle automatic stock deduction for this menu item"
            >
              <span style={{ fontSize: 12, fontWeight: 700, color: itemDeductStock ? '#059669' : '#6b7280' }}>
                Deduct Stock: {itemDeductStock ? 'ON' : 'OFF'}
              </span>
              <div style={{
                width: 32,
                height: 18,
                borderRadius: 10,
                background: itemDeductStock ? '#10b981' : '#d1d5db',
                position: 'relative',
                transition: 'background 0.2s ease'
              }}>
                <div style={{
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: 'white',
                  position: 'absolute',
                  top: 2,
                  left: itemDeductStock ? 16 : 2,
                  transition: 'left 0.2s ease',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.2)'
                }} />
              </div>
            </div>
          </div>
        </div>

        {/* + Add Components Card */}
        <div className="card" style={{ padding: 24, borderRadius: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, color: '#d97706' }}>
              <Plus size={20} color="#d97706" /> Add Components
            </h3>

            {hasSizes && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>Apply To Size:</span>
                <select
                  value={bulkSizeLabel}
                  onChange={e => setBulkSizeLabel(e.target.value)}
                  style={{
                    padding: '6px 12px',
                    fontSize: 13,
                    fontWeight: 600,
                    border: '1.5px solid #cbd5e1',
                    borderRadius: 8,
                    background: 'white',
                    color: 'var(--red)',
                    cursor: 'pointer'
                  }}
                >
                  <option value="">All Sizes</option>
                  {sizes.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            )}
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
            gap: 24,
            alignItems: 'start'
          }}>
            {/* Left Column: Select Stock Ingredients */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: '#1e293b' }}>
                  Select Stock Ingredients
                </span>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#f59e0b' }}>
                  {bulkSelectedStockIds.length} Selected
                </span>
              </div>

              {/* Search & Unit Filter */}
              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Search ingredients..."
                    value={bulkSearch}
                    onChange={e => setBulkSearch(e.target.value)}
                    style={{
                      width: '100%',
                      height: 38,
                      padding: '0 10px 0 32px',
                      fontSize: 13,
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                      background: 'white',
                      outline: 'none'
                    }}
                  />
                </div>
                <select
                  value={bulkUnitFilter}
                  onChange={e => setBulkUnitFilter(e.target.value)}
                  style={{
                    height: 38,
                    padding: '0 10px',
                    fontSize: 13,
                    border: '1px solid #cbd5e1',
                    borderRadius: 8,
                    background: 'white',
                    color: '#334155',
                    cursor: 'pointer'
                  }}
                >
                  <option value="all">All Units</option>
                  {uniqueUnits.map(u => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>

              {/* Scrollable Items List */}
              <div style={{
                maxHeight: 330,
                overflowY: 'auto',
                border: '1px solid #e2e8f0',
                borderRadius: 10,
                background: '#ffffff'
              }}>
                {filteredBulkStock.length === 0 ? (
                  <div style={{ padding: '30px 15px', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
                    No stock ingredients match your filter.
                  </div>
                ) : (
                  filteredBulkStock.map((stock, idx) => {
                    const isAlreadyAdded = existingStockIdsForCurrentSize.has(stock.id)
                    const isSelected = bulkSelectedStockIds.includes(stock.id)

                    return (
                      <div
                        key={stock.id}
                        onClick={() => {
                          if (!isAlreadyAdded) handleToggleBulkStock(stock.id)
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          borderBottom: idx < filteredBulkStock.length - 1 ? '1px solid #f1f5f9' : 'none',
                          cursor: isAlreadyAdded ? 'not-allowed' : 'pointer',
                          background: isSelected ? 'rgba(245, 158, 11, 0.08)' : 'transparent',
                          opacity: isAlreadyAdded ? 0.6 : 1,
                          transition: 'background 0.15s ease'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={isAlreadyAdded}
                            onChange={() => {
                              if (!isAlreadyAdded) handleToggleBulkStock(stock.id)
                            }}
                            style={{
                              width: 17,
                              height: 17,
                              accentColor: '#f59e0b',
                              cursor: isAlreadyAdded ? 'not-allowed' : 'pointer'
                            }}
                          />
                          <span style={{ fontSize: 13, fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {stock.name}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 8 }}>
                          {isAlreadyAdded ? (
                            <span style={{ fontSize: 10, fontWeight: 700, color: '#b45309', background: '#fef3c7', padding: '2px 6px', borderRadius: 4 }}>
                              In Recipe
                            </span>
                          ) : (
                            <span style={{ fontSize: 12, color: '#94a3b8' }}>
                              Rs {Number(stock.price_per_unit).toFixed(2)} / {stock.unit}
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            {/* Right Column: Enter Quantities */}
            <div>
              <div style={{ marginBottom: 10 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: '#1e293b' }}>
                  Enter Quantities
                </span>
              </div>

              {bulkSelectedStockIds.length === 0 ? (
                <div style={{
                  padding: '50px 20px',
                  textAlign: 'center',
                  color: '#94a3b8',
                  fontSize: 13,
                  border: '1.5px dashed #e2e8f0',
                  borderRadius: 10,
                  background: '#fafaf9'
                }}>
                  No ingredients selected. Check items on the left to enter recipe quantities.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 330, overflowY: 'auto', paddingRight: 4 }}>
                  {bulkSelectedStockIds.map(stockId => {
                    const stock = stockItems.find(s => s.id === stockId)
                    if (!stock) return null
                    const isKg = stock.unit === 'kg'

                    return (
                      <div
                        key={stock.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          padding: '10px 14px',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          borderRadius: 10
                        }}
                      >
                        {/* Ingredient Name */}
                        <div style={{ flex: '1 1 120px', minWidth: 100 }}>
                          <span style={{ fontSize: 14, fontWeight: 700, color: '#1e293b' }}>
                            {stock.name}
                          </span>
                        </div>

                        {/* Large Input Box + Unit Label + Remove Button */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <input
                            type="number"
                            step={isKg ? '1' : '0.01'}
                            min="0"
                            required
                            placeholder={isKg ? 'e.g., 250 grams' : 'e.g., 2 pieces'}
                            value={bulkQuantities[stock.id] || ''}
                            onChange={e => handleBulkQuantityChange(stock.id, e.target.value)}
                            style={{
                              width: 170,
                              height: 42,
                              padding: '0 12px',
                              fontSize: 14,
                              fontWeight: 600,
                              border: '1.5px solid #cbd5e1',
                              borderRadius: 8,
                              background: 'white',
                              outline: 'none',
                              color: '#1e293b'
                            }}
                          />

                          <span style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: '#64748b',
                            minWidth: 46
                          }}>
                            {isKg ? 'grams' : (stock.unit === 'pieces' ? 'pcs' : stock.unit)}
                          </span>

                          <button
                            type="button"
                            onClick={() => handleRemoveBulkStock(stock.id)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 4,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              color: '#ef4444'
                            }}
                            title="Remove ingredient"
                          >
                            <MinusCircle size={20} color="#ef4444" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Save Button */}
              {bulkSelectedStockIds.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    disabled={bulkSaving}
                    onClick={handleSaveBulkIngredients}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                      color: 'white',
                      border: 'none',
                      borderRadius: 8,
                      padding: '12px 24px',
                      fontSize: 14,
                      fontWeight: 700,
                      cursor: bulkSaving ? 'not-allowed' : 'pointer',
                      boxShadow: '0 4px 12px rgba(245, 158, 11, 0.35)',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <Plus size={18} />
                    {bulkSaving ? 'Saving Items...' : `+ Save ${bulkSelectedStockIds.length} Item(s)`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Ingredients Table */}
        <div className="card" style={{ marginTop: 20, padding: 0 }}>
          <div style={{ padding: '15px 20px', borderBottom: '1px solid var(--surface-2)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <LayoutList size={18} color="var(--red)" />
            <h3 style={{ fontSize: 16, margin: 0 }}>Recipe Ingredients</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {hasSizes && <th style={{ width: 110 }}>Size</th>}
                  <th>Ingredient</th>
                  <th>Quantity Used</th>
                  <th>Cost / Unit</th>
                  <th>Ingredient Cost</th>
                  <th>Deduct Stock</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {recipeLoading ? (
                  <tr><td colSpan={hasSizes ? 7 : 6} style={{ textAlign: 'center', padding: 20 }}>Loading recipe...</td></tr>
                ) : recipeData.ingredients.length === 0 ? (
                  <tr><td colSpan={hasSizes ? 7 : 6} style={{ textAlign: 'center', padding: 30, color: 'var(--text-secondary)' }}>
                    No ingredients added yet. Use the form above or Bulk Add to build this recipe.
                  </td></tr>
                ) : hasSizes
                  // Grouped by size
                  ? Object.entries(grouped).map(([sizeKey, ings]) => (
                      [
                        <tr key={`header-${sizeKey}`} style={{ background: 'var(--surface)' }}>
                          <td colSpan={7} style={{ padding: '8px 16px' }}>
                            <span style={{
                              fontWeight: 700, fontSize: 11, letterSpacing: 0.8,
                              color: sizeKey === '__all__' ? 'var(--text-secondary)' : 'var(--red)',
                              textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5
                            }}>
                              <Tag size={11} />
                              {sizeKey === '__all__' ? 'All Sizes — shared ingredient' : sizeKey}
                            </span>
                          </td>
                        </tr>,
                        ...ings.map(ing => {
                          const displayQty = ing.unit === 'kg'
                            ? `${Number(ing.quantity_used) * 1000} g`
                            : `${Number(ing.quantity_used)} pcs`
                          return (
                            <tr key={ing.id}>
                              <td>
                                <span style={{
                                  padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 600,
                                  background: ing.size_label ? 'rgba(227,24,55,0.08)' : 'rgba(156,163,175,0.12)',
                                  color: ing.size_label ? 'var(--red)' : 'var(--text-secondary)'
                                }}>
                                  {ing.size_label || 'All Sizes'}
                                </span>
                              </td>
                              <td style={{ fontWeight: 500 }}>{ing.stock_name}</td>
                              <td><span className="badge badge-info">{displayQty}</span></td>
                              <td style={{ color: 'var(--text-secondary)' }}>Rs {Number(ing.price_per_unit).toFixed(2)} / {ing.unit}</td>
                              <td style={{ color: 'var(--red)', fontWeight: 'bold' }}>Rs {Number(ing.ingredient_cost).toFixed(2)}</td>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => handleToggleIngredientDeductStock(ing)}
                                  style={{
                                    border: 'none',
                                    background: ing.deduct_stock !== false ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.1)',
                                    color: ing.deduct_stock !== false ? '#059669' : '#dc2626',
                                    padding: '4px 10px',
                                    borderRadius: 14,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5
                                  }}
                                  title="Toggle stock deduction for this specific recipe ingredient"
                                >
                                  <span style={{
                                    width: 7,
                                    height: 7,
                                    borderRadius: '50%',
                                    background: ing.deduct_stock !== false ? '#10b981' : '#ef4444'
                                  }} />
                                  {ing.deduct_stock !== false ? 'Yes (ON)' : 'No (OFF)'}
                                </button>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                                  <button className="btn btn-sm btn-secondary" title="Edit" onClick={() => handleOpenEdit(ing)} style={{ padding: '5px 8px' }}><Pencil size={14} /></button>
                                  <button className="btn btn-sm btn-danger" title="Remove" onClick={() => handleRemoveIngredient(ing.id)} style={{ padding: '5px 8px' }}><Trash2 size={14} /></button>
                                </div>
                              </td>
                            </tr>
                          )
                        })
                      ]
                    ))
                  // Flat list (no sizes)
                  : recipeData.ingredients.map(ing => {
                      const displayQty = ing.unit === 'kg'
                        ? `${Number(ing.quantity_used) * 1000} g`
                        : `${Number(ing.quantity_used)} pcs`
                      return (
                        <tr key={ing.id}>
                          <td style={{ fontWeight: 500 }}>{ing.stock_name}</td>
                          <td><span className="badge badge-info">{displayQty}</span></td>
                          <td style={{ color: 'var(--text-secondary)' }}>Rs {Number(ing.price_per_unit).toFixed(2)} / {ing.unit}</td>
                          <td style={{ color: 'var(--red)', fontWeight: 'bold' }}>Rs {Number(ing.ingredient_cost).toFixed(2)}</td>
                          <td>
                            <button
                              type="button"
                              onClick={() => handleToggleIngredientDeductStock(ing)}
                              style={{
                                border: 'none',
                                background: ing.deduct_stock !== false ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.1)',
                                color: ing.deduct_stock !== false ? '#059669' : '#dc2626',
                                padding: '4px 10px',
                                borderRadius: 14,
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5
                              }}
                              title="Toggle stock deduction for this specific recipe ingredient"
                            >
                              <span style={{
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                background: ing.deduct_stock !== false ? '#10b981' : '#ef4444'
                              }} />
                              {ing.deduct_stock !== false ? 'Yes (ON)' : 'No (OFF)'}
                            </button>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                              <button className="btn btn-sm btn-secondary" title="Edit" onClick={() => handleOpenEdit(ing)} style={{ padding: '5px 8px' }}><Pencil size={14} /></button>
                              <button className="btn btn-sm btn-danger" title="Remove" onClick={() => handleRemoveIngredient(ing.id)} style={{ padding: '5px 8px' }}><Trash2 size={14} /></button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                }
              </tbody>
            </table>
          </div>

          {/* Cost Summary */}
          {!recipeLoading && (
            <div style={{ padding: '20px 25px', borderTop: '1px solid var(--surface-2)', background: 'var(--surface)' }}>

              {/* Per-size cost cards */}
              {hasSizes && Object.keys(recipeData.sizeCosts).length > 0 && (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.7 }}>
                    Production Cost & Profit Per Size
                  </div>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    {rawSizes.map(rawSizeStr => {
                      const { name, price: sellingPrice } = parseSizeOpt(rawSizeStr)
                      const productionCost = Number(recipeData.sizeCosts[name] || recipeData.sizeCosts['__all__'] || 0)
                      const profit = sellingPrice - productionCost
                      return (
                        <div key={name} style={{
                          flex: 1, minWidth: 150, background: 'white',
                          border: '1px solid var(--surface-2)', borderRadius: 12,
                          padding: '14px 18px', textAlign: 'center',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
                        }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--red)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>{name}</div>
                          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 4 }}>Price: Rs {sellingPrice.toFixed(2)}</div>
                          <div style={{ fontSize: 18, fontWeight: 800, color: '#ff6b6b' }}>Cost: Rs {productionCost.toFixed(2)}</div>
                          <div style={{ fontSize: 12, color: profit >= 0 ? '#10b981' : '#ef4444', marginTop: 8, fontWeight: 700, background: profit >= 0 ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)', padding: '4px', borderRadius: '6px' }}>
                            {profit >= 0 ? 'Profit' : 'Loss'}: Rs {profit.toFixed(2)}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Single total for no-size items */}
              {!hasSizes && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <span style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-secondary)' }}>Total Cost to Produce</span>
                    <span style={{ fontSize: 18, fontWeight: 'bold', color: '#ff6b6b' }}>Rs {Number(recipeData.totalCost).toFixed(2)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <span style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-secondary)' }}>Sale Price</span>
                    <span style={{ fontSize: 18, fontWeight: 'bold', color: 'var(--text-primary)' }}>Rs {Number(selectedItem.price).toFixed(2)}</span>
                  </div>
                  <div style={{ paddingTop: 15, borderTop: '1px dashed var(--surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 18, fontWeight: 600, color: 'var(--text-primary)' }}>Revenue / Profit</span>
                    <span style={{ fontSize: 26, fontWeight: 'bold', color: '#10b981' }}>
                      Rs {(Number(selectedItem.price) - Number(recipeData.totalCost)).toFixed(2)}
                    </span>
                  </div>
                </>
              )}

              {/* Base price note for sized items */}
              {hasSizes && (
                <div style={{ paddingTop: 14, borderTop: '1px dashed var(--surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>Base Sale Price (default from menu)</span>
                  <span style={{ fontSize: 17, fontWeight: 'bold', color: 'var(--text-primary)' }}>Rs {Number(selectedItem.price).toFixed(2)}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <EditModal />
      </div>
    )
  }

  // ─── MAIN LIST VIEW ──────────────────────────────────────────────────
  const filteredItems = items.filter(item =>
    item.name.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <>
      <div className="inventory-toolbar">
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--text-secondary)' }} />
          <input
            type="text"
            placeholder="Search menu items to view recipes..."
            style={{ paddingLeft: 34 }}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Menu Item</th>
                <th>Selling Price</th>
                <th>Sizes</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Recipe Management</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j}>
                        <div className="skeleton" style={{ height: 18, width: j === 4 ? '40%' : '80%', borderRadius: 4, marginLeft: j === 4 ? 'auto' : 0 }} />
                      </td>
                    ))}
                  </tr>
                ))
              ) : filteredItems.length === 0 ? (
                <tr><td colSpan="5" style={{ textAlign: 'center', padding: 40, color: 'var(--text-secondary)' }}>No menu items found.</td></tr>
              ) : (
                filteredItems.map(item => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>{item.name}</td>
                    <td style={{ color: '#10b981', fontWeight: 500 }}>Rs {item.price}</td>
                    <td>
                      {item.size_options?.length > 0
                        ? <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {item.size_options.map(s => (
                              <span key={s} style={{
                                padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 600,
                                background: 'rgba(227,24,55,0.08)', color: 'var(--red)'
                              }}>{s}</span>
                            ))}
                          </div>
                        : <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>—</span>
                      }
                    </td>
                    <td>
                      <span style={{
                        background: item.status === 'Active' ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
                        color: item.status === 'Active' ? '#10b981' : '#ef4444',
                        padding: '4px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600
                      }}>
                        {item.status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-sm btn-primary" onClick={() => handleOpenRecipe(item)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <ChefHat size={14} /> View ingredients
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )

  function EditModal() {
    if (!editingIngredient) return null

    // Live calculation for the modal preview
    const qtyRaw = parseFloat(editForm.quantity_input) || 0
    const qtyFactor = editingIngredient.unit === 'kg' ? qtyRaw / 1000 : qtyRaw
    const estCost = qtyFactor * Number(editingIngredient.price_per_unit || 0)

    return (
      <div
        style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)',
          backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
          animation: 'fadeIn 0.2s ease-out'
        }}
        onClick={e => { if (e.currentTarget === e.target) setEditingIngredient(null) }}
      >
        <div style={{
          background: 'rgba(255, 255, 255, 0.95)', borderRadius: 20, padding: 32, width: '100%', maxWidth: 460,
          boxShadow: '0 25px 70px rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.4)',
          position: 'relative', overflow: 'hidden'
        }}>
          {/* Decorative highlight */}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: 'linear-gradient(90deg, var(--red), var(--orange))' }} />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-primary)' }}>
              <div style={{ padding: 8, background: 'rgba(227,24,55,0.1)', borderRadius: 10, display: 'flex' }}>
                <Pencil size={18} color="var(--red)" />
              </div>
              Edit Ingredient
            </h3>
            <button
              className="modal-close"
              onClick={() => setEditingIngredient(null)}
              style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', background: 'var(--surface)', border: 'none', cursor: 'pointer' }}
            >
              ✕
            </button>
          </div>

          <div style={{ padding: '12px 16px', background: 'var(--surface)', borderRadius: 12, marginBottom: 20, fontSize: 13, border: '1px solid var(--surface-2)' }}>
            <div style={{ color: 'var(--text-secondary)', marginBottom: 2 }}>Ingredient Name</div>
            <strong style={{ color: 'var(--text-primary)', fontSize: 15 }}>{editingIngredient.stock_name}</strong>
            <div style={{ marginTop: 4, color: 'var(--text-muted)', fontSize: 12 }}>
              Rate: Rs {Number(editingIngredient.price_per_unit).toFixed(2)} / {editingIngredient.unit}
            </div>
          </div>

          <form onSubmit={handleUpdateIngredient}>
            {hasSizes && (
              <div className="form-group" style={{ marginBottom: 20 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
                  <Tag size={14} color="var(--text-secondary)" /> Size Slot
                </label>
                <select
                  className="form-control"
                  style={{ height: 45, borderRadius: 10, border: '1.5px solid var(--surface-2)' }}
                  value={editForm.size_label}
                  onChange={e => setEditForm(f => ({ ...f, size_label: e.target.value }))}
                >
                  <option value="">All Sizes</option>
                  {sizes.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            )}

            <div className="form-group" style={{ marginBottom: 28 }}>
              <label style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, display: 'block' }}>
                Quantity ({editingIngredient.unit === 'kg' ? 'grams' : 'pieces'}) *
              </label>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <input
                  className="form-control"
                  type="number"
                  step="any"
                  min="0"
                  required
                  autoFocus
                  style={{ height: 48, fontSize: 16, fontWeight: 600, borderRadius: 10, border: '1.5px solid var(--surface-2)', padding: '0 15px' }}
                  placeholder="0"
                  value={editForm.quantity_input}
                  onChange={e => setEditForm(f => ({ ...f, quantity_input: e.target.value }))}
                />
                <div style={{
                  padding: '12px 18px', background: 'var(--surface)', borderRadius: 10,
                  fontWeight: 700, color: 'var(--red)', border: '1.5px solid var(--surface-2)', minWidth: 70, textAlign: 'center'
                }}>
                  {editingIngredient.unit === 'kg' ? 'g' : 'pcs'}
                </div>
              </div>
            </div>

            {/* Premium Cost Preview Card */}
            <div style={{
              background: 'linear-gradient(135deg, #10b981, #059669)', borderRadius: 14, padding: '16px 20px',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28, color: 'white',
              boxShadow: '0 10px 20px rgba(16,185,129,0.2)'
            }}>
              <div>
                <div style={{ fontSize: 11, opacity: 0.9, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>Estimated Cost</div>
                <div style={{ fontSize: 22, fontWeight: 800 }}>Rs {estCost.toFixed(2)}</div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.2)', padding: 8, borderRadius: 10 }}>
                <div style={{ fontSize: 10, fontWeight: 700 }}>VERIFIED</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditingIngredient(null)}
                style={{ height: 45, padding: '0 20px', borderRadius: 10, fontWeight: 600 }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                style={{
                  background: 'var(--red)', border: 'none', color: '#fff',
                  height: 45, padding: '0 24px', borderRadius: 10, fontWeight: 700,
                  boxShadow: '0 4px 12px rgba(227, 24, 55, 0.2)'
                }}
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      </div>
    )
  }
}
