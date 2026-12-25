// Text shown on product cards for the number in stock (requirement #3).
// The same limit is used for "Only 5 left" in the store and for the product manager's
// low-stock list (requirement #12), so both always mean the same products.
export const LOW_STOCK_LIMIT = 5

export const isLowStock = (stock) => (Number(stock) || 0) <= LOW_STOCK_LIMIT

// The low-stock list: what runs out first is on top (sold-out products first)
export const lowStockProducts = (products) =>
  products.filter((p) => isLowStock(p.stock)).sort((a, b) => a.stock - b.stock || a.id - b.id)

export function stockLabel(stock) {
  const n = Number(stock) || 0
  if (n <= 0) return 'Out of stock'
  if (n <= LOW_STOCK_LIMIT) return `Only ${n} left`
  return `${n} in stock`
}
