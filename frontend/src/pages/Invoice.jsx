import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import EmptyState from '../components/EmptyState.jsx'
import Loader from '../components/Loader.jsx'
import { emailInvoice, fetchInvoice, fetchInvoicePdf } from '../api/orders.js'
import { formatPrice } from '../data/products.js'
import { formatOrderDate } from '../lib/orders.js'
import { emailErrorMessage, invoiceErrorMessage, orDash, pdfFileName, saveFile } from '../lib/invoice.js'

const cell = { padding: '.6rem .5rem', borderBottom: '1px solid var(--line)', textAlign: 'left' }
const num = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' }

// When printing, only the invoice itself goes on paper (no menu, footer or buttons)
const printCss = '@media print { header, footer, nav, .no-print { display: none !important; } .invoice-card { box-shadow: none !important; border: 0 !important; } }'

// Invoice of one order (Jira DP-55): shown right after payment and from My Orders.
export default function Invoice() {
  const { id } = useParams()
  const [{ invoice, loading, error }, setState] = useState({ invoice: null, loading: true, error: null })
  const [download, setDownload] = useState({ busy: false, error: null })
  const [mail, setMail] = useState({ busy: false, sentTo: null, error: null })

  // Jira DP-57: email the PDF invoice to the customer (again)
  async function sendByEmail() {
    setMail({ busy: true, sentTo: null, error: null })
    try {
      const { to } = await emailInvoice(id)
      setMail({ busy: false, sentTo: to, error: null })
    } catch (err) {
      setMail({ busy: false, sentTo: null, error: emailErrorMessage(err) })
    }
  }

  // Jira DP-56: download the same invoice as a PDF
  async function downloadPdf() {
    setDownload({ busy: true, error: null })
    try {
      saveFile(await fetchInvoicePdf(id), pdfFileName(invoice.invoiceNumber))
      setDownload({ busy: false, error: null })
    } catch (err) {
      setDownload({ busy: false, error: invoiceErrorMessage(err) })
    }
  }

  useEffect(() => {
    let ignore = false
    fetchInvoice(id)
      .then((data) => { if (!ignore) setState({ invoice: data, loading: false, error: null }) })
      .catch((err) => { if (!ignore) setState({ invoice: null, loading: false, error: err }) })
    return () => { ignore = true }
  }, [id])

  if (loading) return <Loader label="Loading your invoice…" />

  if (error) {
    return <EmptyState icon="🧾" title="Invoice could not be loaded" text={invoiceErrorMessage(error)} actionLabel="Back to my orders" actionTo="/orders" />
  }

  const { invoiceNumber, issuedAt, seller, customer, order, items, total } = invoice
  // A cancelled order keeps its invoice, marked so it is not used as a valid one (bug fix)
  const cancelled = order.status === 'cancelled'

  return (
    <>
      <style>{printCss}</style>
      <div className="row between center wrap gap-s no-print" style={{ marginBottom: '1rem' }}>
        <Link to="/orders" className="link">← My orders</Link>
        <div className="row center gap-s">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>Print</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={sendByEmail} disabled={mail.busy}>
            {mail.busy ? 'Sending…' : 'Email me the invoice'}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={downloadPdf} disabled={download.busy}>
            {download.busy ? 'Preparing PDF…' : 'Download PDF'}
          </button>
        </div>
      </div>
      {download.error && <p className="no-print" role="alert" style={{ color: 'var(--danger)', textAlign: 'right' }}>{download.error}</p>}
      {mail.error && <p className="no-print" role="alert" style={{ color: 'var(--danger)', textAlign: 'right' }}>{mail.error}</p>}
      {mail.sentTo && <p className="no-print" role="status" style={{ color: 'var(--primary-dark)', textAlign: 'right' }}>The invoice was sent to {mail.sentTo}.</p>}

      <article className="card pad invoice-card" style={{ maxWidth: 820, margin: '0 auto' }}>
        <div className="row between wrap gap">
          <div>
            <h1 style={{ margin: 0 }}>
              Invoice
              {cancelled && <span style={{ color: 'var(--danger)', fontSize: '1rem', marginLeft: '.8rem', verticalAlign: 'middle' }}>CANCELLED</span>}
            </h1>
            <p className="muted" style={{ margin: '.3rem 0 0' }}>{invoiceNumber}</p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <strong>{seller.name}</strong>
            <small className="muted block">{seller.address}</small>
            <small className="muted block">{seller.email}</small>
          </div>
        </div>

        <hr />

        <div className="row between wrap gap">
          <div>
            <small className="muted block">Billed to</small>
            <strong>{orDash(customer.name)}</strong>
            <small className="block">Tax ID: {orDash(customer.taxId)}</small>
            <small className="block">{orDash(customer.email)}</small>
            <small className="block">{orDash(customer.address)}</small>
          </div>
          <div style={{ textAlign: 'right' }}>
            <small className="muted block">Invoice date</small>
            <span className="block">{formatOrderDate(issuedAt)}</span>
            <small className="muted block" style={{ marginTop: '.5rem' }}>Order</small>
            <span className="block">#{order.id} · {formatOrderDate(order.createdAt)}</span>
          </div>
        </div>

        <div style={{ overflowX: 'auto', marginTop: '1.2rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={cell}>Product</th>
                <th style={num}>Qty</th>
                <th style={num}>Unit price</th>
                <th style={num}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.productId}>
                  <td style={cell}>
                    {item.name}
                    {item.model && <small className="muted block">{item.model}</small>}
                  </td>
                  <td style={num}>{item.quantity}</td>
                  <td style={num}>{formatPrice(item.unitPrice)}</td>
                  <td style={num}>{formatPrice(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td style={{ ...num, borderBottom: 0, fontWeight: 700 }} colSpan={3}>Total</td>
                <td style={{ ...num, borderBottom: 0, fontWeight: 700, fontSize: '1.15rem' }}>{formatPrice(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {cancelled && (
          <p role="note" style={{ marginTop: '1.2rem', color: 'var(--danger)', fontWeight: 600 }}>
            This order was cancelled. The amount paid was refunded to the payment card.
          </p>
        )}
        <p className="muted" style={{ marginTop: '1.2rem', fontSize: '.9rem' }}>Thank you for shopping with SkinWise.</p>
      </article>
    </>
  )
}
