import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageHeader from '../../components/PageHeader.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Button from '../../components/Button.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { formatPrice } from '../../data/products.js'
import { isLowStock, LOW_STOCK_LIMIT, lowStockProducts } from '../../lib/stock.js'
import {
  changeStock, createCategory, createProduct, fetchAdminCategories, fetchAdminProducts,
  removeCategory, removeProduct, updateProduct,
} from '../../api/adminCatalog.js'
import './AdminOrders.css'
import './Admin.css'

// Product manager (Madde 9, 12): add, edit and remove products and categories, and
// manage the stock. Prices are set here only when a product is added; after that the
// sales manager changes them (Revenue & Pricing).
const EMPTY = {
  name: '', brand: '', model: '', serialNumber: '', description: '', categoryId: '',
  price: '', cost: '', stock: '0', warrantyStatus: 'No warranty, 30-day satisfaction guarantee',
  distributor: '', skinType: '', badges: '', emoji: '🧴', imageUrl: '',
}

const fromProduct = (p) => ({
  ...EMPTY,
  name: p.name, brand: p.brand, model: p.model, serialNumber: p.serialNumber, description: p.description,
  categoryId: String(p.categoryId), cost: p.cost === null ? '' : String(p.cost), warrantyStatus: p.warrantyStatus,
  distributor: p.distributor, skinType: p.skinType || '', badges: (p.badges || []).join(', '), emoji: p.emoji || '🧴',
  imageUrl: p.imageUrl || '',
})

// Form -> API body. editing = true leaves out price and stock (they have their own tools).
function toBody(form, editing) {
  const body = {
    name: form.name, brand: form.brand, model: form.model, serialNumber: form.serialNumber,
    description: form.description, categoryId: Number(form.categoryId), warrantyStatus: form.warrantyStatus,
    distributor: form.distributor, skinType: form.skinType.trim() || null, emoji: form.emoji || '🧴',
    imageUrl: form.imageUrl.trim() || null,
    badges: form.badges.split(',').map((b) => b.trim()).filter(Boolean),
    cost: form.cost === '' ? null : Number(form.cost),
  }
  if (!editing) {
    body.price = Number(form.price)
    body.stock = Number(form.stock)
  }
  return body
}

function ProductForm({ categories, initial, editing, onSave, onCancel }) {
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const formRef = useRef(null)
  const on = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  // The form is above the list. When Edit is clicked far down the list, show the form:
  // before, it opened off the screen and it looked as if the button did nothing.
  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: 'start' })
    formRef.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSave(toBody(form, editing))
    } catch (err) {
      setError(err.status ? err.message : 'Could not reach the server. Please try again.')
      setBusy(false)
    }
  }

  const field = (key, label, props = {}) => (
    <label>{label}<input value={form[key]} onChange={on(key)} {...props} /></label>
  )

  return (
    <form ref={formRef} className="card pad adm-form" onSubmit={submit} aria-label={editing ? `Edit ${initial.name}` : 'Add a product'}>
      <h3 style={{ margin: 0 }}>{editing ? `Edit “${initial.name}”` : 'Add a product'}</h3>
      <div className="adm-grid">
        {field('name', 'Name', { required: true, maxLength: 200 })}
        {field('brand', 'Brand', { required: true, maxLength: 200 })}
        <label>Category
          <select value={form.categoryId} onChange={on('categoryId')} required>
            <option value="">Choose…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
        </label>
        {field('model', 'Model', { required: true, maxLength: 200 })}
        {field('serialNumber', 'Serial number', { required: true, maxLength: 200 })}
        {field('distributor', 'Distributor', { required: true, maxLength: 200 })}
        {!editing && field('price', 'Price ($)', { type: 'number', min: '0.01', step: '0.01', required: true })}
        {field('cost', 'Cost ($, empty = 50% of price)', { type: 'number', min: '0', step: '0.01' })}
        {!editing && field('stock', 'Stock', { type: 'number', min: '0', step: '1', required: true })}
        {field('warrantyStatus', 'Warranty status', { required: true, maxLength: 200 })}
        {field('skinType', 'Skin type (e.g. Dry)', { maxLength: 50 })}
        {field('badges', 'Labels, comma separated', { placeholder: 'Vegan, Fragrance-free' })}
        {field('emoji', 'Emoji', { maxLength: 8 })}
        {field('imageUrl', 'Image URL (https://…)', { type: 'url' })}
      </div>
      <label>Description<textarea rows={3} value={form.description} onChange={on('description')} required maxLength={2000} /></label>
      {error && <p className="stock out" role="alert" style={{ margin: 0 }}>{error}</p>}
      <div className="row gap-s">
        <Button type="submit" loading={busy}>{editing ? 'Save changes' : 'Add product'}</Button>
        <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  )
}

