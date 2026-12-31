// Empty states (DP-141): a page with nothing to show explains why and what to do next.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'

vi.mock('../api/sales.js', () => ({ fetchPrices: vi.fn(), setDiscount: vi.fn(), setPrice: vi.fn(), fetchRevenue: vi.fn() }))
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))

import { fetchPrices, fetchRevenue } from '../api/sales.js'
import AdminPricing from './admin/AdminPricing.jsx'
import AdminReports from './admin/AdminReports.jsx'
import EmptyState from '../components/EmptyState.jsx'

const inRouter = (ui) => render(<MemoryRouter future={routerFuture}>{ui}</MemoryRouter>)
const totals = { revenue: 0, cost: 0, profit: 0, orders: 0, refunds: 0 }

beforeEach(() => { fetchPrices.mockReset(); fetchRevenue.mockReset() })

describe('empty states', () => {
  test('the empty-state icon is hidden from screen readers; the title is a heading', () => {
    const { container } = inRouter(<EmptyState icon="🛒" title="Your cart is empty" />)
    expect(container.querySelector('.empty-icon')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('heading', { name: 'Your cart is empty' })).toBeInTheDocument()
  })

  test('prices page without products explains it instead of an empty table', async () => {
    fetchPrices.mockResolvedValue([])
    inRouter(<AdminPricing />)
    expect(await screen.findByRole('heading', { name: 'No products to price yet' })).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Apply discount' })).toBeNull()
  })

  test('revenue report without sales shows a note instead of an empty chart', async () => {
    fetchRevenue.mockResolvedValue({ days: [{ date: '2026-12-01', revenue: 0, cost: 0, profit: 0 }], totals })
    inRouter(<AdminReports />)
    expect(await screen.findByRole('heading', { name: 'No sales in these dates' })).toBeInTheDocument()
    expect(document.querySelector('svg')).toBeNull()
  })

  test('revenue report with sales still draws the chart', async () => {
    fetchRevenue.mockResolvedValue({ days: [{ date: '2026-12-01', revenue: 100, cost: 50, profit: 50 }], totals: { ...totals, revenue: 100, cost: 50, profit: 50, orders: 1 } })
    inRouter(<AdminReports />)
    await screen.findByText('1 orders')
    expect(screen.queryByText('No sales in these dates')).toBeNull()
    expect(document.querySelector('svg')).not.toBeNull()
  })
})
