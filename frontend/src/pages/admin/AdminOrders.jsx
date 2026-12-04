import { useCallback, useEffect, useRef, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import Button from '../../components/Button.jsx'
import { StatusBadge } from '../../components/OrderStatus.jsx'
import { fetchDeliveries } from '../../api/deliveries.js'
import { statusInfo, formatOrderDate } from '../../lib/orders.js'
import { formatPrice } from '../../data/products.js'
import './AdminOrders.css'

const FILTERS = [null, 'processing', 'in_transit', 'delivered'] // null = all three
const MAX_ROWS = 200 // same cap as the backend

// Product manager screen (Jira DP-62): what needs to be shipped.
// DP-63 (changing the status) will be added to this page.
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
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {/* Customer and address are plain text: React escapes them. */}
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td className="adl-nowrap">#{d.id}</td>
                    <td className="adl-nowrap">#{d.orderId}</td>
                    <td className="adl-nowrap">{formatOrderDate(d.createdAt)}</td>
                    <td>{d.customer}</td>
                    <td>{d.product ? d.product.name : 'Product no longer available'}</td>
                    <td className="adl-num">{d.quantity}</td>
                    <td className="adl-num">{formatPrice(d.total)}</td>
                    <td className="adl-address">{d.address}</td>
                    <td><StatusBadge status={d.status} /></td>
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
