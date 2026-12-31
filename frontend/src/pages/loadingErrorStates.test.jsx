// Loading and error states (DP-141): every page uses the shared spinner, and a failed load
// offers "Try again" instead of a dead end.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'

vi.mock('../api/orders.js', () => ({ fetchMyOrders: vi.fn(), cancelOrder: vi.fn(), requestRefund: vi.fn() }))
vi.mock('../api/reviews.js', () => ({ fetchReviews: vi.fn() }))
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))
const auth = vi.hoisted(() => ({ value: { user: null, loading: false } }))
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth.value }))

import { fetchMyOrders } from '../api/orders.js'
import { fetchReviews } from '../api/reviews.js'
import Orders from './Orders.jsx'
import OrderConfirmation from './OrderConfirmation.jsx'
import ReviewList from '../components/ReviewList.jsx'
import RequireAuth from '../components/RequireAuth.jsx'

const inRouter = (ui, at = '/') => render(<MemoryRouter initialEntries={[at]} future={routerFuture}>{ui}</MemoryRouter>)
const never = () => new Promise(() => {})

beforeEach(() => {
  fetchMyOrders.mockReset()
  fetchReviews.mockReset()
  auth.value = { user: null, loading: false }
})

describe('My orders', () => {
  test('shows the shared spinner while orders load', () => {
    fetchMyOrders.mockReturnValue(never())
    inRouter(<Orders />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading your orders…')
  })

  test('a failed load can be tried again', async () => {
    fetchMyOrders.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([])
    inRouter(<Orders />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Orders could not be loaded')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'My Orders' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(fetchMyOrders).toHaveBeenCalledTimes(2)
  })
})

describe('Order confirmation', () => {
  const page = () => inRouter(<Routes><Route path="/orders/:id/confirmation" element={<OrderConfirmation />} /></Routes>, '/orders/5/confirmation')

  test('a connection problem is not shown as "order not found"', async () => {
    fetchMyOrders.mockRejectedValue(new Error('offline'))
    page()
    expect(await screen.findByRole('alert')).toHaveTextContent('Your order could not be loaded')
    expect(screen.getByText(/Your payment is safe/)).toBeInTheDocument()
    expect(screen.queryByText('We could not find this order')).toBeNull()
  })

  test('an order that is really missing still says so', async () => {
    fetchMyOrders.mockResolvedValue([{ id: 99 }])
    page()
    expect(await screen.findByText('We could not find this order')).toBeInTheDocument()
  })
})

describe('Comments under a product', () => {
  test('shows a small spinner while comments load', () => {
    fetchReviews.mockReturnValue(never())
    render(<ReviewList productId={7} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading comments…')
  })

  test('failed comments can be loaded again', async () => {
    fetchReviews.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([])
    render(<ReviewList productId={7} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Comments could not be loaded.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No approved comments yet.')).toBeInTheDocument()
  })
})

describe('Pages that need a login', () => {
  test('show the shared spinner while the login is being checked', () => {
    auth.value = { user: null, loading: true }
    inRouter(<RequireAuth><p>Secret page</p></RequireAuth>)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
    expect(screen.queryByText('Secret page')).toBeNull()
  })
})
