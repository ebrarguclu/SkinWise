import { request } from './client.js'

// Product manager: products, categories and stock (Madde 12). The backend checks the role.
export const fetchAdminProducts = () => request('/admin/catalog/products', { auth: true })
export const createProduct = (product) => request('/admin/catalog/products', { method: 'POST', auth: true, body: product })
export const updateProduct = (id, changes) => request(`/admin/catalog/products/${id}`, { method: 'PATCH', auth: true, body: changes })
export const removeProduct = (id) => request(`/admin/catalog/products/${id}`, { method: 'DELETE', auth: true })
// change: +5 adds five to the stock, -2 removes two
export const changeStock = (id, change) => request(`/admin/catalog/products/${id}/stock`, { method: 'PATCH', auth: true, body: { change } })

export const fetchAdminCategories = () => request('/admin/catalog/categories', { auth: true })
export const createCategory = (category) => request('/admin/catalog/categories', { method: 'POST', auth: true, body: category })
export const removeCategory = (id) => request(`/admin/catalog/categories/${id}`, { method: 'DELETE', auth: true })
