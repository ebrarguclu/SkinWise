import { useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Button from '../../components/Button.jsx'
import { StatusBadge } from '../../components/OrderStatus.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { fetchInvoicePdfAsManager, fetchInvoices } from '../../api/sales.js'
import { formatPrice } from '../../data/products.js'
import { formatOrderDate } from '../../lib/orders.js'
import { lastDays, openBlob, rangeProblem, saveBlob } from '../../lib/reports.js'
import './AdminOrders.css'
import './Admin.css'

// Invoices in a date range (Madde 11 sales manager, Madde 12 product manager):
// open one to print it, or save it as a PDF file.
export default function AdminInvoices() {
  const toast = useToast()
  const [range, setRange] = useState(lastDays(30))
  const [rows, setRows] = useState([])
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  const load = async (r = range) => {
    const problem = rangeProblem(r.from, r.to)
    if (problem) { setError(problem); return }
    setError('')
    setState('loading')
    try {
      setRows(await fetchInvoices(r.from, r.to))
      setState('ready')
    } catch (e) {
      setError(e.status === 400 ? e.message : '')
      setState('error')
    }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const pdf = async (row, how) => {
    setBusy(`${row.orderId}-${how}`)
    try {
      const blob = await fetchInvoicePdfAsManager(row.orderId)
      if (how === 'print') openBlob(blob)
      else saveBlob(blob, `${row.invoiceNumber}.pdf`)
    } catch {
      toast.error('The PDF could not be made. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const total = rows.filter((r) => r.status !== 'cancelled').reduce((s, r) => s + Math.round(r.total * 100), 0) / 100

  return (
    <>
      <PageHeader title="Invoices" subtitle="Every invoice between two dates. Open one to print it, or save it as a PDF." />
      <form className="adm-range" onSubmit={(e) => { e.preventDefault(); load() }}>
        <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To<input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <Button type="submit">Show invoices</Button>
      </form>
      {error && <p className="stock out" role="alert">{error}</p>}

      {state === 'loading' && <Loader label="Loading invoices…" />}
      {state === 'error' && !error && <ErrorMessage title="Invoices could not be loaded" onRetry={() => load()} />}
      {state === 'ready' && rows.length === 0 && <EmptyState icon="🧾" title="No invoices in these dates" text="Try a wider date range." />}
      {state === 'ready' && rows.length > 0 && (
        <>
          <p className="muted">{rows.length} {rows.length === 1 ? 'invoice' : 'invoices'} · {formatPrice(total)} without cancelled orders</p>
          <div className="adl-wrap">
            <table className="adl-table">
              <thead>
                <tr><th>Invoice</th><th>Order date</th><th>Customer</th><th>Order</th><th className="adl-num">Total</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.orderId}>
                    <td className="adl-nowrap"><strong>{r.invoiceNumber}</strong></td>
                    <td className="adl-nowrap">{formatOrderDate(r.orderDate)}</td>
                    <td>{r.customer}</td>
                    <td>#{r.orderId}</td>
                    <td className="adl-num">{formatPrice(r.total)}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="adl-nowrap">
                      <Button size="sm" variant="ghost" loading={busy === `${r.orderId}-print`} disabled={busy !== null} onClick={() => pdf(r, 'print')}>🖨️ Print</Button>
                      <Button size="sm" variant="ghost" loading={busy === `${r.orderId}-save`} disabled={busy !== null} onClick={() => pdf(r, 'save')}>⬇️ PDF</Button>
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
