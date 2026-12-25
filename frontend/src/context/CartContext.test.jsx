// @vitest-environment jsdom
// Bug E1: remove() tells the cart page whether the product was really removed,
// so "Item removed" is never shown after a failed remove.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'

const auth = vi.hoisted(() => ({ value: { user: null, loading: false } }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
const api = vi.hoisted(() => ({
  fetchCart: vi.fn(), removeCartItem: vi.fn(), addCartItem: vi.fn(), updateCartItem: vi.fn(), mergeGuestCart: vi.fn(),
}))
vi.mock('./AuthContext.jsx', () => ({ useAuth: () => auth.value }))
vi.mock('./ToastContext.jsx', () => ({ useToast: () => toast }))
vi.mock('../api/cart.js', () => api)
vi.mock('../api/products.js', () => ({ fetchProducts: vi.fn() }))

import { CartProvider, useCart } from './CartContext.jsx'
import { CART_STORAGE_KEY } from '../lib/cart.js'

// what the /cart API sends back for one line
const serverItem = { productId: 9, name: 'Vitamin C Serum', price: 20, stock: 5, quantity: 1 }

// Draws the provider and hands back the cart the pages would get.
function renderCart() {
  const seen = { current: null }
  function Probe() { seen.current = useCart(); return null }
  render(<CartProvider><Probe /></CartProvider>)
  return seen
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  auth.value = { user: null, loading: false }
})
afterEach(cleanup)

describe('CartContext remove (bug E1)', () => {
  test('logged in: returns true when the backend removed the product', async () => {
    auth.value = { user: { id: 'user-1' }, loading: false }
    api.fetchCart.mockResolvedValue({ items: [serverItem] })
    api.removeCartItem.mockResolvedValue({ items: [] })
    const cart = renderCart()
    await waitFor(() => expect(cart.current.items).toHaveLength(1))

    let removed
    await act(async () => { removed = await cart.current.remove(9) })
    expect(removed).toBe(true)
    expect(cart.current.items).toHaveLength(0)
    expect(toast.error).not.toHaveBeenCalled()
  })

  test('logged in: returns false and shows only the error when the remove fails', async () => {
    auth.value = { user: { id: 'user-1' }, loading: false }
    api.fetchCart.mockResolvedValue({ items: [serverItem] })
    api.removeCartItem.mockRejectedValue(Object.assign(new Error('Item not found'), { status: 404 }))
    const cart = renderCart()
    await waitFor(() => expect(cart.current.items).toHaveLength(1))

    let removed
    await act(async () => { removed = await cart.current.remove(9) })
    expect(removed).toBe(false)
    expect(toast.error).toHaveBeenCalledWith('Item not found')
    expect(cart.current.items).toHaveLength(1) // nothing disappeared from the screen
  })

  test('guest: the product is removed from the browser cart and true is returned', async () => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([{ id: 3, name: 'Toner', price: 10, qty: 1, stock: 4 }]))
    const cart = renderCart()
    expect(cart.current.items).toHaveLength(1)

    let removed
    await act(async () => { removed = await cart.current.remove(3) })
    expect(removed).toBe(true)
    expect(cart.current.items).toHaveLength(0)
    expect(api.removeCartItem).not.toHaveBeenCalled() // a guest cart never calls the backend
  })
})