function StockCell({ product, onChanged }) {
  const toast = useToast()
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = async (sign) => {
    const n = Number(amount)
    if (!Number.isInteger(n) || n <= 0) return toast.error('Enter how many pieces, e.g. 10')
    setBusy(true)
    try {
      const { stock } = await changeStock(product.id, sign * n)
      onChanged(stock)
      setAmount('')
      toast.success(`${product.name}: stock is now ${stock}`)
    } catch (err) {
      toast.error(err.status ? err.message : 'The stock could not be changed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="adm-stock">
      <strong className={product.stock === 0 ? 'stock out' : isLowStock(product.stock) ? 'adm-low' : ''}>{product.stock}</strong>
      <input type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={`Stock change for ${product.name}`} placeholder="qty" />
      <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => apply(1)} aria-label={`Add stock to ${product.name}`}>+</button>
      <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => apply(-1)} aria-label={`Remove stock from ${product.name}`}>−</button>
    </div>
  )
}

function Categories({ categories, setCategories }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [icon, setIcon] = useState('🧴')
  const [busy, setBusy] = useState(false)

  const add = async (e) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      // An empty slug is made from the name by the backend: "Eye Care" -> eye-care
      const created = await createCategory({ name: name.trim(), slug: slug.trim() || undefined, icon })
      setCategories((list) => [...list, created])
      setName('')
      setSlug('')
      setIcon('🧴')
      toast.success(`Category “${created.name}” added`)
    } catch (err) {
      toast.error(err.status ? err.message : 'The category could not be added')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (c) => {
    if (!window.confirm(`Delete the category “${c.name}”?`)) return
    try {
      await removeCategory(c.id)
      setCategories((list) => list.filter((x) => x.id !== c.id))
      toast.info(`Category “${c.name}” deleted`)
    } catch (err) {
      toast.error(err.status ? err.message : 'The category could not be deleted')
    }
  }

  return (
    <section className="card pad mt">
      <h2 style={{ marginTop: 0 }}>Categories</h2>
      <div className="row gap-s wrap">
        {categories.map((c) => (
          <span key={c.id} className="adm-chip" title={`/products?category=${c.slug}`}>
            {c.icon} {c.name} <small className="muted">({c.productCount})</small>
            <button type="button" onClick={() => remove(c)} aria-label={`Delete category ${c.name}`} title={c.productCount > 0 ? 'Move or remove its products first' : 'Delete'}>✕</button>
          </span>
        ))}
      </div>
      <form className="row gap-s wrap mt" onSubmit={add}>
        <input value={icon} onChange={(e) => setIcon(e.target.value)} aria-label="Category emoji" style={{ width: 64 }} maxLength={8} />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category, e.g. Eye Care" aria-label="New category name" maxLength={50} />
        <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="Slug, e.g. eye-care" aria-label="Category slug, used in the page address" maxLength={50} pattern="[a-z0-9\-]+" title="Small letters, numbers and dashes" />
        <Button type="submit" size="sm" loading={busy} disabled={!name.trim()}>Add category</Button>
      </form>
    </section>
  )
}

// Changes the "(8)" next to a category when a product is added, moved or removed
const countProduct = (categoryId, by) => (list) =>
  list.map((c) => (c.id === categoryId ? { ...c, productCount: Math.max(c.productCount + by, 0) } : c))

