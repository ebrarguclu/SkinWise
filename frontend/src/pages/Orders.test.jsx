// My Orders page (DP-53, DP-54) with cancelling (DP-83) and returns (DP-84):
// what the customer sees for each status and what happens when she clicks.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const api = vi.hoisted(() => ({ fetchMyOrders: vi.fn(), cancelOrder: vi.fn(), requestRefund: vi.fn() }))
vi.mock('../api/orders.js', () => api)
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => toast }))

import Orders from './Orders.jsx'

const DAY = 24 * 60 * 60 * 1000
const ago = (days) => new Date(Date.now() - days * DAY).toISOString()
const order = (id, status, over = {}) => ({
  id,
  status,
  createdAt: ago(2),
  totalAmount: 29.98,
  items: [{ orderItemId: id * 10, productId: 7, name: 'Vitamin C Serum', quantity: 2, unitPrice: 14.99, refunds: [] }],
  ...over,
})

const show = () => render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Orders /></MemoryRouter>)
const card = async (id) => (await screen.findByRole('heading', { name: `Order #${id}` })).closest('article')

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => vi.restoreAllMocks())

describe('My Orders', () => {
  test('shows the newest order first', async () => {
    api.fetchMyOrders.mockResolvedValue([order(1, 'delivered', { createdAt: ago(10) }), order(2, 'processing', { createdAt: ago(1) })])
    show()
    const headings = await screen.findAllByRole('heading', { level: 3 })
    expect(headings.map((h) => h.textContent)).toEqual(['Order #2', 'Order #1'])
  })

  test('"Cancel order" is shown only for a processing order', async () => {
    api.fetchMyOrders.mockResolvedValue([order(1, 'processing'), order(2, 'in_transit'), order(3, 'delivered'), order(4, 'cancelled')])
    show()
    expect(within(await card(1)).getByRole('button', { name: 'Cancel order' })).toBeInTheDocument()
    for (const id of [2, 3, 4]) {
      expect(within(await card(id)).queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument()
    }
  })

  test('cancelling asks first, then marks the order cancelled', async () => {
    api.fetchMyOrders.mockResolvedValue([order(1, 'processing')])
    api.cancelOrder.mockResolvedValue({ id: 1, status: 'cancelled', refundedAmount: 29.98 })
    show()
    await userEvent.click(within(await card(1)).getByRole('button', { name: 'Cancel order' }))

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('$29.98 will be refunded'))
    expect(api.cancelOrder).toHaveBeenCalledWith(1)
    expect(toast.success).toHaveBeenCalledWith('Order #1 cancelled. $29.98 will be refunded to your card.')
    expect(within(await card(1)).queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument()
  })

  test('saying no in the dialog cancels nothing', async () => {
    window.confirm.mockReturnValue(false)
    api.fetchMyOrders.mockResolvedValue([order(1, 'processing')])
    show()
    await userEvent.click(within(await card(1)).getByRole('button', { name: 'Cancel order' }))
    expect(api.cancelOrder).not.toHaveBeenCalled()
  })

  test('an order shipped in the meantime shows a clear message (409)', async () => {
    api.fetchMyOrders.mockResolvedValue([order(1, 'processing')])
    api.cancelOrder.mockRejectedValue(Object.assign(new Error('Only orders that are still processing can be cancelled'), { status: 409 }))
    show()
    await userEvent.click(within(await card(1)).getByRole('button', { name: 'Cancel order' }))
    expect(toast.error).toHaveBeenCalledWith('This order is already on its way and can no longer be cancelled.')
    expect(within(await card(1)).getByRole('button', { name: 'Cancel order' })).toBeInTheDocument()
  })

  test('a delivered product can be returned; the request shows right away', async () => {
    api.fetchMyOrders.mockResolvedValue([order(1, 'delivered')])
    api.requestRefund.mockResolvedValue({ id: 9, orderItemId: 10, quantity: 1, refundAmount: 14.99, status: 'requested' })
    show()
    const box = await card(1)
    await userEvent.click(within(box).getByRole('button', { name: /Return this product/ }))
    await userEvent.selectOptions(within(box).getByLabelText('Quantity'), '1')
    await userEvent.type(within(box).getByLabelText(/Reason/), 'Too strong')
    await userEvent.click(within(box).getByRole('button', { name: 'Request return' }))

    expect(api.requestRefund).toHaveBeenCalledWith(1, 10, { quantity: 1, reason: 'Too strong' })
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('$14.99 will be refunded'))
    expect(within(box).getByText(/1 × · \$14\.99/)).toBeInTheDocument()
  })

  test('no Return button before delivery or after 30 days', async () => {
    api.fetchMyOrders.mockResolvedValue([order(1, 'in_transit'), order(2, 'delivered', { createdAt: ago(31) })])
    show()
    expect(within(await card(1)).queryByRole('button', { name: /Return this product/ })).not.toBeInTheDocument()
    const old = await card(2)
    expect(within(old).queryByRole('button', { name: /Return this product/ })).not.toBeInTheDocument()
    expect(within(old).getByText('The 30-day return period has ended')).toBeInTheDocument()
  })

  test('no orders: a friendly empty page', async () => {
    api.fetchMyOrders.mockResolvedValue([])
    show()
    expect(await screen.findByText('You have no orders yet')).toBeInTheDocument()
  })
})
