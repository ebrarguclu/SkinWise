import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminOrders from './AdminOrders.jsx'
import { ToastProvider } from '../../context/ToastContext.jsx'
import { fetchDeliveries, updateOrderStatus } from '../../api/deliveries.js'

vi.mock('../../api/deliveries.js', () => ({ fetchDeliveries: vi.fn(), updateOrderStatus: vi.fn() }))

const delivery = (over = {}) => ({
  id: 41,
  orderId: 17,
  customer: 'Ada Yilmaz',
  product: { id: 3, name: 'Niacinamide Serum' },
  quantity: 2,
  total: 35.98,
  address: 'Tuzla, Istanbul',
  status: 'processing',
  createdAt: '2026-12-01T10:00:00Z',
  ...over,
})

const apiError = (status) => Object.assign(new Error('x'), { status })

beforeEach(() => fetchDeliveries.mockReset())
afterEach(() => vi.restoreAllMocks())

describe('AdminOrders (delivery list)', () => {
  test('shows a loader, then every column of a delivery', async () => {
    fetchDeliveries.mockResolvedValue([delivery()])
    render(<AdminOrders />)

    expect(screen.getByText('Loading deliveries…')).toBeInTheDocument()
    const row = (await screen.findByText('Ada Yilmaz')).closest('tr')
    for (const text of ['#41', '#17', 'Niacinamide Serum', '2', '$35.98', 'Tuzla, Istanbul', 'Processing']) {
      expect(within(row).getByText(text)).toBeInTheDocument()
    }
    expect(within(row).getByText(/Dec 2026/)).toBeInTheDocument()
    expect(fetchDeliveries).toHaveBeenCalledWith(null)
  })

  test('shows a readable label for in_transit', async () => {
    fetchDeliveries.mockResolvedValue([delivery({ status: 'in_transit' })])
    render(<AdminOrders />)
    const row = (await screen.findByText('Ada Yilmaz')).closest('tr')
    expect(within(row).getByText('In transit')).toBeInTheDocument()
  })

  test('shows an empty state for all, and another one for a filter', async () => {
    fetchDeliveries.mockResolvedValue([])
    render(<AdminOrders />)
    expect(await screen.findByText('No deliveries yet')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    expect(await screen.findByText('No deliveries with this status')).toBeInTheDocument()
  })

  test('shows an error and retries with the same filter', async () => {
    fetchDeliveries.mockRejectedValueOnce(apiError(500)).mockResolvedValueOnce([delivery()])
    render(<AdminOrders />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Deliveries could not be loaded')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Ada Yilmaz')).toBeInTheDocument()
  })

  test.each([
    ['Processing', 'processing'],
    ['In transit', 'in_transit'],
    ['Delivered', 'delivered'],
  ])('the %s filter asks the API for %s', async (label, status) => {
    fetchDeliveries.mockResolvedValue([delivery()])
    render(<AdminOrders />)
    await screen.findByText('Ada Yilmaz')

    await userEvent.click(screen.getByRole('button', { name: label }))

    await waitFor(() => expect(fetchDeliveries).toHaveBeenLastCalledWith(status))
    expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
  })

  test('All goes back to no filter', async () => {
    fetchDeliveries.mockResolvedValue([delivery()])
    render(<AdminOrders />)
    await screen.findByText('Ada Yilmaz')
    await userEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    await userEvent.click(screen.getByRole('button', { name: 'All' }))

    await waitFor(() => expect(fetchDeliveries).toHaveBeenLastCalledWith(null))
  })

  test('an old answer does not replace the answer of a newer filter', async () => {
    let finishFirst
    fetchDeliveries
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve }))
      .mockResolvedValueOnce([delivery({ id: 2, customer: 'New Filter Customer' })])
    render(<AdminOrders />)

    await userEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    expect(await screen.findByText('New Filter Customer')).toBeInTheDocument()

    finishFirst([delivery({ id: 1, customer: 'Old Customer' })])
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Old Customer')).not.toBeInTheDocument()
    expect(screen.getByText('New Filter Customer')).toBeInTheDocument()
  })

  test('shows the cap note only when exactly 200 rows come back', async () => {
    const many = (n) => Array.from({ length: n }, (_, i) => delivery({ id: i + 1 }))

    fetchDeliveries.mockResolvedValueOnce(many(199))
    const { unmount } = render(<AdminOrders />)
    await screen.findAllByText('Ada Yilmaz')
    expect(screen.queryByText('Showing the newest 200 deliveries')).not.toBeInTheDocument()
    unmount()

    fetchDeliveries.mockResolvedValueOnce(many(200))
    render(<AdminOrders />)
    expect(await screen.findByText('Showing the newest 200 deliveries')).toBeInTheDocument()
  })

  test('shows a deleted product and keeps the row', async () => {
    fetchDeliveries.mockResolvedValue([delivery({ product: null })])
    render(<AdminOrders />)
    expect(await screen.findByText('Product no longer available')).toBeInTheDocument()
  })

  test('shows customer and address HTML as plain text', async () => {
    fetchDeliveries.mockResolvedValue([
      delivery({ customer: '<b>Eve</b>', address: '<img src=x onerror=alert(1)> Street 1' }),
    ])
    const { container } = render(<AdminOrders />)

    expect(await screen.findByText('<b>Eve</b>')).toBeInTheDocument()
    expect(screen.getByText('<img src=x onerror=alert(1)> Street 1')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
  })
})

