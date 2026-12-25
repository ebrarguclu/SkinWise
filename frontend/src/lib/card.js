// Card form rules for the checkout page (pure functions, unit tested).
// The backend checks the same rules again in backend/src/lib/mockBank.js,
// because the backend never trusts what the browser sends.

export const digitsOnly = (value = '') => String(value).replace(/\D/g, '')

// "4242424242424242" -> "4242 4242 4242 4242" while typing (max 16 digits)
export const formatCardNumber = (value) =>
  digitsOnly(value).slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ')

// "1228" -> "12/28" while typing
export function formatExpiry(value) {
  const d = digitsOnly(value).slice(0, 4)
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d
}

export const formatCvc = (value) => digitsOnly(value).slice(0, 3)

// Returns {} when the form is fine, otherwise { field: 'message' }.
// now is a parameter so the tests can fix the date.
export function validateCard({ name, number, expiry, cvc } = {}, now = new Date()) {
  const errors = {}
  if (!name || name.trim().length < 2) errors.name = 'Enter the name on the card'
  if (digitsOnly(number).length !== 16) errors.number = 'Card number must have 16 digits'

  const match = /^(\d{2})\/(\d{2})$/.exec((expiry || '').trim())
  const month = match ? Number(match[1]) : 0
  if (!match || month < 1 || month > 12) {
    errors.expiry = 'Use the format MM/YY'
  } else {
    const year = 2000 + Number(match[2])
    // The card works until the end of its expiry month
    if (year * 12 + (month - 1) < now.getFullYear() * 12 + now.getMonth()) errors.expiry = 'This card has expired'
  }

  if (!/^\d{3}$/.test(cvc || '')) errors.cvc = 'CVV must have 3 digits'
  return errors
}

// Message shown when POST /payments does not succeed.
export function paymentErrorMessage(error) {
  if (error?.status === 402) return error.data?.reason || 'The bank declined the payment.'
  // Pay only once: the same cart is already being paid in another tab
  if (error?.status === 409 && error.data?.reason === 'payment_in_progress') return error.message
  if (error?.status === 409) return `${error.message} Please update your cart.`
  if (error?.status === 400) return error.message || 'Please check your details.'
  return 'The payment could not be completed. Please try again.'
}

// Card brand from the first digits, shown on the card preview and in the
// number field. Only for display: the backend does not use it.
//   4...                 -> Visa
//   51-55..., 2221-2720  -> Mastercard
//   9792...              -> Troy (Turkish card network)
export function cardBrand(value) {
  const d = digitsOnly(value)
  if (/^4/.test(d)) return 'visa'
  if (/^5[1-5]/.test(d)) return 'mastercard'
  const first4 = Number(d.slice(0, 4))
  if (d.length >= 4 && first4 >= 2221 && first4 <= 2720) return 'mastercard'
  if (/^9792/.test(d)) return 'troy'
  return null
}

export const BRAND_NAMES = { visa: 'Visa', mastercard: 'Mastercard', troy: 'Troy' }

// What the card preview shows while typing: typed digits, the rest as dots.
// "4242 42" -> "4242 42•• •••• ••••"
export function previewNumber(value) {
  const d = digitsOnly(value).slice(0, 16).padEnd(16, '•')
  return d.replace(/(.{4})(?=.)/g, '$1 ')
}
