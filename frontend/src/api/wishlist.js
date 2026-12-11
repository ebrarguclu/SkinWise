import { request } from './client.js'

// Wishlist (Madde 14). Logged-in users only.
// GET /wishlist -> [{ productId, addedAt, product }]  (product = catalog row, or null if removed)
export const fetchWishlist = () => request('/wishlist', { auth: true })
export const addToWishlist = (productId) => request('/wishlist', { method: 'POST', auth: true, body: { productId } })
export const removeFromWishlist = (productId) => request(`/wishlist/${productId}`, { method: 'DELETE', auth: true })
