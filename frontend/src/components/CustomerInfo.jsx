import { useEffect, useState } from 'react'
import { getCustomer } from '../api/chat.js'
import { StatusBadge } from './OrderStatus.jsx'
import { formatPrice } from '../data/products.js'
import { formatOrderDate } from '../lib/orders.js'
import Loader from './Loader.jsx'
import ErrorMessage from './ErrorMessage.jsx'

// Customer details next to the agent's chat (Madde 13): profile, cart, recent orders with
// their delivery status, and wishlist. Only for a logged-in customer; a guest has none.
export default function CustomerInfo({ conversationId }) {
  const [state, setState] = useState({ loading: true, data: null, error: false })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let ignore = false
    setState({ loading: true, data: null, error: false })
    getCustomer(conversationId)
      .then((data) => { if (!ignore) setState({ loading: false, data, error: false }) })
      .catch(() => { if (!ignore) setState({ loading: false, data: null, error: true }) })
    return () => { ignore = true }
  }, [conversationId, attempt])

  const { loading, data, error } = state
  return (
    <aside className="agent-info" aria-label="Customer details">
      {loading && <Loader inline size="sm" label="Loading customer details…" />}
      {error && <ErrorMessage title="Customer details could not be loaded" message="" onRetry={() => setAttempt((n) => n + 1)} />}
      {data?.guest && (
        <>
          <h3>Guest</h3>
          <p className="muted">This visitor is not logged in, so there are no orders or wishlist to show.</p>
        </>
      )}
      {data && !data.guest && (
        <>
          <h3>👤 Customer</h3>
          <p style={{ margin: 0 }}><strong>{data.customer.name || 'No name'}</strong></p>
          {data.customer.email && <p className="muted" style={{ margin: 0 }}>{data.customer.email}</p>}
          <p className="muted" style={{ margin: '.2rem 0 0' }}>{data.customer.address || 'No home address yet'}</p>

          <h3>📦 Orders ({data.orders.length})</h3>
          {data.orders.length === 0 ? <p className="muted">No orders yet.</p> : (
            <ul>
              {data.orders.map((o) => (
                <li key={o.id} style={{ flexDirection: 'column', gap: '.15rem' }}>
                  <span className="row between center gap-s"><strong>#{o.id}</strong><StatusBadge status={o.status} /></span>
                  <small className="muted">{formatOrderDate(o.createdAt)} · {formatPrice(o.total)}</small>
                  <small className="muted">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</small>
                </li>
              ))}
            </ul>
          )}

          <h3>🛒 Cart ({data.cart.length})</h3>
          {data.cart.length === 0 ? <p className="muted">The cart is empty.</p> : (
            <ul>{data.cart.map((i) => <li key={i.productId}><span>{i.quantity}× {i.name}</span><span>{formatPrice(i.price)}</span></li>)}</ul>
          )}

          <h3>💗 Wishlist ({data.wishlist.length})</h3>
          {data.wishlist.length === 0 ? <p className="muted">The wishlist is empty.</p> : (
            <ul>{data.wishlist.map((i) => <li key={i.productId}><span>{i.name}{!i.inStock && <small className="muted"> (sold out)</small>}</span><span>{formatPrice(i.price)}</span></li>)}</ul>
          )}
        </>
      )}
    </aside>
  )
}
