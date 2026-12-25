import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const api = vi.hoisted(() => ({ fetchInvoice: vi.fn(), fetchInvoicePdf: vi.fn(), emailInvoice: vi.fn() }))
vi.mock('../api/orders.js', () => api)

import Invoice from './Invoice.jsx'

const invoice = (status) => ({
  invoiceNumber: 'INV-2026-000042',
  issuedAt: '2026-12-03T15:01:00Z',
  seller: { name: 'SkinWise', address: 'Tuzla, Istanbul', email: 'support@skinwise.example' },
  customer: { name: 'Ayse Yilmaz', taxId: '1234567890', email: 'ayse@example.test', address: 'Tuzla' },
  order: { id: 42, createdAt: '2026-12-03T15:00:00Z', status },
  items: [{ productId: 20, name: 'Vitamin C Serum', model: '30 ml', quantity: 2, unitPrice: 22.99, lineTotal: 45.98 }],
  total: 45.98,
})

function show(status) {
  api.fetchInvoice.mockResolvedValue(invoice(status))
  render(
    <MemoryRouter initialEntries={['/orders/42/invoice']}>
      <Routes><Route path="/orders/:id/invoice" element={<Invoice />} /></Routes>
    </MemoryRouter>,
  )
}

describe('Invoice page', () => {
  test('shows the invoice of an order', async () => {
    show('delivered')
    expect(await screen.findByText('INV-2026-000042')).toBeInTheDocument()
    expect(screen.getByText('Vitamin C Serum')).toBeInTheDocument()
    expect(screen.queryByText('CANCELLED')).not.toBeInTheDocument()
  })

  test('marks the invoice of a cancelled order as cancelled and refunded (bug fix)', async () => {
    show('cancelled')
    expect(await screen.findByText('CANCELLED')).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('This order was cancelled. The amount paid was refunded')
  })
})