export default function AdminProducts() {
  const toast = useToast()
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [state, setState] = useState('loading')
  const [mode, setMode] = useState(null) // null | 'new' | product being edited
  const [query, setQuery] = useState('')
  // The low-stock list has its own address, so the Overview page can open it
  const [params, setParams] = useSearchParams()
  const onlyLow = params.get('stock') === 'low'

  const load = async () => {
    setState('loading')
    try {
      const [p, c] = await Promise.all([fetchAdminProducts(), fetchAdminCategories()])
      setProducts(p)
      setCategories(c)
      setState('ready')
    } catch {
      setState('error')
    }
  }
  useEffect(() => { load() }, [])

  // Closes the form and goes back to the row that was being edited
  const closeForm = () => {
    const id = mode?.id
    setMode(null)
    if (id) setTimeout(() => document.getElementById(`product-row-${id}`)?.scrollIntoView?.({ block: 'center' }))
  }

  const save = async (body) => {
    if (mode === 'new') {
      const created = await createProduct(body)
      setProducts((list) => [...list, created])
      setCategories(countProduct(created.categoryId, 1))
      toast.success(`“${created.name}” added to the store`)
    } else {
      const updated = await updateProduct(mode.id, body)
      setProducts((list) => list.map((p) => (p.id === updated.id ? updated : p)))
      if (updated.categoryId !== mode.categoryId) { // moved to another category: both counts change
        setCategories(countProduct(mode.categoryId, -1))
        setCategories(countProduct(updated.categoryId, 1))
      }
      toast.success('Product saved')
    }
    closeForm()
  }

  const remove = async (p) => {
    if (!window.confirm(`Remove “${p.name}” from the store? Old orders and invoices keep it.`)) return
    try {
      await removeProduct(p.id)
      setProducts((list) => list.filter((x) => x.id !== p.id))
      setCategories(countProduct(p.categoryId, -1))
      setMode((m) => (m?.id === p.id ? null : m)) // its edit form cannot be saved any more
      toast.info(`“${p.name}” removed`)
    } catch (err) {
      toast.error(err.status ? err.message : 'The product could not be removed')
    }
  }

  const low = lowStockProducts(products)
  const shown = (onlyLow ? low : products).filter((p) => !query.trim() || `${p.name} ${p.brand} ${p.serialNumber}`.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <>
      <PageHeader title="Products & Stock" subtitle="Add and remove products and categories, and keep the stock up to date.">
        {state === 'ready' && !mode && <Button onClick={() => setMode('new')}>+ Add product</Button>}
      </PageHeader>

      {state === 'loading' && <Loader label="Loading products…" />}
      {state === 'error' && <ErrorMessage title="Products could not be loaded" message="Please try again." onRetry={load} />}

      {state === 'ready' && (
        <>
          {mode && (
            <ProductForm
              key={mode === 'new' ? 'new' : mode.id}
              categories={categories}
              initial={mode === 'new' ? EMPTY : fromProduct(mode)}
              editing={mode !== 'new'}
              onSave={save}
              onCancel={closeForm}
            />
          )}

          <div className="row between center wrap gap-s mt">
            <h2 style={{ margin: 0 }}>Products</h2>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, brand or serial…" aria-label="Search products" style={{ minWidth: 240 }} />
          </div>

          <div className="adm-tabs mt" role="group" aria-label="Filter by stock" style={{ marginBottom: 0 }}>
            <Button size="sm" variant={onlyLow ? 'outline' : 'primary'} aria-pressed={!onlyLow} onClick={() => setParams({})}>All products ({products.length})</Button>
            <Button size="sm" variant={onlyLow ? 'primary' : 'outline'} aria-pressed={onlyLow} onClick={() => setParams({ stock: 'low' })}>Low stock, {LOW_STOCK_LIMIT} or fewer ({low.length})</Button>
          </div>

          {shown.length === 0 ? (
            <EmptyState
              icon={onlyLow && !query ? '✅' : '📦'}
              title={onlyLow && !query ? 'Nothing is running out' : 'No products'}
              text={query ? 'Try another search.' : onlyLow ? `Every product has more than ${LOW_STOCK_LIMIT} left.` : 'Add the first product.'}
            />
          ) : (
            <div className="adl-wrap mt">
              <table className="adl-table">
                <thead>
                  <tr>
                    <th>ID</th><th>Product</th><th>Category</th><th>Model / Serial</th>
                    <th className="adl-num">Price</th><th className="adl-num">Cost</th><th>Stock</th><th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.id} id={`product-row-${p.id}`}>
                      <td>#{p.id}</td>
                      <td><span aria-hidden="true">{p.emoji}</span> <strong>{p.name}</strong><small className="muted block">{p.brand} · {p.distributor}</small></td>
                      <td>{p.category}</td>
                      <td><small>{p.model}<br />{p.serialNumber}</small></td>
                      <td className="adl-num">{formatPrice(p.price)}{p.discountRate > 0 && <small className="muted block">−{p.discountRate}%</small>}</td>
                      <td className="adl-num">{p.cost === null ? <small className="muted">50%</small> : formatPrice(p.cost)}</td>
                      <td><StockCell product={p} onChanged={(stock) => setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, stock } : x)))} /></td>
                      <td className="adl-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => setMode(p)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => remove(p)}>Remove</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Categories categories={categories} setCategories={setCategories} />
        </>
      )}
    </>
  )
}
