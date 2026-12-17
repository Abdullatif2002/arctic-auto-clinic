import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom'

import App from './App'
import AdminDashboard from './pages/AdminDashboard'
import AdminBookings from './pages/AdminBookings'
import AdminServices from './pages/AdminServices'
import AdminLogin from './pages/AdminLogin'
import ProtectedRoute from './components/ProtectedRoute'
import CustomerProtectedRoute from './components/CustomerProtectedRoute'
import CustomerAuth from './pages/CustomerAuth'
import CustomerProfile from './pages/CustomerProfile'
import CustomerVehicles from './pages/CustomerVehicles'
import CustomerBookings from './pages/CustomerBookings'
import CustomerPayments from './pages/CustomerPayments'
import AdminPayments from './pages/AdminPayments'

import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />

        <Route path="/admin/login" element={<AdminLogin />} />

        <Route path="/customer/login" element={<CustomerAuth />} />
        <Route path="/customer/register" element={<CustomerAuth />} />

        <Route element={<CustomerProtectedRoute />}>
          <Route path="/customer/profile" element={<CustomerProfile />} />
          <Route path="/customer/vehicles" element={<CustomerVehicles />} />
          <Route path="/customer/bookings" element={<CustomerBookings />} />
          <Route path="/customer/payments" element={<CustomerPayments />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/bookings" element={<AdminBookings />} />
          <Route path="/admin/services" element={<AdminServices />} />
          <Route path="/admin/payments" element={<AdminPayments />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
