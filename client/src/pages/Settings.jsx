import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { 
  User, 
  Users, 
  Lock, 
  Mail, 
  UserPlus, 
  Pencil, 
  Trash2, 
  CheckCircle2, 
  AlertCircle,
  Shield,
  ShieldCheck,
  Eye,
  EyeOff,
  Percent,
  Hash,
  Utensils,
  Printer,
  FileText,
  Boxes,
  Database,
  Check,
  Receipt,
  Smartphone
} from 'lucide-react'
import toast from 'react-hot-toast'
import axios from 'axios'
import { CURRENCY } from '../config'
import PrintSlipSettings from './PrintSlipSettings'
import MobileAccessPanel from '../components/MobileAccessPanel'
import PrinterSettingsCard from '../components/PrinterSettingsCard'
import DeveloperDesktopPanel from '../components/DeveloperDesktopPanel'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'

export default function Settings() {
  const { user, updateUser, getToken } = useAuth()
  const [activeTab, setActiveTab] = useState('account')
  const [loading, setLoading] = useState(false)
  
  // My Account State
  const [profileForm, setProfileForm] = useState({
    username: user?.username || '',
    email: user?.email || '',
    password: '',
    confirmPassword: ''
  })
  const [showPass, setShowPass] = useState(false)

  // User Management State
  const [users, setUsers] = useState([])
  const [isAddingUser, setIsAddingUser] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [userForm, setUserForm] = useState({
    username: '',
    email: '',
    password: '',
    role: 'Operator'
  })

  // POS & Discount Settings State
  const [posSettings, setPosSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('pos_discount_settings')
      return saved ? JSON.parse(saved) : { 
        enableAutoDiscount: false, 
        defaultDiscountPercent: 0, 
        defaultType: 'percent',
        allowDiscountEdit: true,
        enableSlipNumber: true,
        nextSlipNumber: ''
      }
    } catch {
      return { 
        enableAutoDiscount: false, 
        defaultDiscountPercent: 0, 
        defaultType: 'percent',
        allowDiscountEdit: true,
        enableSlipNumber: true,
        nextSlipNumber: ''
      }
    }
  })

  // Fetch POS Discount settings from backend API (system-wide)
  const [systemLocked, setSystemLocked] = useState(false)
  const [singleItemClickBehavior, setSingleItemClickBehavior] = useState('direct')
  const [duplicateProtection, setDuplicateProtection] = useState(true)

  // Stock Deduction Settings State
  const [stockDeductionPolicy, setStockDeductionPolicy] = useState('protect_negative')
  const [savingDeduction, setSavingDeduction] = useState(false)

  // Expenses & Khata Settings State
  const [expensesSettings, setExpensesSettings] = useState({
    enable_salary_expenses: false,
    enable_manual_production_cost: true,
    enable_auto_production_cost: true
  })
  const [savingExpensesSettings, setSavingExpensesSettings] = useState(false)

  useEffect(() => {
    // Load Stock Deduction Policy for Admin & Developer
    const userRole = (user?.role || '').toLowerCase()
    if (userRole === 'admin' || userRole === 'developer') {
      axios.get(`${API}/api/settings/stock_deduction_settings`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      .then(res => {
        const val = res.data?.value
        const policy = (typeof val === 'object' && val !== null ? val.policy : val) || 'protect_negative'
        setStockDeductionPolicy(policy)
      })
      .catch(err => console.error(err))

      axios.get(`${API}/api/settings/expenses_settings`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      .then(res => {
        if (res.data?.value) {
          setExpensesSettings(prev => ({ ...prev, ...res.data.value }))
        }
      })
      .catch(err => console.error('Failed to load expenses settings:', err))
    }

    if (user?.role?.toLowerCase() === 'developer') {
      axios.get(`${API}/api/settings/system_locked`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      .then(res => setSystemLocked(res.data?.value?.value || false))
      .catch(err => console.error(err))

      axios.get(`${API}/api/settings/single_item_click_behavior`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      .then(res => {
        if (res.data?.value) setSingleItemClickBehavior(res.data.value)
      })
      .catch(err => console.error(err))

      axios.get(`${API}/api/settings/duplicate_item_protection`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      .then(res => {
        if (typeof res.data?.value === 'boolean') setDuplicateProtection(res.data.value)
      })
      .catch(err => console.error(err))

      axios.get(`${API}/api/settings/operator_item_permissions`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      .then(res => {
        if (res.data?.value) setOperatorItemPerms({ allow_edit: !!res.data.value.allow_edit, allow_delete: !!res.data.value.allow_delete })
      })
      .catch(err => console.error(err))

      axios.get(`${API}/api/settings/stock_manager_permissions`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      .then(res => {
        if (res.data?.value) setStockManagerPerms({ allow_minus: !!res.data.value.allow_minus })
      })
      .catch(err => console.error(err))
    }
  }, [user?.role])

  const handleSingleItemClickBehaviorChange = async (behavior) => {
    try {
      await axios.post(`${API}/api/settings/single_item_click_behavior`, { behavior }, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      setSingleItemClickBehavior(behavior)
      toast.success(behavior === 'direct' ? 'Single items will add directly to cart' : 'Confirmation modal will be asked before adding')
    } catch (err) {
      toast.error('Failed to update Single Item Click Behavior')
    }
  }

  const toggleDuplicateProtection = async () => {
    try {
      const nextVal = !duplicateProtection
      await axios.post(`${API}/api/settings/duplicate_item_protection`, { enabled: nextVal }, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      setDuplicateProtection(nextVal)
      toast.success(nextVal ? 'Duplicate Menu Item Protection enabled' : 'Duplicate Menu Item Protection disabled')
    } catch (err) {
      toast.error('Failed to update Duplicate Protection setting')
    }
  }

  const toggleSystemLock = async () => {
    try {
      const newValue = !systemLocked
      await axios.post(`${API}/api/settings/system_locked`, { value: newValue }, {
        headers: {
          Authorization: `Bearer ${getToken()}`,
          'Content-Type': 'application/json'
        }
      })
      setSystemLocked(newValue)
      toast.success(newValue ? 'System Locked for all clients!' : 'System Unlocked')
    } catch (err) {
      toast.error('Failed to update system lock')
    }
  }

  const handleSaveStockDeductionPolicy = async (newPolicy) => {
    setSavingDeduction(true)
    try {
      await axios.post(`${API}/api/settings/stock_deduction_settings`, { policy: newPolicy }, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      setStockDeductionPolicy(newPolicy)
      toast.success('Inventory & stock deduction policy updated successfully')
    } catch (err) {
      toast.error('Failed to update stock deduction policy')
    } finally {
      setSavingDeduction(false)
    }
  }

  const handleSaveExpensesSettings = async (updated) => {
    setSavingExpensesSettings(true)
    try {
      const merged = { ...expensesSettings, ...updated }
      await axios.post(`${API}/api/settings/expenses_settings`, merged, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      setExpensesSettings(merged)
      toast.success('Expenses & Khata settings saved successfully!')
    } catch (err) {
      toast.error('Failed to save settings: ' + (err.response?.data?.error || err.message))
    } finally {
      setSavingExpensesSettings(false)
    }
  }

  useEffect(() => {
    const fetchPosSettings = async () => {
      try {
        const res = await axios.get(`${API}/api/settings/pos_discount`)
        if (res.data?.value) {
          const merged = {
            enableSlipNumber: true,
            nextSlipNumber: '',
            ...res.data.value
          }
          setPosSettings(merged)
          localStorage.setItem('pos_discount_settings', JSON.stringify(merged))
        }
      } catch (err) {
        console.error('Error fetching POS settings from server:', err)
      }
    }
    fetchPosSettings()
  }, [])

  const handleSavePosSettings = async (e) => {
    if (e) e.preventDefault()
    try {
      await axios.post(`${API}/api/settings/pos_discount`, posSettings, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      localStorage.setItem('pos_discount_settings', JSON.stringify(posSettings))
      toast.success('POS Setting saved successfully!')
    } catch (err) {
      console.error('Error saving POS settings:', err)
      localStorage.setItem('pos_discount_settings', JSON.stringify(posSettings))
      toast.success('POS Setting saved locally!')
    }
  }

  const handleToggleSlipNumber = async () => {
    const newEnabled = posSettings.enableSlipNumber === false ? true : false
    const updated = { ...posSettings, enableSlipNumber: newEnabled }
    setPosSettings(updated)
    localStorage.setItem('pos_discount_settings', JSON.stringify(updated))
    try {
      await axios.post(`${API}/api/settings/pos_discount`, updated, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      toast.success(newEnabled ? 'Slip number enabled' : 'Slip number disabled (hidden on print slips)')
    } catch (err) {
      console.error('Error auto-saving slip toggle:', err)
    }
  }

  // Dine-In Table Selection Setting
  const [tableSelectionEnabled, setTableSelectionEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('table_selection_settings');
      return saved ? JSON.parse(saved).enabled !== false : true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    axios.get(`${API}/api/settings/table_selection_settings`)
      .then(res => {
        if (res.data?.value && typeof res.data.value.enabled === 'boolean') {
          setTableSelectionEnabled(res.data.value.enabled);
          localStorage.setItem('table_selection_settings', JSON.stringify(res.data.value));
        }
      })
      .catch(console.error);
  }, []);

  const handleToggleTableSelection = async () => {
    const newEnabled = !tableSelectionEnabled;
    setTableSelectionEnabled(newEnabled);
    localStorage.setItem('table_selection_settings', JSON.stringify({ enabled: newEnabled }));
    try {
      await axios.post(`${API}/api/settings/table_selection_settings`, { enabled: newEnabled }, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      toast.success(newEnabled ? 'Table selection interface enabled' : 'Table selection interface disabled');
    } catch (err) {
      console.error('Error saving table selection setting:', err);
    }
  };

  // Menu Item Images Visibility Setting (POS & PVS)
  const [showMenuImages, setShowMenuImages] = useState(() => {
    try {
      const saved = localStorage.getItem('show_menu_images');
      return saved ? JSON.parse(saved).enabled !== false : true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    axios.get(`${API}/api/settings/show_menu_images`)
      .then(res => {
        if (res.data?.value && typeof res.data.value.enabled === 'boolean') {
          setShowMenuImages(res.data.value.enabled);
          localStorage.setItem('show_menu_images', JSON.stringify(res.data.value));
        }
      })
      .catch(console.error);
  }, []);

  const handleToggleMenuImages = async () => {
    const newEnabled = !showMenuImages;
    setShowMenuImages(newEnabled);
    localStorage.setItem('show_menu_images', JSON.stringify({ enabled: newEnabled }));
    window.dispatchEvent(new Event('menu_images_settings_updated'));
    try {
      await axios.post(`${API}/api/settings/show_menu_images`, { enabled: newEnabled }, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      toast.success(newEnabled ? 'Image Display: ON (Images visible across app)' : 'Image Display: OFF (Text-only layout)');
    } catch (err) {
      console.error('Error saving menu image setting:', err);
      toast.error('Failed to save menu image setting');
    }
  };

  // Sidebar Hover Behavior Setting
  const [operatorItemPerms, setOperatorItemPerms] = useState({ allow_edit: false, allow_delete: false })
  const [stockManagerPerms, setStockManagerPerms] = useState({ allow_minus: false })
  const [sidebarHoverBehavior, setSidebarHoverBehavior] = useState(() => {
    try {
      const saved = localStorage.getItem('sidebar_hover_behavior');
      return saved ? JSON.parse(saved) === true : false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    axios.get(`${API}/api/settings/sidebar_hover_behavior`)
      .then(res => {
        if (res.data?.value && typeof res.data.value.enabled === 'boolean') {
          setSidebarHoverBehavior(res.data.value.enabled);
          localStorage.setItem('sidebar_hover_behavior', JSON.stringify(res.data.value.enabled));
          window.dispatchEvent(new Event('sidebar_settings_updated'));
        }
      })
      .catch(console.error);
  }, []);

  const handleToggleSidebarHover = async () => {
    const newEnabled = !sidebarHoverBehavior;
    setSidebarHoverBehavior(newEnabled);
    localStorage.setItem('sidebar_hover_behavior', JSON.stringify(newEnabled));
    window.dispatchEvent(new Event('sidebar_settings_updated'));
    try {
      await axios.post(`${API}/api/settings/sidebar_hover_behavior`, { enabled: newEnabled }, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      toast.success(newEnabled ? 'Sidebar hover expansion enabled' : 'Sidebar hover expansion disabled');
    } catch (err) {
      toast.success(newEnabled ? 'Sidebar hover enabled (local)' : 'Sidebar hover disabled (local)');
    }
  };

  const handleToggleOperatorItemPerm = async (field) => {
    const nextPerms = { ...operatorItemPerms, [field]: !operatorItemPerms[field] };
    setOperatorItemPerms(nextPerms);
    try {
      await axios.post(`${API}/api/settings/operator_item_permissions`, nextPerms, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      toast.success('Operator item permissions updated');
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to update operator permissions');
    }
  };

  const handleToggleStockManagerMinus = async () => {
    const nextPerms = { allow_minus: !stockManagerPerms.allow_minus };
    setStockManagerPerms(nextPerms);
    try {
      await axios.post(`${API}/api/settings/stock_manager_permissions`, nextPerms, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      toast.success(nextPerms.allow_minus ? 'Stock Manager allowed to minus/remove stock' : 'Stock Manager minus/remove stock disabled');
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to update Stock Manager permissions');
    }
  };

  useEffect(() => {
    // Refresh context user data to ensure we have the role
    const refreshProfile = async () => {
      try {
        const res = await axios.get(`${API}/api/auth/profile`, {
          headers: { Authorization: `Bearer ${getToken()}` }
        })
        console.log('Profile Refreshed:', res.data);
        if (res.data) {
          updateUser(res.data)
          setProfileForm(prev => ({
            ...prev,
            username: res.data.username,
            email: res.data.email
          }))
        }
      } catch (err) {
        console.error('Failed to refresh profile', err)
      }
    }
    refreshProfile()
  }, [])

  useEffect(() => {
    const role = user?.role?.toLowerCase()
    const isAdminRole = role === 'admin' || role === 'developer'
    if (activeTab === 'users' && isAdminRole) {
      fetchUsers()
    }
  }, [activeTab, user?.role])

  const fetchUsers = async () => {
    try {
      const res = await axios.get(`${API}/api/auth/users`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      setUsers(res.data)
    } catch {
      toast.error('Failed to fetch users')
    }
  }

  const handleUpdateProfile = async (e) => {
    e.preventDefault()
    if (profileForm.password && profileForm.password !== profileForm.confirmPassword) {
      return toast.error('Passwords do not match')
    }
    
    setLoading(true)
    try {
      const res = await axios.put(`${API}/api/auth/profile`, profileForm, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      updateUser(res.data.user)
      toast.success('Profile updated successfully')
      setProfileForm(prev => ({ ...prev, password: '', confirmPassword: '' }))
    } catch (err) {
      toast.error(err.response?.data?.error || 'Update failed')
    } finally {
      setLoading(false)
    }
  }

  const handleCreateUser = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await axios.post(`${API}/api/auth/users`, userForm, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      toast.success('User created successfully')
      setIsAddingUser(false)
      setUserForm({ username: '', email: '', password: '', role: 'Operator' })
      fetchUsers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Creation failed')
    } finally {
      setLoading(false)
    }
  }

  const handleUpdateUser = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      await axios.put(`${API}/api/auth/users/${editingUser.id}`, userForm, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      toast.success('User updated successfully')
      setEditingUser(null)
      setUserForm({ username: '', email: '', password: '', role: 'Operator' })
      fetchUsers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Update failed')
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteUser = async (userId) => {
    if (!window.confirm('Are you sure you want to delete this user?')) return
    try {
      await axios.delete(`${API}/api/auth/users/${userId}`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      })
      toast.success('User deleted')
      fetchUsers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Deletion failed')
    }
  }

  const openEdit = (u) => {
    setEditingUser(u)
    setUserForm({
      username: u.username,
      email: u.email,
      password: '',
      role: u.role
    })
    setIsAddingUser(true)
  }

  const togglePass = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setShowPass(!showPass)
  }

  const role = user?.role?.toLowerCase()
  const isAdmin = role === 'admin' || role === 'developer'

  return (
    <div className="settings-container">
      <div className="settings-header">
        <h1>System Settings</h1>
        <p>Manage your account and team</p>
      </div>

      <div className="settings-layout">
        {/* Sidebar Navigation */}
        <aside className="settings-nav">
          <button 
            className={`settings-nav-item ${activeTab === 'account' ? 'active' : ''}`}
            onClick={() => setActiveTab('account')}
          >
            <User size={18} /> My Account
          </button>
          {isAdmin && (
            <button 
              className={`settings-nav-item ${activeTab === 'pos' ? 'active' : ''}`}
              onClick={() => setActiveTab('pos')}
            >
              <Percent size={18} /> POS / PVS Setting
            </button>
          )}
          {isAdmin && (
            <button 
              className={`settings-nav-item ${activeTab === 'printer' ? 'active' : ''}`}
              onClick={() => setActiveTab('printer')}
            >
              <Printer size={18} /> Printer Settings
            </button>
          )}
          {isAdmin && (
            <button 
              className={`settings-nav-item ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => setActiveTab('users')}
            >
              <Users size={18} /> User Management
            </button>
          )}
          {isAdmin && (
            <button 
              className={`settings-nav-item ${activeTab === 'stock_deduction' ? 'active' : ''}`}
              onClick={() => setActiveTab('stock_deduction')}
            >
              <Boxes size={18} /> Stock Deduction
            </button>
          )}
          {isAdmin && (
            <button 
              className={`settings-nav-item ${activeTab === 'expenses_khata' ? 'active' : ''}`}
              onClick={() => setActiveTab('expenses_khata')}
            >
              <Receipt size={18} /> Expenses &amp; Khata
            </button>
          )}
          {isAdmin && (
            <button 
              className={`settings-nav-item ${activeTab === 'mobile_access' ? 'active' : ''}`}
              onClick={() => setActiveTab('mobile_access')}
            >
              <Smartphone size={18} /> Mobile Device Access
            </button>
          )}
          {role === 'developer' && (
            <button 
              className={`settings-nav-item ${activeTab === 'developer' ? 'active' : ''}`}
              onClick={() => setActiveTab('developer')}
            >
              <Lock size={18} /> Developer
            </button>
          )}
          {role === 'developer' && (
            <button 
              className={`settings-nav-item ${activeTab === 'print_slip' ? 'active' : ''}`}
              onClick={() => setActiveTab('print_slip')}
            >
              <FileText size={18} /> Print Slip Settings
            </button>
          )}
        </aside>

        {/* Content Area */}
        <main className="settings-content">
          {activeTab === 'printer' && isAdmin && (
            <PrinterSettingsCard />
          )}
          {activeTab === 'mobile_access' && isAdmin && (
            <MobileAccessPanel />
          )}
          {activeTab === 'print_slip' && role === 'developer' && (
            <div className="fade-in">
              <PrintSlipSettings />
            </div>
          )}
          {activeTab === 'developer' && role === 'developer' && (
            <div className="settings-card fade-in">
              <div className="card-header">
                <h2>Developer Settings</h2>
                <p>System-level configuration, POS click rules and overrides</p>
              </div>
              <div className="form-grid" style={{ gridTemplateColumns: '1fr', gap: 16 }}>
                {/* 1. Single Item Click Behavior */}
                <div className="form-group" style={{ background: 'var(--surface-2, #f8f9fa)', padding: 18, borderRadius: 10, border: '1px solid var(--border-color, #e0e0e0)' }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
                    Single Item Click Behavior
                  </div>
                  <p style={{ margin: '0 0 12px 0', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    Controls the behavior when clicking a menu item that has only one available size or option. Items with multiple sizes will always show the size selection modal.
                  </p>
                  <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>
                      <input 
                        type="radio" 
                        name="single_item_click_behavior" 
                        value="direct" 
                        checked={singleItemClickBehavior === 'direct'}
                        onChange={() => handleSingleItemClickBehaviorChange('direct')}
                        style={{ accentColor: 'var(--primary, #9A2127)', width: 16, height: 16, cursor: 'pointer' }}
                      />
                      Direct Add to Cart
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>
                      <input 
                        type="radio" 
                        name="single_item_click_behavior" 
                        value="ask" 
                        checked={singleItemClickBehavior === 'ask'}
                        onChange={() => handleSingleItemClickBehaviorChange('ask')}
                        style={{ accentColor: 'var(--primary, #9A2127)', width: 16, height: 16, cursor: 'pointer' }}
                      />
                      Ask Before Adding (Modal)
                    </label>
                  </div>
                </div>

                {/* 2. Duplicate Menu Item Protection */}
                <div className="form-group" style={{ background: 'var(--surface-2, #f8f9fa)', padding: 18, borderRadius: 10, border: '1px solid var(--border-color, #e0e0e0)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                    <span>Duplicate Menu Item Protection</span>
                    <input 
                      type="checkbox" 
                      style={{ width: 20, height: 20, cursor: 'pointer', accentColor: 'var(--primary, #9A2127)' }}
                      checked={duplicateProtection}
                      onChange={toggleDuplicateProtection}
                    />
                  </label>
                  <p style={{ margin: '6px 0 0 0', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    When enabled, prevents accidental double-click additions (5-second protection window) and avoids auto-incrementing quantity upon repeated clicks of an already-added item. Quantity changes must be done via the cart +/- buttons.
                  </p>
                </div>

                {/* 3. Lock System (Pending Dues) */}
                <div className="form-group" style={{ background: 'var(--surface-2, #f8f9fa)', padding: 18, borderRadius: 10, border: '1px solid var(--border-color, #e0e0e0)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 15, fontWeight: 'bold', color: 'var(--red)' }}>
                    <input 
                      type="checkbox" 
                      style={{ width: 18, height: 18, cursor: 'pointer', accentColor: 'var(--red)' }}
                      checked={systemLocked}
                      onChange={toggleSystemLock}
                    />
                    Lock System (Pending Dues)
                  </label>
                  <p style={{ margin: '6px 0 0 28px', fontSize: 13, color: 'var(--text-secondary)' }}>
                    If enabled, all users (except developers) will be locked out of the system and presented with a payment pending screen.
                  </p>
                </div>
              </div>

              <DeveloperDesktopPanel />
            </div>
          )}

          {activeTab === 'account' && (
            <div className="settings-card fade-in">
              <div className="card-header">
                <h2>Account Information</h2>
                <p>Update your profile details and password</p>
              </div>
              <form onSubmit={handleUpdateProfile} className="settings-form">
                <div className="form-grid">
                  <div className="form-group">
                    <label>Username / Display Name</label>
                    <div className="input-with-icon">
                      <User size={16} />
                      <input 
                        type="text" 
                        value={profileForm.username} 
                        onChange={e => setProfileForm({...profileForm, username: e.target.value})}
                        required
                      />
                    </div>
                  </div>
                  <div className="form-group">
                    <label>Email Address</label>
                    <div className="input-with-icon">
                      <Mail size={16} />
                      <input 
                        type="email" 
                        value={profileForm.email} 
                        onChange={e => setProfileForm({...profileForm, email: e.target.value})}
                        required
                      />
                    </div>
                  </div>
                  <div className="form-group">
                    <label>Account Role</label>
                    <div className="input-with-icon readonly">
                      <Shield size={16} />
                      <input type="text" value={user?.role || 'Admin'} readOnly />
                    </div>
                  </div>
                </div>

                <div className="divider" />

                <div className="card-header" style={{ padding: '0 0 16px' }}>
                  <h2>Change Password</h2>
                  <p>Leave blank to keep current password</p>
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label>New Password</label>
                    <div className="input-with-icon">
                      <Lock size={16} />
                      <input 
                        type={showPass ? 'text' : 'password'} 
                        value={profileForm.password} 
                        onChange={e => setProfileForm({...profileForm, password: e.target.value})}
                        placeholder="••••••••"
                      />
                      <button type="button" className="eye-toggle" onClick={togglePass}>
                        {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div className="form-group">
                    <label>Confirm Password</label>
                    <div className="input-with-icon">
                      <Lock size={16} />
                      <input 
                        type={showPass ? 'text' : 'password'} 
                        value={profileForm.confirmPassword} 
                        onChange={e => setProfileForm({...profileForm, confirmPassword: e.target.value})}
                        placeholder="••••••••"
                      />
                      <button type="button" className="eye-toggle" onClick={togglePass}>
                        {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 32 }}>
                  <button type="submit" className="btn-save" disabled={loading}>
                    {loading ? 'Saving...' : <><CheckCircle2 size={18} /> Save Changes</>}
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTab === 'pos' && isAdmin && (
            <div className="settings-card fade-in" style={{ padding: '20px 24px', maxWidth: '100%', overflowX: 'hidden' }}>
              <div className="card-header" style={{ marginBottom: 20 }}>
                <h2 style={{ fontSize: 20, fontWeight: 700 }}>POS / PVS Setting</h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4 }}>
                  Configure sidebar navigation, order discounts, receipt numbering, and table selection.
                </p>
              </div>

              <form onSubmit={handleSavePosSettings} className="settings-form" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {/* 1. Sidebar Navigation Behavior */}
                <div style={{
                  background: 'var(--surface-2, #f8f9fa)',
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border-color, #e0e0e0)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 200, flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 8 }}>
                        Sidebar Hover Behavior
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                        {sidebarHoverBehavior
                          ? 'ON: Moving mouse over sidebar expands it; moving away collapses it.'
                          : 'OFF: Sidebar stays in manual mode (click logo to toggle).'}
                      </p>
                    </div>

                    <div
                      role="button"
                      tabIndex={0}
                      onClick={handleToggleSidebarHover}
                      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggleSidebarHover()}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: sidebarHoverBehavior ? 'var(--green, #10b981)' : '#888' }}>
                        {sidebarHoverBehavior ? 'ON' : 'OFF'}
                      </span>
                      <div style={{
                        width: 44,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: sidebarHoverBehavior ? 'var(--primary, #9A2127)' : '#ccc',
                        position: 'relative',
                        transition: 'background-color 0.2s ease',
                        flexShrink: 0
                      }}>
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          backgroundColor: '#fff',
                          position: 'absolute',
                          top: 3,
                          left: sidebarHoverBehavior ? 23 : 3,
                          transition: 'left 0.2s ease',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
                        }} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 1b. Menu Item Images Toggle (POS & PVS) */}
                <div style={{
                  background: 'var(--surface-2, #f8f9fa)',
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border-color, #e0e0e0)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 200, flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 8 }}>
                        Menu Item Images (POS &amp; PVS)
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                        {showMenuImages
                          ? 'ON: Show product photos on menu item cards in POS and PVS.'
                          : 'OFF: Hide menu item images and remove empty image space for a compact grid.'}
                      </p>
                    </div>

                    <div
                      role="button"
                      tabIndex={0}
                      onClick={handleToggleMenuImages}
                      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggleMenuImages()}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: showMenuImages ? 'var(--green, #10b981)' : '#888' }}>
                        {showMenuImages ? 'ON' : 'OFF'}
                      </span>
                      <div style={{
                        width: 44,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: showMenuImages ? 'var(--primary, #9A2127)' : '#ccc',
                        position: 'relative',
                        transition: 'background-color 0.2s ease',
                        flexShrink: 0
                      }}>
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          backgroundColor: '#fff',
                          position: 'absolute',
                          top: 3,
                          left: showMenuImages ? 23 : 3,
                          transition: 'left 0.2s ease',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
                        }} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Operator Item Permissions (Add Item Page) */}
                <div style={{
                  background: 'var(--surface-2, #f8f9fa)',
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border-color, #e0e0e0)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14
                }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 'bold' }}>Operator Item Permissions (Add Item)</div>
                    <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                      Control whether Operator users can edit or delete menu items on the Add Item page.
                    </p>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>Allow Operator to Edit Items</span>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleToggleOperatorItemPerm('allow_edit')}
                      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggleOperatorItemPerm('allow_edit')}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: operatorItemPerms.allow_edit ? 'var(--green, #10b981)' : '#888' }}>
                        {operatorItemPerms.allow_edit ? 'ON' : 'OFF'}
                      </span>
                      <div style={{ width: 44, height: 24, borderRadius: 12, backgroundColor: operatorItemPerms.allow_edit ? 'var(--primary, #9A2127)' : '#ccc', position: 'relative', transition: 'background-color 0.2s ease', flexShrink: 0 }}>
                        <div style={{ width: 18, height: 18, borderRadius: '50%', backgroundColor: '#fff', position: 'absolute', top: 3, left: operatorItemPerms.allow_edit ? 23 : 3, transition: 'left 0.2s ease', boxShadow: '0 1px 3px rgba(0,0,0,0.3)' }} />
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTop: '1px dashed var(--border-color, #ddd)', paddingTop: 10 }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>Allow Operator to Delete Items</span>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleToggleOperatorItemPerm('allow_delete')}
                      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggleOperatorItemPerm('allow_delete')}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: operatorItemPerms.allow_delete ? 'var(--green, #10b981)' : '#888' }}>
                        {operatorItemPerms.allow_delete ? 'ON' : 'OFF'}
                      </span>
                      <div style={{ width: 44, height: 24, borderRadius: 12, backgroundColor: operatorItemPerms.allow_delete ? 'var(--primary, #9A2127)' : '#ccc', position: 'relative', transition: 'background-color 0.2s ease', flexShrink: 0 }}>
                        <div style={{ width: 18, height: 18, borderRadius: '50%', backgroundColor: '#fff', position: 'absolute', top: 3, left: operatorItemPerms.allow_delete ? 23 : 3, transition: 'left 0.2s ease', boxShadow: '0 1px 3px rgba(0,0,0,0.3)' }} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Order Discounts */}
                <div style={{
                  background: 'var(--surface-2, #f8f9fa)',
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border-color, #e0e0e0)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 200, flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 'bold' }}>Automatic Order Discount</div>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                        Automatically apply default discount percentage or fixed amount to orders.
                      </p>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                      <input 
                        type="checkbox" 
                        style={{ width: 18, height: 18, cursor: 'pointer' }}
                        checked={posSettings.enableAutoDiscount}
                        onChange={e => setPosSettings({ ...posSettings, enableAutoDiscount: e.target.checked })}
                      />
                      {posSettings.enableAutoDiscount ? 'Enabled' : 'Disabled'}
                    </label>
                  </div>

                  {posSettings.enableAutoDiscount && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, paddingTop: 10, borderTop: '1px dashed var(--border-color, #ddd)' }}>
                      <div>
                        <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Default Discount Value</label>
                        <div className="input-with-icon">
                          <Percent size={16} />
                          <input 
                            type="number"
                            step="0.1"
                            min="0"
                            placeholder="e.g. 10"
                            value={posSettings.defaultDiscountPercent ?? ''}
                            onChange={e => setPosSettings({ ...posSettings, defaultDiscountPercent: parseFloat(e.target.value) || 0 })}
                            style={{ padding: '8px 12px 8px 36px', fontSize: 13, width: '100%' }}
                          />
                        </div>
                      </div>
                      <div>
                        <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 6 }}>Discount Mode</label>
                        <div style={{ display: 'flex', gap: 16, alignItems: 'center', height: 38 }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
                            <input 
                              type="radio" 
                              name="defaultType" 
                              value="percent" 
                              checked={posSettings.defaultType === 'percent'} 
                              onChange={e => setPosSettings({ ...posSettings, defaultType: e.target.value })} 
                            />
                            Percentage (%)
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
                            <input 
                              type="radio" 
                              name="defaultType" 
                              value="amount" 
                              checked={posSettings.defaultType === 'amount'} 
                              onChange={e => setPosSettings({ ...posSettings, defaultType: e.target.value })} 
                            />
                            Fixed ({CURRENCY})
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  <div style={{ paddingTop: 8 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
                      <input 
                        type="checkbox" 
                        style={{ width: 16, height: 16, cursor: 'pointer' }}
                        checked={posSettings.allowDiscountEdit !== false}
                        onChange={e => setPosSettings({ ...posSettings, allowDiscountEdit: e.target.checked })}
                      />
                      Allow Operators / Staff to Edit or Override Discount Field
                    </label>
                  </div>
                </div>

                {/* 3. Slip Number Settings */}
                <div style={{
                  background: 'var(--surface-2, #f8f9fa)',
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border-color, #e0e0e0)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 200, flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Hash size={16} /> Receipt Slip Numbering
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                        {posSettings.enableSlipNumber !== false 
                          ? 'ON: Sequential slip number printed on customer receipts.' 
                          : 'OFF: Slip numbers hidden on printed receipts.'}
                      </p>
                    </div>

                    <div 
                      role="button"
                      tabIndex={0}
                      onClick={handleToggleSlipNumber}
                      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggleSlipNumber()}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: posSettings.enableSlipNumber !== false ? 'var(--green, #10b981)' : '#888' }}>
                        {posSettings.enableSlipNumber !== false ? 'ON' : 'OFF'}
                      </span>
                      <div style={{
                        width: 44,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: posSettings.enableSlipNumber !== false ? 'var(--primary, #9A2127)' : '#ccc',
                        position: 'relative',
                        transition: 'background-color 0.2s',
                        flexShrink: 0
                      }}>
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          backgroundColor: '#fff',
                          position: 'absolute',
                          top: 3,
                          left: posSettings.enableSlipNumber !== false ? 23 : 3,
                          transition: 'left 0.2s',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
                        }} />
                      </div>
                    </div>
                  </div>

                  {posSettings.enableSlipNumber !== false && (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px dashed var(--border-color, #ddd)' }}>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                        Starting / Next Slip Number <span style={{ fontWeight: 'normal', color: 'var(--text-secondary)' }}>(Optional)</span>
                      </label>
                      <div className="input-with-icon" style={{ maxWidth: 260 }}>
                        <Hash size={16} />
                        <input 
                          type="number"
                          min="1"
                          placeholder="Automatic sequence"
                          value={posSettings.nextSlipNumber ?? ''}
                          onChange={e => setPosSettings({ 
                            ...posSettings, 
                            nextSlipNumber: e.target.value === '' ? '' : parseInt(e.target.value, 10) 
                          })}
                          style={{ padding: '8px 12px 8px 36px', fontSize: 13, width: '100%' }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Dine-In Table Management Setting */}
                <div style={{
                  background: 'var(--surface-2, #f8f9fa)',
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border-color, #e0e0e0)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 200, flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Utensils size={16} /> Dine-In Table Selection
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                        {tableSelectionEnabled 
                          ? 'ON: Dine-In opens table grid first before menu items.' 
                          : 'OFF: Dine-In opens menu items directly.'}
                      </p>
                    </div>

                    <div 
                      role="button"
                      tabIndex={0}
                      onClick={handleToggleTableSelection}
                      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggleTableSelection()}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 'bold', color: tableSelectionEnabled ? 'var(--green, #10b981)' : '#888' }}>
                        {tableSelectionEnabled ? 'ON' : 'OFF'}
                      </span>
                      <div style={{
                        width: 44,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: tableSelectionEnabled ? 'var(--primary, #9A2127)' : '#ccc',
                        position: 'relative',
                        transition: 'background-color 0.2s ease',
                        flexShrink: 0
                      }}>
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          backgroundColor: '#fff',
                          position: 'absolute',
                          top: 3,
                          left: tableSelectionEnabled ? 23 : 3,
                          transition: 'left 0.2s ease',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
                        }} />
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  <button type="submit" className="btn-save">
                    <CheckCircle2 size={18} /> Save POS Setting
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTab === 'users' && isAdmin && (
            <div className="fade-in">
              {isAddingUser ? (
                <div className="settings-card">
                  <div className="card-header">
                    <h2>{editingUser ? 'Edit User' : 'Add New User'}</h2>
                    <p>{editingUser ? `Updating details for ${editingUser.username}` : 'Create a new account for your team'}</p>
                  </div>
                  <form onSubmit={editingUser ? handleUpdateUser : handleCreateUser} className="settings-form">
                    <div className="form-grid">
                      <div className="form-group">
                        <label>Username</label>
                        <input 
                          type="text" 
                          value={userForm.username} 
                          onChange={e => setUserForm({...userForm, username: e.target.value})}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label>Email Address</label>
                        <input 
                          type="email" 
                          value={userForm.email} 
                          onChange={e => setUserForm({...userForm, email: e.target.value})}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label>Role</label>
                        <select 
                          value={userForm.role}
                          onChange={e => setUserForm({...userForm, role: e.target.value})}
                        >
                          <option value="Admin">Admin</option>
                          <option value="Operator">Operator</option>
                          <option value="Stock Manager">Stock Manager</option>
                          {user?.role?.toLowerCase() === 'developer' && <option value="Developer">Developer</option>}
                        </select>
                      </div>
                      <div className="form-group">
                        <label>{editingUser ? 'New Password (Optional)' : 'Password'}</label>
                        <input 
                          type="password" 
                          value={userForm.password} 
                          onChange={e => setUserForm({...userForm, password: e.target.value})}
                          required={!editingUser}
                          placeholder={editingUser ? 'Leave blank to keep current' : ''}
                          disabled={editingUser?.role?.toLowerCase() === 'developer' && user.role?.toLowerCase() !== 'developer'}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 12, marginTop: 24 }}>
                      <button type="submit" className="btn-save" disabled={loading}>
                        {loading ? 'Processing...' : editingUser ? 'Update User' : 'Create User'}
                      </button>
                      <button 
                        type="button" 
                        className="btn-cancel" 
                        onClick={() => {
                          setIsAddingUser(false)
                          setEditingUser(null)
                          setUserForm({ username: '', email: '', password: '', role: 'Operator' })
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <div className="settings-card">
                  <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <h2>Team Members</h2>
                      <p>Manage access levels and account status</p>
                    </div>
                    <button className="btn-add-user" onClick={() => setIsAddingUser(true)}>
                      <UserPlus size={18} /> Add User
                    </button>
                  </div>
                  
                  <div className="users-table-wrap">
                    <table className="users-table">
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Role</th>
                          <th>Date Joined</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {users.map(u => (
                          <tr key={u.id}>
                            <td>
                              <div className="user-info-cell">
                                <div className="user-avatar-sm">
                                  {u.username[0].toUpperCase()}
                                </div>
                                <div>
                                  <div className="user-name">{u.username}</div>
                                  <div className="user-email">{u.email}</div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className={`role-badge ${u.role.toLowerCase()}`}>
                                {u.role === 'Admin' ? <ShieldCheck size={14} /> : u.role === 'Developer' ? <Shield size={14} /> : <User size={14} />}
                                {u.role}
                              </span>
                            </td>
                            <td>{new Date(u.created_at).toLocaleDateString()}</td>
                            <td>
                              <div className="user-actions">
                                <button 
                                  className="action-btn edit" 
                                  onClick={() => openEdit(u)} 
                                  title="Edit User"
                                  disabled={u.role?.toLowerCase() === 'developer' && user.role?.toLowerCase() !== 'developer'}
                                >
                                  <Pencil size={16} />
                                </button>
                                <button 
                                  className="action-btn delete" 
                                  onClick={() => handleDeleteUser(u.id)} 
                                  title="Delete User"
                                  disabled={(u.id === user.id) || (u.role?.toLowerCase() === 'developer' && user.role?.toLowerCase() !== 'developer')}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'stock_deduction' && isAdmin && (
            <div className="settings-card fade-in">
              <div className="card-header">
                <h2>Inventory &amp; Stock Deduction Settings</h2>
                <p>Configure how recipe ingredients and stock are deducted when orders are placed and completed.</p>
              </div>

              <div className="stock-deduction-grid">
                {/* Policy 1: protect_negative */}
                <div 
                  className={`stock-deduction-card ${stockDeductionPolicy === 'protect_negative' ? 'selected' : ''}`}
                  onClick={() => !savingDeduction && handleSaveStockDeductionPolicy('protect_negative')}
                >
                  <div className="stock-deduction-header">
                    <span className="stock-deduction-title">
                      <ShieldCheck size={20} color="#10b981" /> Prevent Negative Stock
                    </span>
                    <input 
                      type="radio" 
                      name="stock_deduction_policy" 
                      checked={stockDeductionPolicy === 'protect_negative'} 
                      onChange={() => handleSaveStockDeductionPolicy('protect_negative')}
                      style={{ accentColor: 'var(--primary)' }}
                    />
                  </div>
                  <div className="stock-deduction-desc">
                    Checks stock availability prior to order completion. If any ingredient is insufficient, the order is blocked with a detailed breakdown of required vs available quantities.
                  </div>
                  <span className="stock-deduction-badge" style={{ background: '#dcfce7', color: '#15803d' }}>
                    Recommended &bull; Strict Protection
                  </span>
                </div>

                {/* Policy 2: allow_negative */}
                <div 
                  className={`stock-deduction-card ${stockDeductionPolicy === 'allow_negative' ? 'selected' : ''}`}
                  onClick={() => !savingDeduction && handleSaveStockDeductionPolicy('allow_negative')}
                >
                  <div className="stock-deduction-header">
                    <span className="stock-deduction-title">
                      <Database size={20} color="#3b82f6" /> Allow Negative Stock
                    </span>
                    <input 
                      type="radio" 
                      name="stock_deduction_policy" 
                      checked={stockDeductionPolicy === 'allow_negative'} 
                      onChange={() => handleSaveStockDeductionPolicy('allow_negative')}
                      style={{ accentColor: 'var(--primary)' }}
                    />
                  </div>
                  <div className="stock-deduction-desc">
                    Always deducts stock automatically upon order placement/completion. Orders are never blocked even if stock is 0 or low; stock quantities can drop below zero into negative balances.
                  </div>
                  <span className="stock-deduction-badge" style={{ background: '#dbeafe', color: '#1d4ed8' }}>
                    Non-Blocking &bull; Auto-Deduct
                  </span>
                </div>

                {/* Policy 3: custom_item_wise */}
                <div 
                  className={`stock-deduction-card ${stockDeductionPolicy === 'custom_item_wise' ? 'selected' : ''}`}
                  onClick={() => !savingDeduction && handleSaveStockDeductionPolicy('custom_item_wise')}
                >
                  <div className="stock-deduction-header">
                    <span className="stock-deduction-title">
                      <Percent size={20} color="#8b5cf6" /> Custom Item-Wise
                    </span>
                    <input 
                      type="radio" 
                      name="stock_deduction_policy" 
                      checked={stockDeductionPolicy === 'custom_item_wise'} 
                      onChange={() => handleSaveStockDeductionPolicy('custom_item_wise')}
                      style={{ accentColor: 'var(--primary)' }}
                    />
                  </div>
                  <div className="stock-deduction-desc">
                    Granular stock control. Stock is only deducted for menu items and recipe ingredients that have their individual "Deduct Stock" toggle turned ON.
                  </div>
                  <span className="stock-deduction-badge" style={{ background: '#ede9fe', color: '#6d28d9' }}>
                    Item &amp; Ingredient Controlled
                  </span>
                </div>

                {/* Policy 4: disabled */}
                <div 
                  className={`stock-deduction-card ${stockDeductionPolicy === 'disabled' ? 'selected' : ''}`}
                  onClick={() => !savingDeduction && handleSaveStockDeductionPolicy('disabled')}
                >
                  <div className="stock-deduction-header">
                    <span className="stock-deduction-title">
                      <AlertCircle size={20} color="#ef4444" /> Stock Deduction Disabled
                    </span>
                    <input 
                      type="radio" 
                      name="stock_deduction_policy" 
                      checked={stockDeductionPolicy === 'disabled'} 
                      onChange={() => handleSaveStockDeductionPolicy('disabled')}
                      style={{ accentColor: 'var(--primary)' }}
                    />
                  </div>
                  <div className="stock-deduction-desc">
                    Disables all automatic stock deduction when orders are placed or completed. Recipe ingredients and current stock balances will remain completely unchanged.
                  </div>
                  <span className="stock-deduction-badge" style={{ background: '#fee2e2', color: '#b91c1c' }}>
                    Disabled &bull; No Deduction
                  </span>
                </div>
              </div>

              {savingDeduction && (
                <div style={{ marginTop: 15, fontSize: 13, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="spin" style={{ display: 'inline-block' }}>⟳</span> Saving policy...
                </div>
              )}

              {/* Stock Manager Role Optional Permissions */}
              <div style={{
                marginTop: 24,
                background: 'var(--surface-2, #f8f9fa)',
                padding: 16,
                borderRadius: 10,
                border: '1px solid var(--border-color, #e0e0e0)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap'
              }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontSize: 15, fontWeight: 'bold' }}>Stock Manager — Allow Minus / Remove Stock</div>
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                    {stockManagerPerms.allow_minus
                      ? 'ON: Stock Manager users can both Add and Minus/Remove stock.'
                      : 'OFF (Default): Stock Manager users can only Add stock (cannot Minus/Remove stock).'}
                  </p>
                </div>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={handleToggleStockManagerMinus}
                  onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggleStockManagerMinus()}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}
                >
                  <span style={{ fontSize: 12, fontWeight: 'bold', color: stockManagerPerms.allow_minus ? 'var(--green, #10b981)' : '#888' }}>
                    {stockManagerPerms.allow_minus ? 'ON' : 'OFF'}
                  </span>
                  <div style={{ width: 44, height: 24, borderRadius: 12, backgroundColor: stockManagerPerms.allow_minus ? 'var(--primary, #9A2127)' : '#ccc', position: 'relative', transition: 'background-color 0.2s ease', flexShrink: 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: '50%', backgroundColor: '#fff', position: 'absolute', top: 3, left: stockManagerPerms.allow_minus ? 23 : 3, transition: 'left 0.2s ease', boxShadow: '0 1px 3px rgba(0,0,0,0.3)' }} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'expenses_khata' && isAdmin && (
            <div className="settings-card fade-in">
              <div className="card-header">
                <h2>Expenses &amp; Khata Module Settings</h2>
                <p>Configure expense modules, production cost synchronization, and review role access permissions.</p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 15 }}>
                {/* Salary Expense Toggle */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', background: 'var(--surface-2, #f8f9fa)', borderRadius: 10, border: '1px solid var(--border-color, #e5e7eb)' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 600 }}>Enable Salary Expenses</h4>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                      When enabled, Salary Expenses will appear in the Expenses dashboard and category summary. When disabled, it is hidden from entry and summaries without deleting past records.
                    </p>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer', marginLeft: 16 }}>
                    <input 
                      type="checkbox" 
                      checked={!!expensesSettings.enable_salary_expenses} 
                      onChange={(e) => handleSaveExpensesSettings({ enable_salary_expenses: e.target.checked })}
                      disabled={savingExpensesSettings}
                      style={{ width: 22, height: 22, accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                  </label>
                </div>

                {/* Manual Production Cost Toggle */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', background: 'var(--surface-2, #f8f9fa)', borderRadius: 10, border: '1px solid var(--border-color, #e5e7eb)' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 600 }}>Add Manual Production Cost to Expenses</h4>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                      When enabled, finalized manual ingredient consumption costs from the Production Cost module automatically appear in the Expenses sheet with unique date references to avoid duplicates.
                    </p>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer', marginLeft: 16 }}>
                    <input 
                      type="checkbox" 
                      checked={!!expensesSettings.enable_manual_production_cost} 
                      onChange={(e) => handleSaveExpensesSettings({ enable_manual_production_cost: e.target.checked })}
                      disabled={savingExpensesSettings}
                      style={{ width: 22, height: 22, accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                  </label>
                </div>

                {/* Automatic Stock Deduction Cost Toggle */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', background: 'var(--surface-2, #f8f9fa)', borderRadius: 10, border: '1px solid var(--border-color, #e5e7eb)' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 600 }}>Add Automatic Stock Deduction Cost to Expenses</h4>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                      When enabled, the cost of ingredients automatically consumed during order completions is calculated and included in the financial expense reporting.
                    </p>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer', marginLeft: 16 }}>
                    <input 
                      type="checkbox" 
                      checked={!!expensesSettings.enable_auto_production_cost} 
                      onChange={(e) => handleSaveExpensesSettings({ enable_auto_production_cost: e.target.checked })}
                      disabled={savingExpensesSettings}
                      style={{ width: 22, height: 22, accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                  </label>
                </div>

                {/* Role Permissions Summary */}
                <div style={{ padding: '16px', background: '#f0fdf4', borderRadius: 10, border: '1px solid #bbf7d0', marginTop: 10 }}>
                  <h4 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600, color: '#166534' }}>
                    Role &amp; Security Permissions Overview
                  </h4>
                  <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13, color: '#15803d', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <li><strong>Edit / Delete Finalized Expenses:</strong> Restricted to <em>Admin</em> &amp; <em>Developer</em> roles with mandatory audit history tracking.</li>
                    <li><strong>Khata Module Access &amp; Customer Ledger:</strong> Available to <em>Admin</em>, <em>Developer</em>, and <em>Operator</em> (cashiers can select Khata and record payments).</li>
                    <li><strong>Discount Packages &amp; Custom Rules Management:</strong> Restricted to <em>Admin</em> &amp; <em>Developer</em> roles.</li>
                    <li><strong>Manual Production Cost Daily Entries:</strong> Accessible to <em>Admin</em>, <em>Developer</em>, and <em>Operator</em> roles for daily morning &amp; evening stock audits.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      <style>{`
        .settings-container {
          padding: 24px;
          max-width: 1200px;
          margin: 0 auto;
        }

        .settings-header {
          margin-bottom: 32px;
        }

        .settings-header h1 {
          margin: 0;
          font-size: 24px;
          font-weight: 800;
          color: var(--text-primary);
        }

        .settings-header p {
          margin: 4px 0 0;
          color: var(--text-secondary);
          font-size: 14px;
        }

        .settings-layout {
          display: grid;
          grid-template-columns: 240px 1fr;
          gap: 32px;
          align-items: start;
        }

        /* Nav Sidebar */
        .settings-nav {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .settings-nav-item {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px 16px;
          border-radius: 12px;
          border: none;
          background: transparent;
          color: var(--text-secondary);
          font-size: 14px;
          font-weight: 600;
          text-align: left;
          cursor: pointer;
          transition: all 0.2s;
        }

        .settings-nav-item:hover {
          background: var(--surface-2);
          color: var(--text-primary);
        }

        .settings-nav-item.active {
          background: color-mix(in srgb, var(--red) 10%, transparent);
          color: var(--red);
          border: 1px solid color-mix(in srgb, var(--red) 20%, transparent);
        }

        /* Settings Card */
        .settings-card {
          background: white;
          border: 1px solid var(--surface-2);
          border-radius: 20px;
          padding: 24px;
          box-shadow: var(--shadow);
        }

        .card-header {
          margin-bottom: 24px;
        }

        .card-header h2 {
          margin: 0;
          font-size: 18px;
          color: var(--text-primary);
          font-weight: 700;
        }

        .card-header p {
          margin: 4px 0 0;
          color: var(--text-muted);
          font-size: 14px;
        }

        /* Form Styling */
        .settings-form {
          display: flex;
          flex-direction: column;
        }

        .form-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 20px;
        }

        .form-group {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .form-group label {
          font-size: 13px;
          font-weight: 600;
          color: var(--text-secondary);
        }

        .input-with-icon {
          position: relative;
          width: 100%;
          display: flex;
          align-items: center;
        }

        .input-with-icon svg:first-child {
          position: absolute;
          left: 14px;
          color: var(--text-muted);
          z-index: 10;
          pointer-events: none;
        }

        .input-with-icon input, 
        .form-group input, 
        .form-group select {
          width: 100%;
          padding: 12px 42px 12px 42px;
          background: var(--surface);
          border: 1.5px solid var(--surface-2);
          border-radius: 12px;
          color: var(--text-primary);
          font-size: 14px;
          outline: none;
          transition: all 0.2s;
          display: block;
        }

        .form-group input:not([readonly]):focus,
        .form-group select:focus {
          border-color: var(--red);
          background: white;
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--red) 10%, transparent);
        }

        .input-with-icon.readonly input {
          background: var(--surface-2);
          color: var(--text-muted);
          cursor: default;
        }

        .form-group select {
          padding-left: 14px;
          appearance: none;
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='rgba(0,0,0,0.3)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
          background-repeat: no-repeat;
          background-position: right 14px center;
        }

        .input-with-icon .eye-toggle {
          position: absolute;
          right: 4px;
          top: 50%;
          transform: translateY(-50%);
          background: transparent;
          border: none;
          color: var(--text-muted);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          z-index: 20;
          transition: all 0.2s;
        }

        .input-with-icon .eye-toggle:hover {
          background: var(--surface-2);
          color: var(--red);
        }

        .divider {
          height: 1px;
          background: var(--surface-2);
          margin: 32px 0;
        }

        /* Buttons */
        .btn-save {
          padding: 12px 24px;
          background: linear-gradient(135deg, var(--red), var(--red-dark));
          border: none;
          border-radius: 10px;
          color: #fff;
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          transition: all 0.2s;
          box-shadow: 0 4px 12px rgba(227, 24, 55, 0.2);
        }

        .btn-save:hover { 
          opacity: 0.95;
          transform: translateY(-1px);
          box-shadow: 0 6px 16px rgba(227, 24, 55, 0.3);
        }
        
        .btn-save:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }

        .btn-cancel {
          padding: 12px 24px;
          background: white;
          border: 1.5px solid var(--surface-2);
          border-radius: 10px;
          color: var(--text-secondary);
          font-size: 15px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s;
        }
        
        .btn-cancel:hover {
          background: var(--surface);
          color: var(--text-primary);
        }

        .btn-add-user {
          padding: 10px 16px;
          background: color-mix(in srgb, var(--red) 10%, transparent);
          border: 1px solid color-mix(in srgb, var(--red) 20%, transparent);
          border-radius: 10px;
          color: var(--red);
          font-size: 14px;
          font-weight: 600;
          display: flex;
          align-items: center;
          gap: 8px;
          cursor: pointer;
          transition: all 0.2s;
        }
        
        .btn-add-user:hover {
          background: var(--red);
          color: white;
        }

        /* Users Table */
        .users-table-wrap {
          margin-top: 16px;
          overflow-x: auto;
        }

        .users-table {
          width: 100%;
          border-collapse: collapse;
        }

        .users-table th {
          text-align: left;
          padding: 12px 16px;
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 1px;
          color: var(--text-muted);
          border-bottom: 2px solid var(--surface-2);
        }

        .users-table td {
          padding: 16px;
          border-bottom: 1px solid var(--surface-2);
          color: var(--text-primary);
        }

        .user-info-cell {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .user-avatar-sm {
          width: 32px;
          height: 32px;
          border-radius: 10px;
          background: linear-gradient(135deg, var(--red), var(--orange));
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          font-weight: bold;
          font-size: 14px;
        }

        .user-name {
          font-size: 14px;
          font-weight: 600;
          color: var(--text-primary);
        }

        .user-email {
          font-size: 12px;
          color: var(--text-muted);
        }

        .role-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
        }

        .role-badge.admin { background: color-mix(in srgb, var(--red) 10%, transparent); color: var(--red); }
        .role-badge.developer { background: color-mix(in srgb, #6366f1 10%, transparent); color: #6366f1; }
        .role-badge.operator { background: rgba(74,144,226,0.1); color: #4A90E2; }

        .user-actions {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
        }

        .action-btn {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          border: 1px solid var(--surface-2);
          background: white;
          color: var(--text-muted);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s;
        }

        .action-btn:hover:not(:disabled) {
          border-color: var(--text-primary);
          color: var(--text-primary);
          background: var(--surface);
        }

        .action-btn.delete:hover:not(:disabled) {
          border-color: #ff6b6b;
          color: #ff6b6b;
          background: #fff5f5;
        }
        
        .action-btn:disabled {
          opacity: 0.3;
          cursor: not-allowed;
        }

        .fade-in {
          animation: fadeIn 0.3s ease-in-out;
        }

        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @media (max-width: 1000px) {
          .settings-layout {
            grid-template-columns: 1fr;
          }
          
          .settings-nav {
            flex-direction: row;
            overflow-x: auto;
            padding-bottom: 8px;
          }
          
          .form-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  )
}
