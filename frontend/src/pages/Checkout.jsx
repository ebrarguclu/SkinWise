import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { useCart } from '../context/CartContext.jsx'
import { payOrder } from '../api/payments.js'
import { formatPrice } from '../data/products.js'
import {
  BRAND_NAMES, cardBrand, formatCardNumber, formatCvc, formatExpiry, paymentErrorMessage, previewNumber, validateCard,
} from '../lib/card.js'
import { formatTaxId, validateTaxId } from '../lib/taxId.js'
import PageHeader from '../components/PageHeader.jsx'
import EmptyState from '../components/EmptyState.jsx'
import Loader from '../components/Loader.jsx'

// Checkout (epic DP-14): order summary, delivery address and card form.
// 1. The form is checked in the browser first (fast feedback).
// 2. The card goes only to our backend (POST /payments), which checks it again,
//    asks the mock bank and saves the order when the payment is approved.
// 3. Approved: the cart is emptied and the confirmation page opens.
export default function Checkout() {
  const { user } = useAuth()
  const { items, total, ready, refresh } = useCart()
  const navigate = useNavigate()

  const [address, setAddress] = useState(user?.address || '')
  const [taxId, setTaxId] = useState(user?.taxId || '') // filled from the profile, shown on the invoice
  const [card, setCard] = useState({ name: user?.fullName || '', number: '', expiry: '', cvc: '' })
  const [errors, setErrors] = useState({})
  const [declined, setDeclined] = useState('') // message from the bank or backend
  const [paying, setPaying] = useState(false)
  const [showBack, setShowBack] = useState(false) // the preview turns over while the CVV is typed

  const brand = cardBrand(card.number)

  if (!ready) return <Loader label="Loading your cart…" />
  if (items.length === 0) {
    return <EmptyState icon="🛒" title="Your cart is empty" text="Add products to your cart before checking out." actionLabel="Start shopping" actionTo="/products" />
  }

  // Each field is formatted while typing, and its error disappears when it changes
  const change = (field, format) => (e) => {
    setCard((c) => ({ ...c, [field]: format ? format(e.target.value) : e.target.value }))
    setErrors((er) => ({ ...er, [field]: undefined }))
  }

  const submit = async (e) => {
    e.preventDefault()
    setDeclined('')
    const found = validateCard(card)
    if (!address.trim()) found.address = 'Enter a delivery address'
    const taxIdError = validateTaxId(taxId)
    if (taxIdError) found.taxId = taxIdError
    setErrors(found)
    if (Object.keys(found).length) return

    setPaying(true)
    try {
      const { order, payment } = await payOrder({ card, taxId, deliveryAddress: address.trim() })
      await refresh() // the backend emptied the cart; show it empty here too
      navigate(`/orders/${order.id}/confirmation`, { replace: true, state: { order, payment } })
    } catch (err) {
      if (err.status === 400 && err.data?.fields) setErrors(err.data.fields)
      setDeclined(paymentErrorMessage(err))
      setPaying(false)
    }
  }

  const field = (name) => ({ 'aria-invalid': Boolean(errors[name]), 'aria-describedby': errors[name] ? `${name}-error` : undefined })
  const fieldError = (name) => errors[name] && <span id={`${name}-error`} className="field-error">{errors[name]}</span>

  return (
    <>
      <PageHeader title="Checkout" subtitle="Check your order and pay securely" />
      <form className="cart-layout" onSubmit={submit} noValidate>
        <div className="stack">
          <section className="card pad stack-s">
            <h3>Delivery and billing</h3>
            <label>
              Address
              <textarea rows={3} value={address} {...field('address')}
                onChange={(e) => { setAddress(e.target.value); setErrors((er) => ({ ...er, address: undefined })) }} />
              {fieldError('address')}
            </label>
            <label>
              Tax ID
              <input inputMode="numeric" aria-label="Tax ID" placeholder="10-digit tax number or 11-digit T.C. ID" value={taxId} {...field('taxId')}
                onChange={(e) => { setTaxId(formatTaxId(e.target.value)); setErrors((er) => ({ ...er, taxId: undefined })) }} />
              {fieldError('taxId') || <span className="field-hint">Shown on your invoice</span>}
            </label>
          </section>

          <section className="card pad stack-s">
            <div className="pay-head">
              <h3>Payment details</h3>
              <span className="secure-badge">🔒 Secure payment</span>
            </div>

            {/* Live preview of the card while typing (display only) */}
            <div className={`card-preview${showBack ? ' is-back' : ''}`} aria-hidden="true">
              <div className="card-face card-front">
                <div className="row between">
                  <span className="card-chip" />
                  <span className="card-brand">{BRAND_NAMES[brand] || ''}</span>
                </div>
                <div className="card-number">{previewNumber(card.number)}</div>
                <div className="row between card-meta">
                  <div><small>Card holder</small><span>{card.name.trim() || 'YOUR NAME'}</span></div>
                  <div><small>Expires</small><span>{card.expiry || 'MM/YY'}</span></div>
                </div>
              </div>
              <div className="card-face card-back">
                <div className="card-stripe" />
                <div className="card-cvv"><small>CVV</small><span>{card.cvc ? '•'.repeat(card.cvc.length) : '•••'}</span></div>
              </div>
            </div>

            <label>
              Card number
              <div className="input-with-badge">
                <input inputMode="numeric" autoComplete="cc-number" placeholder="1234 5678 9012 3456"
                  value={card.number} onChange={change('number', formatCardNumber)} {...field('number')} />
                {brand && <span className="input-badge">{BRAND_NAMES[brand]}</span>}
              </div>
              {fieldError('number')}
            </label>
            <label>
              Name on card
              <input autoComplete="cc-name" placeholder="As written on the card" value={card.name} onChange={change('name')} {...field('name')} />
              {fieldError('name')}
            </label>
            <div className="card-row-2">
              <label>
                Expiry date
                <input inputMode="numeric" autoComplete="cc-exp" placeholder="MM/YY"
                  value={card.expiry} onChange={change('expiry', formatExpiry)} {...field('expiry')} />
                {fieldError('expiry')}
              </label>
              <label>
                CVV
                <input inputMode="numeric" autoComplete="cc-csc" placeholder="•••" type="password" aria-label="CVV"
                  value={card.cvc} onChange={change('cvc', formatCvc)} {...field('cvc')}
                  onFocus={() => setShowBack(true)} onBlur={() => setShowBack(false)} />
                {fieldError('cvc') || <span className="field-hint">3 digits on the back of your card</span>}
              </label>
            </div>
            <p className="accepted-cards">
              We accept <span>Visa</span><span>Mastercard</span><span>Troy</span>
            </p>
          </section>
        </div>

        <aside className="card pad summary">
          <h3>Order summary</h3>
          <ul className="checkout-lines">
            {items.map((i) => (
              <li key={i.id} className="row between">
                <span>{i.name} <span className="muted">× {i.qty}</span></span>
                <span>{formatPrice(i.price * i.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="row between"><span>Shipping</span><span>Free</span></div>
          <hr />
          <div className="row between"><strong>Total</strong><strong>{formatPrice(total)}</strong></div>
          {declined && <p className="stock-note stock-note-over" role="alert">{declined}</p>}
          <button className="btn btn-primary btn-block" type="submit" disabled={paying}>
            {paying ? 'Processing payment…' : <><span aria-hidden="true">🔒 </span>Pay {formatPrice(total)}</>}
          </button>
          <p className="muted center-text">🔒 Your card number and CVV are never saved.</p>
          <Link to="/cart" className="link center-text">← Back to cart</Link>
        </aside>
      </form>
    </>
  )
}
