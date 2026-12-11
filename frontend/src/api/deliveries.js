import { request } from './client.js'

// Delivery list (DP-62). Product managers only; the backend checks the role.
// GET /admin/deliveries[?status=processing|in_transit|delivered]
// -> [{ id, orderId, customer, product: { id, name } | null, quantity, total, address, status, createdAt }]
export const fetchDeliveries = (status) =>
  request(`/admin/deliveries${status ? `?status=${encodeURIComponent(status)}` : ''}`, { auth: true })

// Product manager moves an order forward (DP-63): processing -> in_transit -> delivered
export const updateOrderStatus = (orderId, status) =>
  request(`/admin/deliveries/orders/${orderId}/status`, { method: 'PATCH', auth: true, body: { status } })
