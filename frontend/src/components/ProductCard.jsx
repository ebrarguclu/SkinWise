import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { formatPrice } from '../data/products.js'
import { useCart } from '../context/CartContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { addButtonState, addToCartMessage, quantityInCart } from '../lib/cart.js'
import { stockLabel } from '../lib/stock.js'
import { cardRating } from '../lib/review.js'
import { priceInfo } from '../lib/price.js'
import { shopLinkState } from '../lib/backToShop.js'
import { suitsSkin } from '../lib/skinQuiz.js'
import { useSkinProfile } from '../hooks/useSkinProfile.js'

export default function ProductCard({ product }) {
  const { add, items } = useCart()
  const toast = useToast()
  const location = useLocation()
  const [imageFailed, setImageFailed] = useState(false) // DP-65: photo could not be loaded
  const { price, finalPrice, discounted } = priceInfo(product) // DP-64: show the price the customer pays
  const linkState = shopLinkState(location) // DP-68: "Back to shop" returns to this list
  const soldOut = product.stock === 0
  const forYou = suitsSkin(product, useSkinProfile()) // skin quiz result (Sprint 5)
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
      <Link to={`/products/${product.id}`} state={linkState} className="product-img" aria-label={product.name}>
        {/* Photo from Supabase Storage; the emoji is shown when there is no photo or it cannot load */}
        {product.image_url && !imageFailed
          ? <img src={product.image_url} alt={product.name} loading="lazy" onError={() => setImageFailed(true)} />
          : <span>{product.emoji}</span>}
        {soldOut && <em className="tag tag-out">Sold out</em>}
      </Link>
      <div className="product-body">
        <small className="muted">{product.brand}</small>
        <Link to={`/products/${product.id}`} state={linkState} className="product-name">{product.name}</Link>
        <div className="row gap-s wrap">
          {forYou && <span className="tag tag-skin">For your skin</span>}
          {product.badges.map((b) => <span key={b} className="tag">{b}</span>)}
        </div>
        <div className="row between center">
          <span className="card-price">
            <strong>{formatPrice(finalPrice)}</strong>
            {discounted && <s className="muted old-price">{formatPrice(price)}</s>}
          </span>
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
