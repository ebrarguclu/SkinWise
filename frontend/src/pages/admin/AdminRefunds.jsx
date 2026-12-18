import { useCallback, useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Button from '../../components/Button.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { decideRefund, fetchRefunds } from '../../api/sales.js'
import { approveMessage } from '../../lib/cardRefund.js'
import { formatPrice } from '../../data/products.js'
import { formatOrderDate, refundLabel } from '../../lib/orders.js'
import './AdminOrders.css'
import './Admin.css'

const TABS = [['requested', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], [null, 'All']]

// Sales manager (Madde 16): return requests. When the product is back in the store the
// manager approves: it goes back to stock, the price paid (with any discount) is refunded
// to the card and the customer is emailed the amount.
export default function AdminRefunds() {
  const toast = useToast()
  const [tab, setTab] = useState('requested')
  const [rows, setRows] = useState([])
  const [state, setState] = useState('loading')
  const [busy, setBusy] = useState(null)

  const load = useCallback(async (status) => {
    setState('loading')
    try {
      setRows(await fetchRefunds(status))
      setState('ready')
    } catch {
      setState('error')
    }
  }, [])
  useEffect(() => { load(tab) }, [tab, load])

  const decide = async (r, action) => {
    const question = action === 'approve'
      ? `Approve the refund of ${formatPrice(r.refundAmount)} to ${r.customer}? Only do this when the product is back in the store. It goes back to stock.`
      : `Reject the return of ${r.product?.name || 'this product'}?`
    if (!window.confirm(question)) return
    setBusy(r.id)
    try {
      const updated = await decideRefund(r.id, action)
      setRows((list) => (tab ? list.filter((x) => x.id !== r.id) : list.map((x) => (x.id === r.id ? updated : x))))
      if (action === 'approve') {
        // The mock bank pays the price back to the card (DP-82)
        const { type, text } = approveMessage(updated)
        toast[type](text)
      } else {
        toast.success('Return rejected')
      }
    } catch (err) {
      toast.error(err.status === 409 ? err.message : 'The request could not be updated')
      if (err.status === 409) load(tab)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title="Returns & Refunds" subtitle="Customers can return delivered products within 30 days. Approve when the product arrives back." />
      <div className="adm-tabs" role="group" aria-label="Filter by status">
        {TABS.map(([value, label]) => (
          <Button key={label} size="sm" variant={tab === value ? 'primary' : 'outline'} aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</Button>
        ))}
      </div>

      {state === 'loading' && <Loader label="Loading return requests…" />}
      {state === 'error' && <ErrorMessage title="Return requests could not be loaded" onRetry={() => load(tab)} />}
      {state === 'ready' && rows.length === 0 && <EmptyState icon="↩️" title="No return requests here" text="New requests from customers appear under Waiting." />}
      {state === 'ready' && rows.length > 0 && (
        <div className="adl-wrap">
          <table className="adl-table">
            <thead>
              <tr><th>Request</th><th>Customer</th><th>Product</th><th>Order</th><th className="adl-num">Qty</th><th className="adl-num">Refund</th><th>Reason</th><th>Status</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const label = refundLabel(r.status)
                return (
                  <tr key={r.id}>
                    <td className="adl-nowrap">#{r.id}<small className="muted block">{formatOrderDate(r.createdAt)}</small></td>
                    <td>{r.customer}</td>
                    <td>{r.product ? r.product.name : 'Product no longer available'}{r.unitPrice !== null && <small className="muted block">paid {formatPrice(r.unitPrice)} each</small>}</td>
                    <td className="adl-nowrap">#{r.orderId}{r.orderDate && <small className="muted block">{formatOrderDate(r.orderDate)}</small>}</td>
                    <td className="adl-num">{r.quantity}</td>
                    <td className="adl-num"><strong>{formatPrice(r.refundAmount)}</strong></td>
                    <td>{r.reason || <span className="muted">—</span>}</td>
                    <td>
                      {r.status === 'requested' ? (
                        <div className="row gap-s">
                          <Button size="sm" loading={busy === r.id} disabled={busy !== null} onClick={() => decide(r, 'approve')}>Approve</Button>
                          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => decide(r, 'reject')}>Reject</Button>
                        </div>
                      ) : <span className="tag" style={{ color: label.color, background: label.background }}>{label.label}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
