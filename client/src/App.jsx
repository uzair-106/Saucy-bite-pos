import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { AuthProvider } from './contexts/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import Login from './pages/Login'
import LockedScreen from './pages/LockedScreen'
import Dashboard from './pages/Dashboard'
import POS from './pages/POS'
import Inventory from './pages/Inventory'
import Reports from './pages/Reports'
import HoldPayments from './pages/HoldPayments'
import Settings from './pages/Settings'
import SalesItem from './pages/SalesItem'
import CancelRequests from './pages/CancelRequests'
import StockManagement from './pages/StockManagement'
import ProductCostManagement from './pages/ProductCostManagement'
import Expenses from './pages/Expenses'
import Khata from './pages/Khata'
import ManualProductionCost from './pages/ManualProductionCost'
import PrintSlipSettings from './pages/PrintSlipSettings'
import HelpSupport from './pages/HelpSupport'
import MobilePOS from './pages/MobilePOS'
import { POSProvider } from './contexts/POSContext'
import LicenseGate from './components/LicenseGate'
import './index.css'

const isElectronFile = typeof window !== 'undefined' && (Boolean(window.electronAPI?.isElectron) || window.location.protocol === 'file:')
const AppRouter = isElectronFile ? HashRouter : BrowserRouter

export default function App() {
  return (
    <AuthProvider>
      <LicenseGate>
      <POSProvider>
        <Toaster position="top-right" toastOptions={{ style: { fontSize: '14px', borderRadius: '8px' } }} containerStyle={{ zIndex: 999999 }} />
        <AppRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/locked" element={<LockedScreen />} />
          <Route path="/mobile" element={<MobilePOS />} />
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<ProtectedRoute allowedRoles={['Admin', 'Operator']}><Dashboard /></ProtectedRoute>} />
            <Route path="/pos" element={<ProtectedRoute allowedRoles={['Admin', 'Operator']}><POS /></ProtectedRoute>} />
            <Route path="/inventory" element={<ProtectedRoute allowedRoles={['Admin', 'Operator']}><Inventory /></ProtectedRoute>} />
            
            {/* Routes allowed for both Admin and Operator */}
            <Route path="/hold-payments" element={<ProtectedRoute allowedRoles={['Admin', 'Operator']}><HoldPayments /></ProtectedRoute>} />
            <Route path="/today-sales" element={<ProtectedRoute allowedRoles={['Admin', 'Operator']}><Reports isTodaySales={true} /></ProtectedRoute>} />
            <Route path="/sales-item" element={<ProtectedRoute allowedRoles={['Admin']}><SalesItem /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute allowedRoles={['Admin']}><Reports isTodaySales={false} /></ProtectedRoute>} />
            <Route path="/cancel-requests" element={<ProtectedRoute allowedRoles={['Admin']}><CancelRequests /></ProtectedRoute>} />
            <Route path="/stock-management" element={<ProtectedRoute allowedRoles={['Admin', 'Stock Manager']}><StockManagement /></ProtectedRoute>} />
            <Route path="/manual-production-cost" element={<ProtectedRoute allowedRoles={['Admin']}><ManualProductionCost /></ProtectedRoute>} />
            <Route path="/product-cost" element={<ProtectedRoute allowedRoles={['Admin']}><ProductCostManagement /></ProtectedRoute>} />
            
            {/* Finance & Khata */}
            <Route path="/expenses" element={<ProtectedRoute allowedRoles={['Admin', 'Operator']}><Expenses /></ProtectedRoute>} />
            <Route path="/khata" element={<ProtectedRoute allowedRoles={['Admin', 'Operator']}><Khata /></ProtectedRoute>} />
            
            {/* Everyone with a role can access settings and help */}
            <Route path="/settings" element={<Settings />} />
            <Route path="/print-slip-settings" element={<ProtectedRoute allowedRoles={['Developer']}><PrintSlipSettings /></ProtectedRoute>} />
            <Route path="/help-support" element={<HelpSupport />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AppRouter>
      </POSProvider>
      </LicenseGate>
    </AuthProvider>
  )
}
