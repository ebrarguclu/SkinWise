import { getSession, request } from './client.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5001'

// GET /orders -> the logged-in user's orders, newest first:
// [{ id, status, totalAmount, deliveryAddress, createdAt, items: [{ productId, name, imageUrl, emoji, quantity, unitPrice }] }]
export const fetchMyOrders = () => request('/orders', { auth: true })

// POST /orders -> turns the cart into an order (status: processing)
export const createOrder = (deliveryAddress) =>
  request('/orders', { method: 'POST', auth: true, body: deliveryAddress ? { deliveryAddress } : {} })

// GET /orders/:id/invoice -> the invoice of one of the user's orders
// { invoiceNumber, issuedAt, seller, customer: { name, taxId, email, address }, order, items, total, currency }
export const fetchInvoice = (orderId) => request(`/orders/${orderId}/invoice`, { auth: true })

// GET /orders/:id/invoice/pdf -> the invoice as a PDF file (Blob). Not JSON, so it uses fetch directly.
export async function fetchInvoicePdf(orderId) {
  const token = getSession()?.accessToken
  const res = await fetch(`${API_URL}/orders/${orderId}/invoice/pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!res.ok) {
    const error = new Error(`Invoice PDF request failed with status ${res.status}`)
    error.status = res.status
    throw error
  }
  return res.blob()
}

// POST /orders/:id/invoice/email -> emails the PDF invoice to the user (Jira DP-57). Returns { sent, to, emailedAt }
export const emailInvoice = (orderId) => request(`/orders/${orderId}/invoice/email`, { method: 'POST', auth: true })
