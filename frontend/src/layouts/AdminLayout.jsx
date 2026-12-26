import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'

const links = [
  { to: '/admin', label: 'Overview', icon: '📊', end: true, notFor: 'support_agent' },
  { to: '/admin/products', label: 'Products & Stock', icon: '📦', role: 'Product Manager', only: 'product_manager' },
  { to: '/admin/comments', label: 'Review Approval', icon: '💬', role: 'Product Manager', only: 'product_manager' },
  { to: '/admin/orders', label: 'Deliveries', icon: '🚚', role: 'Product Manager', only: 'product_manager' },
  { to: '/admin/invoices', label: 'Invoices', icon: '🧾', role: 'Managers', onlyAny: ['product_manager', 'sales_manager'] },
  { to: '/admin/pricing', label: 'Prices & Discounts', icon: '🏷️', role: 'Sales Manager', only: 'sales_manager' },
  { to: '/admin/refunds', label: 'Returns & Refunds', icon: '↩️', role: 'Sales Manager', only: 'sales_manager' },
  { to: '/admin/reports', label: 'Revenue & Profit', icon: '💰', role: 'Sales Manager', only: 'sales_manager' },
  { to: '/admin/chats', label: 'Live Chat', icon: '🎧', role: 'Support Agent', only: 'support_agent' },
]

export default function AdminLayout() {
  const [open, setOpen] = useState(false)
  const { user } = useAuth()
  return (
    <div className="admin">
      <aside className={`admin-side ${open ? 'open' : ''}`}>
        <Link to="/admin" className="logo light">Skin<span>Wise</span> <small>Admin</small></Link>
        <nav>
          {links.filter((l) => (!l.only || l.only === user.role) && (!l.onlyAny || l.onlyAny.includes(user.role)) && l.notFor !== user.role).map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} onClick={() => setOpen(false)}>
              <span>{l.icon}</span> {l.label}
              {l.role && <small>{l.role}</small>}
            </NavLink>
          ))}
        </nav>
        <Link to="/" className="back-store">← Back to store</Link>
      </aside>
      {/* Phones: tapping anywhere outside the open menu closes it (DP-73) */}
      {open && <div className="admin-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="admin-main">
        <div className="admin-top">
          <button className="burger" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
          <span className="muted">Admin Panel</span>
        </div>
        <main className="admin-content"><Outlet /></main>
      </div>
    </div>
  )
}
