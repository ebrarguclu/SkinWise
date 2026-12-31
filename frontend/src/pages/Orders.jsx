import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../components/Button.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { cancelOrder, requestRefund } from '../api/orders.js'
import PageHeader from '../components/PageHeader.jsx'
import EmptyState from '../components/EmptyState.jsx'
import Loader from '../components/Loader.jsx'
import ErrorMessage from '../components/ErrorMessage.jsx'
import { StatusBadge, StatusSteps } from '../components/OrderStatus.jsx'
import { fetchMyOrders } from '../api/orders.js'
import { formatPrice } from '../data/products.js'
import { canCancelOrder, formatOrderDate, itemCountLabel, lineTotal, ordersErrorMessage, refundLabel, returnInfo, sortNewestFirst } from '../lib/orders.js'

// Return form for one delivered product (Madde 16): how many, and why
function ReturnForm({ order, item, left, onDone, onClose }) {
  const toast = useToast()
  const [quantity, setQuantity] = useState(left)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const refund = await requestRefund(order.id, item.orderItemId, { quantity: Number(quantity), reason: reason.trim() || undefined })
      toast.success(`Return requested. ${formatPrice(refund.refundAmount)} will be refunded once we receive the product.`)
      onDone(refund)
    } catch (err) {
      toast.error(err.status ? err.message : 'Could not reach the server. Please try again.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="card pad stack-s" style={{ marginTop: '.5rem', background: 'var(--bg)' }}>
      <div className="row gap wrap">
        <label style={{ width: 110 }}>Quantity
          <select value={quantity} onChange={(e) => setQuantity(e.target.value)}>
            {Array.from({ length: left }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="grow">Reason (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. It irritated my skin" /></label>
      </div>
      <small className="muted">You will get back {formatPrice(Number(item.unitPrice) * Number(quantity))}, the price you paid. Send the product back to us; the sales team approves the refund when it arrives.</small>
      <div className="row gap-s">
        <Button type="submit" size="sm" loading={busy}>Request return</Button>
        <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
      </div>
    </form>
  )
}

// Order history (Jira DP-53): the user's orders, newest first,
// each with its date, products and total, and its status (Jira DP-54).
export default function Orders() {
  const [{ orders, loading, error }, setState] = useState({ orders: [], loading: true, error: null })
  const [attempt, setAttempt] = useState(0) // "Try again" loads the orders once more
  const [returning, setReturning] = useState(null) // orderItemId with the open return form
  const [cancelling, setCancelling] = useState(null)
  const toast = useToast()

  const cancel = async (order) => {
    if (!window.confirm(`Cancel order #${order.id}? ${formatPrice(order.totalAmount)} will be refunded to your card.`)) return
    setCancelling(order.id)
    try {
      await cancelOrder(order.id)
      setState((s) => ({ ...s, orders: s.orders.map((o) => (o.id === order.id ? { ...o, status: 'cancelled' } : o)) }))
      toast.success(`Order #${order.id} cancelled. ${formatPrice(order.totalAmount)} will be refunded to your card.`)
    } catch (err) {
      toast.error(err.status === 409 ? 'This order is already on its way and can no longer be cancelled.' : 'The order could not be cancelled. Please try again.')
    } finally {
      setCancelling(null)
    }
  }

  const addRefund = (orderId, orderItemId, refund) => {
    setReturning(null)
    setState((s) => ({
      ...s,
      orders: s.orders.map((o) => (o.id !== orderId ? o : {
        ...o,
        items: o.items.map((i) => (i.orderItemId !== orderItemId ? i : { ...i, refunds: [...(i.refunds ?? []), refund] })),
      })),
    }))
  }

  useEffect(() => {
    let ignore = false
    setState((st) => ({ ...st, loading: true, error: null }))
    fetchMyOrders()
      .then((data) => { if (!ignore) setState({ orders: sortNewestFirst(data), loading: false, error: null }) })
      .catch((err) => { if (!ignore) setState({ orders: [], loading: false, error: err }) })
    return () => { ignore = true }
  }, [attempt])

  if (loading) {
    return (
      <>
        <PageHeader title="My Orders" />
        <Loader label="Loading your orders…" />
      </>
    )
  }

  if (error) {
    return (
      <>
        <PageHeader title="My Orders" />
        <ErrorMessage title="Orders could not be loaded" message={ordersErrorMessage(error)} onRetry={() => setAttempt((n) => n + 1)} />
      </>
    )
  }

  if (orders.length === 0) {
    return (
      <>
        <PageHeader title="My Orders" />
        <EmptyState icon="📦" title="You have no orders yet" text="When you place an order, it will appear here." actionLabel="Start shopping" actionTo="/products" />
      </>
    )
  }

  return (
    <>
      <PageHeader title="My Orders" subtitle={`${orders.length} ${orders.length === 1 ? 'order' : 'orders'}`} />
      <div className="stack">
        {orders.map((order) => (
          <article key={order.id} className="card pad">
            <div className="row between center wrap gap-s">
              <div>
                <div className="row center gap-s wrap">
                  <h3 style={{ margin: 0 }}>Order #{order.id}</h3>
                  <StatusBadge status={order.status} />
                </div>
                <small className="muted">{formatOrderDate(order.createdAt)} · {itemCountLabel(order)}</small>
              </div>
              <div style={{ textAlign: 'right' }}>
                <strong style={{ fontSize: '1.15rem' }}>{formatPrice(order.totalAmount)}</strong>
                <Link to={`/orders/${order.id}/invoice`} className="link block" style={{ fontSize: '.9rem' }}>View invoice</Link>
                {canCancelOrder(order) && (
                  <Button variant="outline" size="sm" style={{ marginTop: ".4rem" }} loading={cancelling === order.id} onClick={() => cancel(order)}>Cancel order</Button>
                )}
              </div>
            </div>
            <StatusSteps status={order.status} />
            <hr />
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '.6rem' }}>
              {order.items.map((item) => {
                const info = returnInfo(order, item)
                return (
                <li key={item.productId}>
                <div className="row between center gap">
                  <div className="row center gap" style={{ minWidth: 0 }}>
                    <div style={{ width: 48, height: 48, flex: 'none', borderRadius: 10, overflow: 'hidden', background: 'var(--soft)', display: 'grid', placeItems: 'center', fontSize: '1.4rem' }}>
                      {item.imageUrl
                        ? <img src={item.imageUrl} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        : <span>{item.emoji ?? '🧴'}</span>}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <Link to={`/products/${item.productId}`} className="link">{item.name}</Link>
                      <small className="muted block">{item.quantity} × {formatPrice(item.unitPrice)}</small>
                    </div>
                  </div>
                  <span>{formatPrice(lineTotal(item))}</span>
                </div>
                {((item.refunds ?? []).length > 0 || info.canReturn || info.reason) && (
                  <div className="row center gap-s wrap" style={{ marginTop: '.35rem', paddingLeft: 60 }}>
                    {(item.refunds ?? []).map((r) => {
                      const l = refundLabel(r.status)
                      return <span key={r.id} className="tag" style={{ color: l.color, background: l.background }}>{l.label}: {r.quantity} × · {formatPrice(r.refundAmount)}</span>
                    })}
                    {info.canReturn && returning !== item.orderItemId && (
                      <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontSize: '.9rem' }}
                        onClick={() => setReturning(item.orderItemId)}>
                        Return this product <small className="muted">({info.daysLeft} {info.daysLeft === 1 ? 'day' : 'days'} left)</small>
                      </button>
                    )}
                    {info.reason && <small className="muted">{info.reason}</small>}
                  </div>
                )}
                {returning === item.orderItemId && (
                  <ReturnForm order={order} item={item} left={info.left}
                    onDone={(refund) => addRefund(order.id, item.orderItemId, refund)} onClose={() => setReturning(null)} />
                )}
                </li>
                )
              })}
            </ul>
          </article>
        ))}
      </div>
    </>
  )
}
