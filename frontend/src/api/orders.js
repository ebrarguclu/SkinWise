import { request } from './client.js'

// GET /orders -> the logged-in user's orders, newest first:
// [{ id, status, totalAmount, deliveryAddress, createdAt, items: [{ productId, name, imageUrl, emoji, quantity, unitPrice }] }]
export const fetchMyOrders = () => request('/orders', { auth: true })

// POST /orders -> turns the cart into an order (status: processing)
export const createOrder = (deliveryAddress) =>
  request('/orders', { method: 'POST', auth: true, body: deliveryAddress ? { deliveryAddress } : {} })

// GET /orders/:id/invoice -> the invoice of one of the user's orders
// { invoiceNumber, issuedAt, seller, customer: { name, taxId, email, address }, order, items, total, currency }
export const fetchInvoice = (orderId) => request(`/orders/${orderId}/invoice`, { auth: true })

// GET /orders/:id/invoice/pdf -> the invoice as a PDF file (Blob).
// Goes through request() like every other call, so an expired login is refreshed first (bug fix).
export const fetchInvoicePdf = (orderId) => request(`/orders/${orderId}/invoice/pdf`, { auth: true, as: 'blob' })

// POST /orders/:id/invoice/email -> emails the PDF invoice to the user (Jira DP-57). Returns { sent, to, emailedAt }
export const emailInvoice = (orderId) => request(`/orders/${orderId}/invoice/email`, { method: 'POST', auth: true })

// Madde 14: cancel an order that is still processing -> { id, status: 'cancelled', refundedAmount }
export const cancelOrder = (orderId) => request(`/orders/${orderId}/cancel`, { method: 'POST', auth: true })

// Madde 16: ask to return a delivered product within 30 days
export const requestRefund = (orderId, orderItemId, { quantity, reason }) =>
  request(`/orders/${orderId}/items/${orderItemId}/refund`, { method: 'POST', auth: true, body: { quantity, reason } })
