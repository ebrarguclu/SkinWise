import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthContext.jsx'
import { useToast } from './ToastContext.jsx'
import {
  addItem, cartCount, cartTotal, fitToStock, fromServerItems, loadCart, mergeMessage,
  refreshGuestItems, removeItem, saveCart, setItemQuantity, toMergeItems,
} from '../lib/cart.js'
import { addCartItem, fetchCart, mergeGuestCart, removeCartItem, updateCartItem } from '../api/cart.js'
import { fetchProducts } from '../api/products.js'

// One cart for the whole site (Jira DP-14).
//   Guest:     kept in localStorage (Sprint 1). Works without logging in.
//   Logged in: kept in the database (cart_items) through the /cart API (Sprint 2),
//              so POST /orders can turn it into an order.
// At login the guest cart is merged into the saved one and then removed from the browser.
const CartContext = createContext(null)
export const useCart = () => useContext(CartContext)

export function CartProvider({ children }) {
  const { user, loading: authLoading } = useAuth()
  const toast = useToast()
  const [guestItems, setGuestItems] = useState(() => loadCart(localStorage))
  const [savedItems, setSavedItems] = useState([])
  const [ready, setReady] = useState(true)       // false while the saved cart is loading
  const [updating, setUpdating] = useState(false) // true while a change is being saved
  const [stockChanges, setStockChanges] = useState([]) // what the cart fixed itself (shown on the cart page)
  const syncedUserId = useRef(null)
  const toastRef = useRef(toast)
  toastRef.current = toast

  useEffect(() => { saveCart(localStorage, guestItems) }, [guestItems])

  // Runs once per login. The ref also stops React's development double-run
  // from sending the guest cart twice.
  useEffect(() => {
    if (authLoading) return
    if (!user) {
      syncedUserId.current = null
      setSavedItems((prev) => (prev.length ? [] : prev))
      setReady(true)
      return
    }
    if (syncedUserId.current === user.id) return
    syncedUserId.current = user.id

    const guest = loadCart(localStorage)
    // Take the guest cart out of the browser before sending it, so it is merged only once.
    if (guest.length) { saveCart(localStorage, []); setGuestItems([]) }
    setReady(false)

    const job = guest.length ? mergeGuestCart(toMergeItems(guest)) : fetchCart()
    job
      .then(({ items, adjusted }) => {
        if (syncedUserId.current !== user.id) return
        setSavedItems(fromServerItems(items))
        const note = mergeMessage(adjusted)
        if (note) toastRef.current.info(note)
      })
      .catch(() => {
        if (guest.length) { saveCart(localStorage, guest); setGuestItems(guest) } // nothing lost
        toastRef.current.error('Could not load your saved cart. Please refresh the page.')
      })
      .finally(() => { if (syncedUserId.current === user.id) setReady(true) })
  }, [user, authLoading])

  const loggedIn = Boolean(user)
  const items = loggedIn ? savedItems : guestItems

  // Saves a change to the database and shows the cart the backend sends back.
  const save = async (call) => {
    setUpdating(true)
    try {
      const result = await call()
      setSavedItems(fromServerItems(result.items))
      return result
    } finally {
      setUpdating(false)
    }
  }

  // Returns { added, reason } so the page can show the right message.
  const add = async (product, qty = 1) => {
    if (!loggedIn) {
      const result = addItem(guestItems, product, qty)
      setGuestItems(result.items)
      return { added: result.added, reason: result.reason }
    }
    try {
      const { added, reason } = await save(() => addCartItem(product.id, qty))
      return { added, reason }
    } catch (error) {
      if (error.status === 409) return { added: 0, reason: error.data?.reason || 'stock_limit' }
      throw error
    }
  }

  const setQty = async (id, qty) => {
    if (!loggedIn) return setGuestItems((prev) => setItemQuantity(prev, id, qty))
    if (qty < 1) return
    try {
      await save(() => updateCartItem(id, qty))
    } catch (error) {
      toast.error(error.status ? error.message : 'Could not update your cart. Please try again.')
    }
  }

  // Returns true when the product was removed, false when the backend refused,
  // so the cart page only says "Item removed" when it really was (bug E1).
  const remove = async (id) => {
    if (!loggedIn) {
      setGuestItems((prev) => removeItem(prev, id))
      return true
    }
    try {
      await save(() => removeCartItem(id))
      return true
    } catch (error) {
      toast.error(error.status ? error.message : 'Could not update your cart. Please try again.')
      return false
    }
  }

  // Loads the current price and stock (the cart page calls this when it opens).
  // Stock may have dropped since a product was added (someone else bought it).
  // The cart then fixes itself: quantities go down to the stock left and sold-out
  // products are removed. stockChanges tells the cart page what was changed.
  // Guest: the browser copy is updated from GET /products.
  // Logged in: the saved cart is read again and the changes are saved with PATCH/DELETE.
  const refresh = async () => {
    try {
      if (!loggedIn) {
        if (guestItems.length === 0) return
        const products = await fetchProducts()
        const { items: fitted, changes } = fitToStock(refreshGuestItems(guestItems, products))
        setGuestItems(fitted)
        if (changes.length) setStockChanges(changes)
        return
      }
      await save(async () => {
        let result = await fetchCart()
        const { changes } = fitToStock(fromServerItems(result.items))
        for (const c of changes) {
          result = c.to === 0 ? await removeCartItem(c.id) : await updateCartItem(c.id, c.to)
        }
        if (changes.length) setStockChanges(changes)
        return result
      })
    } catch { /* keep what is shown; the next page load tries again */ }
  }

  const clear = () => (loggedIn ? refresh() : setGuestItems([]))

  return (
    <CartContext.Provider value={{
      items, add, setQty, remove, clear, refresh, updating, loggedIn,
      // Not ready while the login is still being checked, so the cart page does not
      // load the guest cart for a customer who is actually logged in.
      ready: ready && !authLoading,
      stockChanges, dismissStockChanges: () => setStockChanges([]),
      count: cartCount(items), total: cartTotal(items),
    }}>
      {children}
    </CartContext.Provider>
  )
}
