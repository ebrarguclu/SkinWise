import { request } from './client.js'

// Comment moderation (DP-61). Product managers only; the backend checks the role.

// GET /admin/reviews/pending -> [{ id, rating, comment, author, product: { id, name }, createdAt }]
export const fetchPendingReviews = () => request('/admin/reviews/pending', { auth: true })

// PATCH /admin/reviews/:id  action: 'approve' | 'reject' -> { id, commentStatus }
export const moderateReview = (id, action) =>
  request(`/admin/reviews/${encodeURIComponent(id)}`, { method: 'PATCH', auth: true, body: { action } })
