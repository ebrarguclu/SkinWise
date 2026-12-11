import { request } from './client.js'

// POST /payments -> pays with the mock bank and places the order.
// The card details go only to our own backend, never anywhere else.
// card: { name, number, expiry: 'MM/YY', cvc }, taxId: 10 or 11 digits (shown on the invoice)
// -> { order: { id, status, totalAmount, items, ... }, payment: { status, amount, cardLast4 } }
// Errors: 400 (wrong card or cart), 402 (declined, data.reason), 409 (not enough stock)
export const payOrder = ({ card, taxId, deliveryAddress }) =>
  request('/payments', { method: 'POST', auth: true, body: { card, taxId, deliveryAddress } })
