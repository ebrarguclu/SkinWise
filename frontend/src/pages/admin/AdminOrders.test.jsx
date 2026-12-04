import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminOrders from './AdminOrders.jsx'
import { fetchDeliveries } from '../../api/deliveries.js'

vi.mock('../../api/deliveries.js', () => ({ fetchDeliveries: vi.fn() }))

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
