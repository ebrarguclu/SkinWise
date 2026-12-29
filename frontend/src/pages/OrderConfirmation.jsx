import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { fetchMyOrders } from '../api/orders.js'
import { formatPrice } from '../data/products.js'
import EmptyState from '../components/EmptyState.jsx'
import Loader from '../components/Loader.jsx'
import ErrorMessage from '../components/ErrorMessage.jsx'

// Shown after an approved payment (epic DP-14): order number, status, total
// and a link to the invoice. Checkout passes the order in the navigation state;
// after a page refresh the order is loaded from GET /orders instead.
export default function OrderConfirmation() {
  const { id } = useParams()
  const { state } = useLocation()
  const [order, setOrder] = useState(state?.order ?? null)
  const [missing, setMissing] = useState(false)
  const [failed, setFailed] = useState(false) // the orders could not be loaded (not the same as "not found")
  const [attempt, setAttempt] = useState(0)
  const payment = state?.payment

  useEffect(() => {
    if (order) return
    let ignore = false
    setFailed(false)
    fetchMyOrders()
      .then((orders) => {
        if (ignore) return
        const found = orders.find((o) => String(o.id) === String(id))
        if (found) setOrder(found); else setMissing(true)
      })
      .catch(() => { if (!ignore) setFailed(true) })
    return () => { ignore = true }
  }, [id, order, attempt])

  if (missing) return <EmptyState icon="📦" title="We could not find this order" text="It may belong to another account." actionLabel="My orders" actionTo="/orders" />
  if (failed) return <ErrorMessage title="Your order could not be loaded" message="Your payment is safe. Please check your connection and try again." onRetry={() => setAttempt((n) => n + 1)} />
  if (!order) return <Loader label="Loading your order…" />

  return (
    <div className="card pad confirmation">
      <div className="confirmation-icon" aria-hidden="true">✓</div>
      <h1>Thank you for your order!</h1>
      <p className="muted">Your payment was approved and your order is being prepared.</p>
      <dl className="confirmation-facts">
        <div><dt>Order number</dt><dd>#{order.id}</dd></div>
        <div><dt>Status</dt><dd><span className="pill-status">Processing</span></dd></div>
        <div><dt>Total</dt><dd>{formatPrice(order.totalAmount)}</dd></div>
        {payment?.cardLast4 && <div><dt>Paid with</dt><dd>Card ending in {payment.cardLast4}</dd></div>}
      </dl>
      <ul className="checkout-lines">
        {(order.items || []).map((i) => (
          <li key={i.productId} className="row between">
            <span>{i.name} <span className="muted">× {i.quantity}</span></span>
            <span>{formatPrice(i.unitPrice * i.quantity)}</span>
          </li>
        ))}
      </ul>
      <div className="row gap-s center wrap">
        <Link to={`/orders/${order.id}/invoice`} className="btn btn-primary">View invoice</Link>
        <Link to="/orders" className="btn btn-outline">My orders</Link>
        <Link to="/products" className="link">Continue shopping</Link>
      </div>
    </div>
  )
}
