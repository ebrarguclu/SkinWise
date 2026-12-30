import { useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Button from '../../components/Button.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { fetchPrices, setDiscount, setPrice } from '../../api/sales.js'
import { formatPrice } from '../../data/products.js'
import './AdminOrders.css'
import './Admin.css'

function PriceCell({ product, onSaved }) {
  const toast = useToast()
  const [value, setValue] = useState(String(product.price))
  const [busy, setBusy] = useState(false)
  const changed = Number(value) !== product.price

  const save = async (e) => {
    e.preventDefault()
    const price = Number(value)
    if (!(price > 0) || Math.round(price * 100) !== Number((price * 100).toFixed(4))) return toast.error('Enter a price like 19.99')
    setBusy(true)
    try {
      onSaved(await setPrice(product.id, price))
      toast.success(`${product.name}: price set to ${formatPrice(price)}`)
    } catch (err) {
      toast.error(err.status ? err.message : 'The price could not be saved')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="row center gap-s" onSubmit={save}>
      <input className="adm-price-input" type="number" min="0.01" step="0.01" value={value}
        onChange={(e) => setValue(e.target.value)} aria-label={`Price of ${product.name}`} />
      {changed && <Button type="submit" size="sm" loading={busy}>Save</Button>}
    </form>
  )
}

// Sales manager (Madde 11): sets prices, and a discount on the chosen products.
// The new price is worked out by the system, and everyone with the product in the
// wishlist is emailed about the discount.
export default function AdminPricing() {
  const toast = useToast()
  const [products, setProducts] = useState([])
  const [state, setState] = useState('loading')
  const [selected, setSelected] = useState(new Set())
  const [rate, setRate] = useState('10')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setState('loading')
    try {
      setProducts(await fetchPrices())
      setState('ready')
    } catch {
      setState('error')
    }
  }
  useEffect(() => { load() }, [])

  const toggle = (id) => setSelected((s) => {
    const next = new Set(s)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const allSelected = products.length > 0 && selected.size === products.length

  const apply = async (value) => {
    const n = Number(value)
    if (!(n >= 0 && n < 100)) return toast.error('The discount must be from 0 to 99.99 percent')
    setBusy(true)
    try {
      const { products: changed, notified } = await setDiscount([...selected], n)
      const byId = new Map(changed.map((p) => [p.id, p]))
      setProducts((list) => list.map((p) => (byId.has(p.id) ? { ...p, ...byId.get(p.id) } : p)))
      toast.success(n === 0
        ? `Discount ended for ${changed.length} ${changed.length === 1 ? 'product' : 'products'}`
        : `${n}% discount set on ${changed.length} ${changed.length === 1 ? 'product' : 'products'}. ${notified} wishlist ${notified === 1 ? 'customer is' : 'customers are'} being emailed.`)
      setSelected(new Set())
    } catch (err) {
      toast.error(err.status ? err.message : 'The discount could not be saved')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Prices & Discounts" subtitle="Change a price, or choose products and give them a discount. Customers with them in their wishlist get an email." />

      {state === 'loading' && <Loader label="Loading prices…" />}
      {state === 'error' && <ErrorMessage title="Prices could not be loaded" onRetry={load} />}
      {state === 'ready' && products.length === 0 && (
        <EmptyState icon="🏷️" title="No products to price yet" text="Products added by the product manager appear here." />
      )}
      {state === 'ready' && products.length > 0 && (
        <>
          <div className="card pad row center gap-s wrap" style={{ marginBottom: '1rem' }}>
            <strong>{selected.size} selected</strong>
            <label className="row center gap-s" style={{ flexDirection: 'row' }}>Discount
              <input type="number" min="0" max="99.99" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} style={{ width: 90 }} aria-label="Discount rate in percent" /> %
            </label>
            <Button disabled={selected.size === 0} loading={busy} onClick={() => apply(rate)}>Apply discount</Button>
            <Button variant="outline" disabled={selected.size === 0 || busy} onClick={() => apply(0)}>End discount</Button>
          </div>

          <div className="adl-wrap">
            <table className="adl-table">
              <thead>
                <tr>
                  <th><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(products.map((p) => p.id)))} aria-label="Select all products" /></th>
                  <th>Product</th><th>Category</th><th>Price</th><th className="adl-num">Discount</th><th className="adl-num">Customers pay</th><th className="adl-num">Stock</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td><input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.name}`} /></td>
                    <td><strong>{p.name}</strong><small className="muted block">{p.brand}</small></td>
                    <td>{p.category}</td>
                    <td><PriceCell key={p.price} product={p} onSaved={(saved) => setProducts((list) => list.map((x) => (x.id === saved.id ? { ...x, ...saved } : x)))} /></td>
                    <td className="adl-num">{p.discountRate > 0 ? <span className="tag">−{p.discountRate}%</span> : '—'}</td>
                    <td className="adl-num"><strong>{formatPrice(p.finalPrice)}</strong></td>
                    <td className="adl-num">{p.stock}</td>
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
