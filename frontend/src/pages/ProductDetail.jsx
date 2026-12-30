import { Fragment, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { formatPrice } from '../data/products.js'
import { fetchProduct } from '../api/products.js'
import { useCart } from '../context/CartContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { addButtonState, addToCartMessage, quantityInCart } from '../lib/cart.js'
import EmptyState from '../components/EmptyState.jsx'
import Loader from '../components/Loader.jsx'
import ErrorMessage from '../components/ErrorMessage.jsx'
import ReviewForm from '../components/ReviewForm.jsx'
import WishlistButton from '../components/WishlistButton.jsx'
import ReviewList from '../components/ReviewList.jsx'
import StarDisplay from '../components/StarDisplay.jsx'
import { ratingSummary } from '../lib/review.js'
import { backToShopPath } from '../lib/backToShop.js'
import { discountLabel } from '../lib/discount.js'
import './ProductDetail.css'
import { suitsSkin } from '../lib/skinQuiz.js'
import { useSkinProfile } from '../hooks/useSkinProfile.js'

// Missing values (null, undefined, empty text) are shown as "—", never "undefined".
const show = (value) => (value === null || value === undefined || value === '' ? '—' : value)

// The discounted price (final_price) is the main price only when it is really lower
// than the normal price; then the normal price is shown struck through next to it.
function priceInfo(product) {
  const price = Number(product.price)
  const finalPrice = Number(product.final_price)
  const hasPrice = product.price != null && Number.isFinite(price)
  const discounted = hasPrice && product.final_price != null && Number.isFinite(finalPrice) && finalPrice < price
  return { hasPrice, discounted, price, finalPrice }
}

// TEMPORARY: Mehlika's product page work (reviews, ratings) will be added here.
export default function ProductDetail() {
  const { id } = useParams()
  const location = useLocation() // DP-68: remembers the list the customer came from
  const skin = useSkinProfile() // skin quiz result (Sprint 5)
  const [{ product, loading, error }, setState] = useState({ product: null, loading: true, error: null })
  const [attempt, setAttempt] = useState(0) // "Try again" loads the product once more
  const [failedImage, setFailedImage] = useState(null) // image_url that could not be loaded
  const { add, items } = useCart()
  const toast = useToast()

  useEffect(() => {
    let ignore = false
    setState({ product: null, loading: true, error: null })
    fetchProduct(id)
      .then((product) => { if (!ignore) setState({ product, loading: false, error: null }) })
      .catch((error) => { if (!ignore) setState({ product: null, loading: false, error }) })
    return () => { ignore = true }
  }, [id, attempt])

  if (loading) return <Loader label="Loading product…" />
  if (error) {
    return (
      <div className="section">
        <ErrorMessage title="Product could not be loaded" message="Please check your connection and try again." onRetry={() => setAttempt((n) => n + 1)} />
        <Link to="/products" className="link error-back">← Back to shop</Link>
      </div>
    )
  }
  if (!product) return <EmptyState icon="❓" title="Product not found" text="It may have been removed from the store, or the link is wrong." actionLabel="Back to shop" actionTo="/products" />
  const soldOut = product.stock === 0
  const inCart = quantityInCart(items, product.id)
  const button = addButtonState(product, inCart)
  const { hasPrice, discounted, price, finalPrice } = priceInfo(product)
  const discountBadge = discounted ? discountLabel(product.discount_rate) : null // DP-88
  const showImage = product.image_url && failedImage !== product.image_url
  const category = product.category_name || product.category
  const details = [
    ['Product ID', product.id],
    ['Model', product.model],
    ['Serial number', product.serial_number],
    ['Warranty', product.warranty_status],
    ['Distributor', product.distributor],
  ]

  return (
    <div className="detail">
      <div className="detail-img card">
        {/* Photo if there is one (and it loads); otherwise the emoji */}
        {showImage
          ? <img src={product.image_url} alt={product.name} onError={() => setFailedImage(product.image_url)}
              style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />
          : <span>{product.emoji}</span>}
      </div>
      <div>
        <Link to={backToShopPath(location.state)} className="link">← Back to shop</Link>
        <small className="muted block">{show(product.brand)} · {show(category)}</small>
        <h1>{product.name}</h1>
        <p className="muted sw-rating-line">
          {Number(product.review_count) > 0 && <StarDisplay value={product.rating} />}
          <span>{ratingSummary(product.rating, product.review_count)}</span>
          {product.skin && <span>· Suitable for {product.skin.toLowerCase()} skin</span>}
        </p>
        <div className="row gap-s wrap">
          {suitsSkin(product, skin) && <span className="tag tag-skin">For your skin</span>}
          {(product.badges ?? []).map((b) => <span key={b} className="tag">{b}</span>)}
        </div>
        <p>{show(product.description)}</p>
        <p className="price">
          {!hasPrice ? '—' : discounted ? (
            <>
              {formatPrice(finalPrice)}{' '}
              <s className="muted" style={{ fontSize: '1rem', fontWeight: 400 }}>{formatPrice(price)}</s>
              {discountBadge && <span className="pd-discount-badge">{discountBadge}</span>}
            </>
          ) : formatPrice(price)}
        </p>
        <p className={soldOut ? 'stock out' : 'stock'}>
          {soldOut ? 'Out of stock' : `${product.stock} in stock`}
        </p>
        <dl style={{ margin: '1rem 0', display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '.3rem 1rem' }}>
          {details.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="muted">{label}</dt>
              <dd style={{ margin: 0 }}>{show(value)}</dd>
            </Fragment>
          ))}
        </dl>
        <button className={`btn btn-primary${button.full ? ' btn-full' : ''}`} disabled={button.disabled}
          onClick={async () => {
            try {
              const { type, text } = addToCartMessage(product, await add(product))
              toast[type](text)
            } catch {
              toast.error('Could not add to cart. Please try again.')
            }
          }}>
          {button.label}
        </button>
        {' '}<WishlistButton productId={product.id} />
        {inCart > 0 && !button.full && <p className="muted">{inCart} already in your cart</p>}
        {button.full && <p className="muted"><Link to="/cart" className="link">Go to your cart</Link></p>}
        <div className="card pad mt">
          <h2 className="h3">Reviews</h2>
          <ReviewList productId={product.id} />
          <hr />
          <ReviewForm productId={product.id} />
        </div>
      </div>
    </div>
  )
}
