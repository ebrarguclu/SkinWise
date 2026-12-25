import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import PageHeader from '../../components/PageHeader.jsx'
import { fetchPendingReviews } from '../../api/adminReviews.js'
import { fetchDeliveries } from '../../api/deliveries.js'
import { fetchAdminProducts } from '../../api/adminCatalog.js'
import { fetchRefunds, fetchRevenue } from '../../api/sales.js'
import { formatPrice } from '../../data/products.js'
import { istanbulDay } from '../../lib/reports.js'
import { LOW_STOCK_LIMIT, lowStockProducts } from '../../lib/stock.js'

// Start page of the admin panel: the numbers each manager needs first.
// A number that cannot be loaded shows "—" instead of breaking the page.
async function managerStats(role) {
  const safe = (promise, pick) => promise.then(pick).catch(() => '—')
  if (role === 'product_manager') {
    return Promise.all([
      safe(fetchPendingReviews(), (r) => r.length).then((v) => ({ label: 'Reviews awaiting approval', value: v, icon: '💬', to: '/admin/comments' })),
      safe(fetchDeliveries('processing'), (r) => new Set(r.map((d) => d.orderId)).size).then((v) => ({ label: 'Orders to ship', value: v, icon: '🚚', to: '/admin/orders' })),
      safe(fetchDeliveries('in_transit'), (r) => new Set(r.map((d) => d.orderId)).size).then((v) => ({ label: 'Orders in transit', value: v, icon: '📍', to: '/admin/orders' })),
      safe(fetchAdminProducts(), (r) => lowStockProducts(r).length).then((v) => ({ label: `Low-stock products (${LOW_STOCK_LIMIT} or fewer)`, value: v, icon: '📦', to: '/admin/products?stock=low' })),
    ])
  }
  const today = istanbulDay()
  const monthStart = `${today.slice(0, 8)}01`
  return Promise.all([
    safe(fetchRevenue(monthStart, today), (r) => formatPrice(r.totals.revenue)).then((v) => ({ label: 'Revenue this month', value: v, icon: '💰', to: '/admin/reports' })),
    safe(fetchRevenue(monthStart, today), (r) => formatPrice(r.totals.profit)).then((v) => ({ label: 'Profit this month', value: v, icon: '📈', to: '/admin/reports' })),
    safe(fetchRefunds('requested'), (r) => r.length).then((v) => ({ label: 'Returns waiting', value: v, icon: '↩️', to: '/admin/refunds' })),
    Promise.resolve({ label: 'Invoices', value: '🧾', icon: '', to: '/admin/invoices' }),
  ])
}

export default function AdminDashboard() {
  const { user } = useAuth()
  const [stats, setStats] = useState(null)

  useEffect(() => {
    if (!user || user.role === 'support_agent') return undefined
    let ignore = false
    managerStats(user.role).then((s) => { if (!ignore) setStats(s) })
    return () => { ignore = true }
  }, [user])

  // The manager numbers are not for support agents; their start page is the chat queue.
  if (user?.role === 'support_agent') return <Navigate to="/admin/chats" replace />

  return (
    <>
      <PageHeader title="Overview" subtitle={user?.role === 'sales_manager' ? 'Sales manager' : 'Product manager'} />
      <div className="stats">
        {(stats ?? [1, 2, 3, 4].map((i) => ({ label: 'Loading…', value: '…', icon: '', to: null, key: i }))).map((s) => (
          s.to
            ? <Link key={s.label} to={s.to} className="card pad stat" style={{ color: 'inherit', textDecoration: 'none' }}><span>{s.icon}</span><strong>{s.value}</strong><small className="muted">{s.label}</small></Link>
            : <div key={s.key ?? s.label} className="card pad stat"><span>{s.icon}</span><strong>{s.value}</strong><small className="muted">{s.label}</small></div>
        ))}
      </div>
    </>
  )
}
