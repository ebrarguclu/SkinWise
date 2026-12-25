// Discount badge text for the product page (Jira DP-88), e.g. "-20%".
// Takes the discount_rate from the API (a number, or text like "20.00").
// Returns null when there is nothing to show: no rate, not a number, or a rate that is
// not above 0 and below 100 (after rounding to 2 decimals).
export function discountLabel(rate) {
  if (typeof rate !== 'number' && typeof rate !== 'string') return null
  const value = Number(rate)
  if (!Number.isFinite(value)) return null
  const rounded = Number(value.toFixed(2)) // 20.00 -> 20, 12.50 -> 12.5
  if (rounded <= 0 || rounded >= 100) return null
  return `-${rounded}%`
}
