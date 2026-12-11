// Tax ID field on the checkout page (requirement 14: a customer has a tax ID).
// 10 digits = company tax number (VKN), 11 digits = T.C. identity number (TCKN).
// The backend checks the same rule again (backend/src/lib/taxId.js).

// Keeps only digits while typing, at most 11
export const formatTaxId = (value = '') => String(value).replace(/\D/g, '').slice(0, 11)

// Returns an error message, or null when the tax ID is fine
export function validateTaxId(value = '') {
  const taxId = String(value).replace(/\s/g, '')
  if (!taxId) return 'Enter your tax ID'
  if (!/^\d{10,11}$/.test(taxId)) return 'Tax ID must be 10 or 11 digits'
  return null
}
