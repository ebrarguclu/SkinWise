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

// "INV-2026-000042.pdf" — the same name the backend uses
export const pdfFileName = (invoiceNumber) => `${invoiceNumber || 'invoice'}.pdf`

// Saves a Blob as a file in the browser (Jira DP-56)
export function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Message after "Email me the invoice" fails (Jira DP-57)
export function emailErrorMessage(error) {
  if (!error || !error.status) return 'Could not reach the server. Please try again.'
  if (error.status === 401) return 'Your session has expired. Please log in again.'
  if (error.status === 503) return 'Email is not available right now. You can download the PDF instead.'
  if (error.status === 400) return 'Your account has no email address.'
  if (error.status === 429) return 'The invoice was just sent. Please wait a minute before sending it again.'
  return 'The email could not be sent. Please try again later.'
}
