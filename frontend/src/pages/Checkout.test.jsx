// @vitest-environment jsdom
// Component tests for the checkout page and the order confirmation page.
// The cart, login and payment API are replaced with stand-ins (no backend needed).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const cart = vi.hoisted(() => ({ value: null }))
const pay = vi.hoisted(() => vi.fn())
const navigate = vi.hoisted(() => vi.fn())
vi.mock('../context/CartContext.jsx', () => ({ useCart: () => cart.value }))
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ user: { fullName: 'Ebrar Guclu', address: 'Tuzla, Istanbul', taxId: '12345678901' } }) }))
vi.mock('../api/payments.js', () => ({ payOrder: pay }))
vi.mock('react-router-dom', async (load) => ({ ...(await load()), useNavigate: () => navigate }))

import Checkout from './Checkout.jsx'
import OrderConfirmation from './OrderConfirmation.jsx'

const future = { v7_startTransition: true, v7_relativeSplatPath: true }
const show = (ui) => render(<MemoryRouter future={future}>{ui}</MemoryRouter>)
const declined = (reason) => Object.assign(new Error('Payment declined'), { status: 402, data: { error: 'Payment declined', reason } })

function fillCard({ number = '4242424242424242', expiry = '1230', cvc = '123' } = {}) {
  fireEvent.change(screen.getByLabelText('Card number'), { target: { value: number } })
  fireEvent.change(screen.getByLabelText('Expiry date'), { target: { value: expiry } })
  fireEvent.change(screen.getByLabelText('CVV'), { target: { value: cvc } })
}

beforeEach(() => {
  vi.clearAllMocks()
  cart.value = {
    items: [{ id: 1, name: 'Vitamin C Serum', price: 20, qty: 2, stock: 5 }],
    total: 40, ready: true, refresh: vi.fn().mockResolvedValue(),
  }
})
afterEach(cleanup)

describe('Checkout page', () => {
  test('shows the order summary, the total and the address and name from the profile', () => {
    show(<Checkout />)
    expect(screen.getByText('Vitamin C Serum')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pay $40.00' })).toBeTruthy()
    expect(screen.getByLabelText('Address').value).toBe('Tuzla, Istanbul')
    expect(screen.getByLabelText('Name on card').value).toBe('Ebrar Guclu')
  })

  test('wrong card details are shown under the fields and nothing is sent', () => {
    show(<Checkout />)
    fillCard({ number: '4242', expiry: '1320', cvc: '1' })
    fireEvent.click(screen.getByRole('button', { name: /^Pay/ }))
    expect(screen.getByText('Card number must have 16 digits')).toBeTruthy()
    expect(screen.getByText('Use the format MM/YY')).toBeTruthy()
    expect(screen.getByText('CVV must have 3 digits')).toBeTruthy()
    expect(pay).not.toHaveBeenCalled()
  })

  test('approved: sends the card to the backend, empties the cart and opens the confirmation', async () => {
    pay.mockResolvedValue({ order: { id: 42, totalAmount: 40, items: [] }, payment: { cardLast4: '4242' } })
    show(<Checkout />)
    fillCard()
    fireEvent.click(screen.getByRole('button', { name: /^Pay/ }))

    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(pay).toHaveBeenCalledWith({
      card: { name: 'Ebrar Guclu', number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123' },
      taxId: '12345678901',
      deliveryAddress: 'Tuzla, Istanbul',
    })
    expect(cart.value.refresh).toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('/orders/42/confirmation', expect.objectContaining({ replace: true }))
  })

  test('declined: shows the reason from the bank and stays on the page', async () => {
    pay.mockRejectedValue(declined('Insufficient funds on this card.'))
    show(<Checkout />)
    fillCard({ number: '4000000000009995' })
    fireEvent.click(screen.getByRole('button', { name: /^Pay/ }))

    expect((await screen.findByRole('alert')).textContent).toBe('Insufficient funds on this card.')
    expect(navigate).not.toHaveBeenCalled()
    expect(cart.value.refresh).not.toHaveBeenCalled()
  })

  test('tax ID is filled from the profile and a wrong one stops the payment', () => {
    show(<Checkout />)
    expect(screen.getByLabelText('Tax ID').value).toBe('12345678901')
    fireEvent.change(screen.getByLabelText('Tax ID'), { target: { value: '12ab3' } })
    expect(screen.getByLabelText('Tax ID').value).toBe('123')
    fillCard()
    fireEvent.click(screen.getByRole('button', { name: /^Pay/ }))
    expect(screen.getByText('Tax ID must be 10 or 11 digits')).toBeTruthy()
    expect(pay).not.toHaveBeenCalled()
  })

  test('an empty cart cannot be paid', () => {
    cart.value = { ...cart.value, items: [], total: 0 }
    show(<Checkout />)
    expect(screen.getByText('Your cart is empty')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
  })
})

describe('Order confirmation page', () => {
  test('shows the order number, status, card and a link to the invoice', () => {
    const order = { id: 42, totalAmount: 40, items: [{ productId: 1, name: 'Vitamin C Serum', quantity: 2, unitPrice: 20 }] }
    render(
      <MemoryRouter future={future} initialEntries={[{ pathname: '/orders/42/confirmation', state: { order, payment: { cardLast4: '4242' } } }]}>
        <Routes><Route path="/orders/:id/confirmation" element={<OrderConfirmation />} /></Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('#42')).toBeTruthy()
    expect(screen.getByText('Processing')).toBeTruthy()
    expect(screen.getByText('Card ending in 4242')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'View invoice' }).getAttribute('href')).toBe('/orders/42/invoice')
  })
})
