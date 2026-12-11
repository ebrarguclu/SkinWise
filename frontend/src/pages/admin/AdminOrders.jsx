import { useCallback, useEffect, useRef, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import Button from '../../components/Button.jsx'
import { StatusBadge } from '../../components/OrderStatus.jsx'
import { fetchDeliveries, updateOrderStatus } from '../../api/deliveries.js'
import { useToast } from '../../context/ToastContext.jsx'
import { statusInfo, formatOrderDate } from '../../lib/orders.js'
import { formatPrice } from '../../data/products.js'
import './AdminOrders.css'

const FILTERS = [null, 'processing', 'in_transit', 'delivered'] // null = all three
const MAX_ROWS = 200 // same cap as the backend

// Product manager screen (Jira DP-62): what needs to be shipped.
// DP-63: the manager moves an order forward (processing -> in transit -> delivered).
// The status belongs to the whole order, so every line of that order changes together.
const NEXT = { processing: { status: 'in_transit', label: 'Mark in transit' }, in_transit: { status: 'delivered', label: 'Mark delivered' } }
export default function AdminOrders() {
  const [filter, setFilter] = useState(null)
  const [rows, setRows] = useState([])
  const [state, setState] = useState('loading') // 'loading' | 'error' | 'ready'
  const latest = useRef(0) // a late answer for an old filter is ignored

  const load = useCallback(async (status) => {
    const id = ++latest.current
    setState('loading')
    try {
      const data = await fetchDeliveries(status)
      if (id !== latest.current) return
      setRows(data)
      setState('ready')
    } catch {
      if (id === latest.current) setState('error')
    }
  }, [])

  useEffect(() => { load(filter) }, [filter, load])

  const toast = useToast()
  const [busyOrder, setBusyOrder] = useState(null)
  const advance = async (orderId, next) => {
    setBusyOrder(orderId)
    try {
      const { status } = await updateOrderStatus(orderId, next)
      setRows((list) => list
        .map((r) => (r.orderId === orderId ? { ...r, status } : r))
        .filter((r) => !filter || r.status === filter))
      toast.success(`Order #${orderId} is now ${statusInfo(status).label.toLowerCase()}`)
    } catch (e) {
      toast.error(e.status === 409 ? (e.message || 'The order was changed by someone else') : 'The status could not be changed')
      if (e.status === 409) load(filter)
    } finally {
      setBusyOrder(null)
    }
  }

  return (
    <>
      <PageHeader title="Deliveries" subtitle="Every ordered product that has to be shipped, newest orders first." />

      <div className="adl-filters" role="group" aria-label="Filter by status">
        {FILTERS.map((status) => (
          <Button
            key={status ?? 'all'}
            size="sm"
            variant={filter === status ? 'primary' : 'outline'}
            aria-pressed={filter === status}
            onClick={() => setFilter(status)}
          >
            {status ? statusInfo(status).label : 'All'}
          </Button>
        ))}
      </div>

      {state === 'loading' && <Loader label="Loading deliveries…" />}
      {state === 'error' && (
        <ErrorMessage title="Deliveries could not be loaded" message="Please check your connection and try again." onRetry={() => load(filter)} />
      )}
      {state === 'ready' && rows.length === 0 && (
        <EmptyState
          icon="🚚"
          title={filter ? 'No deliveries with this status' : 'No deliveries yet'}
          text={filter ? 'Try another filter.' : 'Ordered products will appear here.'}
        />
      )}
      {state === 'ready' && rows.length > 0 && (
        <>
          {rows.length >= MAX_ROWS && <p className="muted adl-note">Showing the newest {MAX_ROWS} deliveries</p>}
          <div className="adl-wrap">
            <table className="adl-table">
              <thead>
                <tr>
                  <th>Delivery</th>
                  <th>Order</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Product</th>
                  <th className="adl-num">Qty</th>
                  <th className="adl-num">Total</th>
                  <th>Address</th>
                  <th>Delivered?</th>
                </tr>
              </thead>
              <tbody>
                {/* Customer and address are plain text: React escapes them. */}
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td className="adl-nowrap">#{d.id}</td>
                    <td className="adl-nowrap">#{d.orderId}</td>
                    <td className="adl-nowrap">{formatOrderDate(d.createdAt)}</td>
                    <td>{d.customer}{d.customerId && <small className="muted block">ID {d.customerId}</small>}</td>
                    <td>{d.product ? d.product.name : 'Product no longer available'}{d.product && <small className="muted block">ID {d.product.id}</small>}</td>
                    <td className="adl-num">{d.quantity}</td>
                    <td className="adl-num">{formatPrice(d.total)}</td>
                    <td className="adl-address">{d.address}</td>
                    <td>
                      <div className="stack-s" style={{ gap: '.35rem', alignItems: 'flex-start' }}>
                        <StatusBadge status={d.status} />
                        {NEXT[d.status] && (
                          <Button size="sm" variant="outline" loading={busyOrder === d.orderId}
                            disabled={busyOrder !== null && busyOrder !== d.orderId}
                            onClick={() => advance(d.orderId, NEXT[d.status].status)}>
                            {NEXT[d.status].label}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}
