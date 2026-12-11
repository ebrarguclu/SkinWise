import { request } from './client.js'

// Sales manager (Madde 11, 16). The backend checks the role.
export const fetchPrices = () => request('/admin/sales/products', { auth: true })
export const setPrice = (id, price) => request(`/admin/sales/products/${id}/price`, { method: 'PATCH', auth: true, body: { price } })
// -> { products, notified }: notified = wishlist owners who get an email
export const setDiscount = (productIds, rate) => request('/admin/sales/discounts', { method: 'POST', auth: true, body: { productIds, rate } })

export const fetchRefunds = (status) =>
  request(`/admin/sales/refunds${status ? `?status=${encodeURIComponent(status)}` : ''}`, { auth: true })
export const decideRefund = (id, action) => request(`/admin/sales/refunds/${id}`, { method: 'PATCH', auth: true, body: { action } })

// -> { from, to, totals: { revenue, cost, profit, orders, refunds }, days: [{ date, revenue, cost, profit }] }
export const fetchRevenue = (from, to) =>
  request(`/admin/sales/revenue?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { auth: true })

// Invoices (sales and product managers)
export const fetchInvoices = (from, to) =>
  request(`/admin/invoices?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { auth: true })
export const fetchInvoicePdfAsManager = (orderId) => request(`/admin/invoices/${orderId}/pdf`, { auth: true, as: 'blob' })
