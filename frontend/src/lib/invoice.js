// Invoice page rules (Jira DP-55). Pure functions, easy to unit test.

// "—" for empty customer fields, so the invoice never shows a blank line
export const orDash = (value) => (value === undefined || value === null || String(value).trim() === '' ? '—' : String(value))

// Turns an API error into text for the user.
export function invoiceErrorMessage(error) {
  if (!error || !error.status) return 'Could not reach the server. Please try again.'
  if (error.status === 401) return 'Your session has expired. Please log in again.'
  if (error.status === 404) return 'We could not find this order.'
  return 'The invoice could not be loaded. Please try again later.'
}
