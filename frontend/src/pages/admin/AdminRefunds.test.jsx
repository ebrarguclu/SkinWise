import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('../../context/ToastContext.jsx', () => ({ useToast: () => toast }))
vi.mock('../../api/sales.js', () => ({ fetchRefunds: vi.fn(), decideRefund: vi.fn() }))

import AdminRefunds from './AdminRefunds.jsx'
import { decideRefund, fetchRefunds } from '../../api/sales.js'

const request = (over = {}) => ({
  id: 4, status: 'requested', quantity: 1, refundAmount: 14.39, reason: 'Too oily', createdAt: '2026-12-10T10:00:00Z',
  customer: 'Ayse Yilmaz', orderId: 51, orderDate: '2026-12-01T10:00:00Z', product: { id: 3, name: 'Niacinamide Serum' }, unitPrice: 14.39, ...over,
})

beforeEach(() => {
  fetchRefunds.mockReset()
  decideRefund.mockReset()
  toast.success.mockReset()
  window.confirm = vi.fn(() => true)
})

describe('AdminRefunds (Madde 16)', () => {
  test('lists the waiting requests with the amount paid (discount included)', async () => {
    fetchRefunds.mockResolvedValue([request()])
    render(<AdminRefunds />)
    expect(await screen.findByText('Ayse Yilmaz')).toBeInTheDocument()
    expect(screen.getAllByText('$14.39').length).toBeGreaterThan(0)
    expect(fetchRefunds).toHaveBeenCalledWith('requested')
  })

  test('approving removes it from the waiting list', async () => {
    fetchRefunds.mockResolvedValue([request()])
    decideRefund.mockResolvedValue(request({ status: 'approved' }))
    render(<AdminRefunds />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decideRefund).toHaveBeenCalledWith(4, 'approve'))
    await waitFor(() => expect(screen.queryByText('Ayse Yilmaz')).toBeNull())
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('$14.39'))
  })

  test('does not promise an email when email is not set up on the server', async () => {
    fetchRefunds.mockResolvedValue([request()])
    decideRefund.mockResolvedValue(request({ status: 'approved', emailsOn: false }))
    render(<AdminRefunds />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('No email sent')))
  })

  test('nothing happens when the manager does not confirm', async () => {
    window.confirm = vi.fn(() => false)
    fetchRefunds.mockResolvedValue([request()])
    render(<AdminRefunds />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }))
    expect(decideRefund).not.toHaveBeenCalled()
  })
})
