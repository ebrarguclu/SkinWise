import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { addToWishlist, fetchWishlist, removeFromWishlist } from '../api/wishlist.js'

// "Add to wishlist" on the product page (Madde 14). Guests are sent to log in first.
// When a product in the wishlist gets a discount, the customer is emailed (Madde 11).
export default function WishlistButton({ productId }) {
  const { user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const customer = user && user.role === 'customer'

  useEffect(() => {
    if (!customer) return undefined
    let ignore = false
    fetchWishlist()
      .then((list) => { if (!ignore) setSaved(list.some((w) => w.productId === productId)) })
      .catch(() => {})
    return () => { ignore = true }
  }, [customer, productId])

  if (user && !customer) return null // staff do not have wishlists

  const toggle = async () => {
    if (!user) {
      toast.info('Please log in to use your wishlist')
      navigate('/login', { state: { from: location.pathname } })
      return
    }
    setBusy(true)
    try {
      if (saved) {
        await removeFromWishlist(productId)
        setSaved(false)
        toast.info('Removed from your wishlist')
      } else {
        await addToWishlist(productId)
        setSaved(true)
        toast.success('Added to your wishlist. We will email you when it goes on sale.')
      }
    } catch {
      toast.error('Your wishlist could not be updated. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" className="btn btn-outline" onClick={toggle} disabled={busy} aria-pressed={saved}>
      {saved ? '💗 In your wishlist' : '🤍 Add to wishlist'}
    </button>
  )
}
