import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routerFuture } from '../../test/setup.js'

vi.mock('../../context/AuthContext.jsx', () => ({ useAuth: () => ({ user: { role: 'product_manager' } }) }))
vi.mock('../../api/adminReviews.js', () => ({ fetchPendingReviews: vi.fn(async () => []) }))
vi.mock('../../api/deliveries.js', () => ({ fetchDeliveries: vi.fn(async () => []) }))
vi.mock('../../api/sales.js', () => ({ fetchRefunds: vi.fn(), fetchRevenue: vi.fn() }))
vi.mock('../../api/adminCatalog.js', () => ({
  fetchAdminProducts: vi.fn(async () => [{ id: 1, stock: 0 }, { id: 2, stock: 5 }, { id: 3, stock: 6 }]),
}))

import AdminDashboard from './AdminDashboard.jsx'

test('Overview counts products with 5 or fewer left and opens the low-stock list (DP-76)', async () => {
  render(<MemoryRouter future={routerFuture}><AdminDashboard /></MemoryRouter>)
  const card = (await screen.findByText('Low-stock products (5 or fewer)')).closest('a')
  expect(card).toHaveTextContent('2')
  expect(card).toHaveAttribute('href', '/admin/products?stock=low')
})