// DP-63: the manager moves a whole order forward from the delivery list.
describe('AdminOrders (status update)', () => {
  const renderPage = () => render(<ToastProvider><AdminOrders /></ToastProvider>)
  const click = (name) => userEvent.click(screen.getByRole('button', { name }))

  beforeEach(() => {
    updateOrderStatus.mockReset()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  test('shows "Mark order #id as ..." only for orders that can move forward', async () => {
    fetchDeliveries.mockResolvedValue([
      delivery({ id: 1, orderId: 17, status: 'processing' }),
      delivery({ id: 2, orderId: 18, status: 'in_transit' }),
      delivery({ id: 3, orderId: 19, status: 'delivered' }),
    ])
    renderPage()
    await screen.findAllByText('Ada Yilmaz')

    expect(screen.getByRole('button', { name: 'Mark order #17 as In transit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark order #18 as Delivered' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Mark order/ })).toHaveLength(2)
  })

  test('shows the "applies to all items" hint only when the order has several rows', async () => {
    fetchDeliveries.mockResolvedValue([
      delivery({ id: 1, orderId: 17 }),
      delivery({ id: 2, orderId: 17 }),
      delivery({ id: 3, orderId: 18 }),
    ])
    renderPage()
    await screen.findAllByText('Ada Yilmaz')

    expect(screen.getAllByText('Applies to all items in the order')).toHaveLength(2)
    const single = screen.getByRole('button', { name: 'Mark order #18 as In transit' }).closest('td')
    expect(within(single).queryByText('Applies to all items in the order')).not.toBeInTheDocument()
  })

  test('in transit needs no confirmation and updates every row of the order', async () => {
    fetchDeliveries.mockResolvedValue([
      delivery({ id: 1, orderId: 17 }),
      delivery({ id: 2, orderId: 17 }),
      delivery({ id: 3, orderId: 18 }),
    ])
    updateOrderStatus.mockResolvedValue({ id: 17, status: 'in_transit', updatedAt: 'x' })
    renderPage()
    await screen.findAllByText('Ada Yilmaz')

    await userEvent.click(screen.getAllByRole('button', { name: 'Mark order #17 as In transit' })[0])

    expect(window.confirm).not.toHaveBeenCalled()
    expect(updateOrderStatus).toHaveBeenCalledWith(17, 'in_transit')
    expect(await screen.findAllByRole('button', { name: 'Mark order #17 as Delivered' })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Mark order #18 as In transit' })).toBeInTheDocument()
    expect(screen.getByText(/Order #17 is now in transit/)).toBeInTheDocument()
    expect(fetchDeliveries).toHaveBeenCalledTimes(1) // no reload needed
  })

  test('delivered asks for confirmation first', async () => {
    fetchDeliveries.mockResolvedValue([delivery({ orderId: 17, status: 'in_transit' })])
    updateOrderStatus.mockResolvedValue({ id: 17, status: 'delivered', updatedAt: 'x' })
    renderPage()
    await screen.findByText('Ada Yilmaz')

    await click('Mark order #17 as Delivered')

    expect(window.confirm).toHaveBeenCalledTimes(1)
    expect(updateOrderStatus).toHaveBeenCalledWith(17, 'delivered')
    await waitFor(() => expect(screen.queryByRole('button', { name: /Mark order/ })).not.toBeInTheDocument())
  })

  test('cancelling the confirmation changes nothing', async () => {
    window.confirm.mockReturnValue(false)
    fetchDeliveries.mockResolvedValue([delivery({ orderId: 17, status: 'in_transit' })])
    renderPage()
    await screen.findByText('Ada Yilmaz')

    await click('Mark order #17 as Delivered')

    expect(updateOrderStatus).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Mark order #17 as Delivered' })).toBeEnabled()
  })

  test('with a filter on, the order leaves the list after it moves on', async () => {
    fetchDeliveries.mockResolvedValue([delivery({ id: 1, orderId: 17 }), delivery({ id: 2, orderId: 18, customer: 'Mert K' })])
    updateOrderStatus.mockResolvedValue({ id: 17, status: 'in_transit', updatedAt: 'x' })
    renderPage()
    await screen.findByText('Mert K')
    await click('Processing')
    await screen.findByText('Mert K')

    await click('Mark order #17 as In transit')

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark order #17 as In transit' })).not.toBeInTheDocument())
    expect(screen.getByText('Mert K')).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(2) // header + the other order
  })

  test('only the clicked order is busy; other buttons are disabled meanwhile', async () => {
    let finish
    fetchDeliveries.mockResolvedValue([delivery({ id: 1, orderId: 17 }), delivery({ id: 2, orderId: 18 })])
    updateOrderStatus.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    renderPage()
    await screen.findAllByText('Ada Yilmaz')

    await click('Mark order #17 as In transit')

    expect(screen.getByRole('button', { name: 'Mark order #17 as In transit' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Mark order #18 as In transit' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Mark order #18 as In transit' }))
    expect(updateOrderStatus).toHaveBeenCalledTimes(1)

    finish({ id: 17, status: 'in_transit', updatedAt: 'x' })
    await screen.findByRole('button', { name: 'Mark order #17 as Delivered' })
    expect(screen.getByRole('button', { name: 'Mark order #18 as In transit' })).toBeEnabled()
  })

  test('a 409 shows the message and reloads the list', async () => {
    fetchDeliveries
      .mockResolvedValueOnce([delivery({ orderId: 17 })])
      .mockResolvedValueOnce([delivery({ orderId: 17, status: 'cancelled' })])
    updateOrderStatus.mockRejectedValue(Object.assign(new Error('The order was changed by someone else. Please refresh.'), { status: 409 }))
    renderPage()
    await screen.findByText('Ada Yilmaz')

    await click('Mark order #17 as In transit')

    expect(await screen.findByText(/changed by someone else/)).toBeInTheDocument()
    await waitFor(() => expect(fetchDeliveries).toHaveBeenCalledTimes(2))
  })

  test('a 404 shows a specific message and reloads the list', async () => {
    fetchDeliveries.mockResolvedValue([delivery({ orderId: 17 })])
    updateOrderStatus.mockRejectedValue(apiError(404))
    renderPage()
    await screen.findByText('Ada Yilmaz')

    await click('Mark order #17 as In transit')

    expect(await screen.findByText(/Order #17 was not found/)).toBeInTheDocument()
    await waitFor(() => expect(fetchDeliveries).toHaveBeenCalledTimes(2))
  })

  test('a 403 shows a permission message and keeps the list as it is', async () => {
    fetchDeliveries.mockResolvedValue([delivery({ orderId: 17 })])
    updateOrderStatus.mockRejectedValue(apiError(403))
    renderPage()
    await screen.findByText('Ada Yilmaz')

    await click('Mark order #17 as In transit')

    expect(await screen.findByText(/do not have permission to change order status/)).toBeInTheDocument()
    expect(fetchDeliveries).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Mark order #17 as In transit' })).toBeEnabled()
  })

  test('a server error keeps the status and shows a generic message', async () => {
    fetchDeliveries.mockResolvedValue([delivery({ orderId: 17 })])
    updateOrderStatus.mockRejectedValue(apiError(500))
    renderPage()
    await screen.findByText('Ada Yilmaz')

    await click('Mark order #17 as In transit')

    expect(await screen.findByText(/The status could not be changed/)).toBeInTheDocument()
    expect(fetchDeliveries).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Mark order #17 as In transit' })).toBeEnabled()
  })
})
