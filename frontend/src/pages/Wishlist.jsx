import { useEffect, useState } from 'react'
import PageHeader from '../components/PageHeader.jsx'
import EmptyState from '../components/EmptyState.jsx'
import Loader from '../components/Loader.jsx'
import ErrorMessage from '../components/ErrorMessage.jsx'
import ProductCard from '../components/ProductCard.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { fetchWishlist, removeFromWishlist } from '../api/wishlist.js'

// Wishlist (Madde 14): saved products, with the price customers pay today.
// Products on the list get a discount email from the sales manager (Madde 11).
export default function Wishlist() {
  const toast = useToast()
  const [{ items, state }, setData] = useState({ items: [], state: 'loading' })

  const load = () => {
    setData((d) => ({ ...d, state: 'loading' }))
    fetchWishlist()
      .then((list) => setData({ items: list, state: 'ready' }))
      .catch(() => setData({ items: [], state: 'error' }))
  }
  useEffect(load, [])

  const remove = async (productId) => {
    try {
      await removeFromWishlist(productId)
      setData((d) => ({ ...d, items: d.items.filter((i) => i.productId !== productId) }))
      toast.info('Removed from your wishlist')
    } catch {
      toast.error('Could not remove it. Please try again.')
    }
  }

  const available = items.filter((i) => i.product)
  return (
    <>
      <PageHeader title="My Wishlist" subtitle={state === 'ready' && available.length > 0 ? `${available.length} saved ${available.length === 1 ? 'product' : 'products'} · we email you when they go on sale` : undefined} />
      {state === 'loading' && <Loader label="Loading your wishlist…" />}
      {state === 'error' && <ErrorMessage title="Your wishlist could not be loaded" message="Please try again." onRetry={load} />}
      {state === 'ready' && available.length === 0 && (
        <EmptyState icon="💗" title="Your wishlist is empty" text="Tap “Add to wishlist” on a product to save it here." actionLabel="Browse products" actionTo="/products" />
      )}
      {state === 'ready' && available.length > 0 && (
        <div className="grid">
          {available.map((item) => (
            <div key={item.productId} className="stack-s">
              <ProductCard product={{ ...item.product, badges: item.product.badges ?? [] }} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(item.productId)}>Remove from wishlist</button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
