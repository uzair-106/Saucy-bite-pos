import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

export default function ProtectedRoute({ children, allowedRoles }) {
  const { isAuthenticated, user } = useAuth()
  
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  // Developer role has absolute access
  if (user?.role?.toLowerCase() === 'developer') {
    return children
  }

  // If allowedRoles is provided, check if user's role is in the list (case-insensitive)
  if (allowedRoles) {
    const currentRole = (user?.role || '').toLowerCase();
    const isAllowed = allowedRoles.some(r => r.toLowerCase() === currentRole);
    if (!isAllowed) {
      if (currentRole === 'stock manager') {
        return <Navigate to="/stock-management" replace />
      }
      return <Navigate to="/" replace />
    }
  }

  return children
}
