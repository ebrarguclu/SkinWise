import { Link } from 'react-router-dom'
import { formatPrice } from '../data/products.js'
import { useCart } from '../context/CartContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { addButtonState, addToCartMessage, quantityInCart } from '../lib/cart.js'
import { stockLabel } from '../lib/stock.js'
import { cardRating } from '../lib/review.js'

export default function ProductCard({ product }) {
  const { add, items } = useCart()
  const toast = useToast()
  const soldOut = product.stock === 0
  // When the whole stock is already in the cart the button says so and is turned off.
  const button = addButtonState(product, quantityInCart(items, product.id))

  const handleAdd = async () => {
    try {
      const { type, text } = addToCartMessage(product, await add(product))
      toast[type](text)
    } catch {
      toast.error('Could not add to cart. Please try again.')
    }
  }

  return (
    <article className="card product-card">
      <Link to={`/products/${product.id}`} className="product-img" aria-label={product.name}>
        {/* Photo from Supabase Storage; the emoji is shown until a photo is uploaded */}
        {product.image_url
          ? <img src={product.image_url} alt={product.name} loading="lazy" />
          : <span>{product.emoji}</span>}
        {soldOut && <em className="tag tag-out">Sold out</em>}
      </Link>
      <div className="product-body">
        <small className="muted">{product.brand}</small>
        <Link to={`/products/${product.id}`} className="product-name">{product.name}</Link>
        <div className="row gap-s wrap">
          {product.badges.map((b) => <span key={b} className="tag">{b}</span>)}
        </div>
        <div className="row between center">
          <strong>{formatPrice(product.price)}</strong>
          <span className="muted">{cardRating(product.rating, product.review_count)}</span>
        </div>
        <small className={soldOut ? 'stock out' : 'stock'}>{stockLabel(product.stock)}</small>
        <button className={`btn btn-primary btn-block${button.full ? ' btn-full' : ''}`} disabled={button.disabled} onClick={handleAdd}>
          {button.label}
        </button>
      </div>
    </article>
  )
}
