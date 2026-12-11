import { describe, expect, test, vi } from 'vitest'
import { emailErrorMessage, invoiceErrorMessage, orDash, pdfFileName, saveFile } from './invoice.js'

describe('orDash', () => {
  test('keeps filled values', () => {
    expect(orDash('1234567890')).toBe('1234567890')
    expect(orDash(0)).toBe('0')
  })

  test('shows a dash for empty values', () => {
    expect(orDash('')).toBe('—')
    expect(orDash('   ')).toBe('—')
    expect(orDash(null)).toBe('—')
    expect(orDash(undefined)).toBe('—')
  })
})

describe('invoiceErrorMessage', () => {
  const apiError = (status) => Object.assign(new Error('x'), { status })

  test('says the order was not found for a 404', () => {
    expect(invoiceErrorMessage(apiError(404))).toMatch(/could not find this order/i)
  })

  test('asks the user to log in again after a 401', () => {
    expect(invoiceErrorMessage(apiError(401))).toMatch(/log in again/i)
  })

  test('uses a general message for other errors and network errors', () => {
    expect(invoiceErrorMessage(apiError(500))).toMatch(/could not be loaded/i)
    expect(invoiceErrorMessage(new TypeError('Failed to fetch'))).toMatch(/could not reach/i)
  })
})

describe('pdfFileName', () => {
  test('names the PDF after the invoice number', () => {
    expect(pdfFileName('INV-2026-000042')).toBe('INV-2026-000042.pdf')
  })

  test('falls back to "invoice.pdf" without a number', () => {
    expect(pdfFileName(undefined)).toBe('invoice.pdf')
  })
})

describe('saveFile', () => {
  test('downloads the file with the given name and frees the temporary URL', () => {
    vi.useFakeTimers()
    const clicked = []
    const fakeDocument = {
      createElement: () => ({ click() { clicked.push(this.download) }, remove() {} }),
      body: { appendChild: () => {} },
    }
    vi.stubGlobal('document', fakeDocument)
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:1'), revokeObjectURL: vi.fn() })

    saveFile(new Blob(['%PDF-']), 'INV-2026-000042.pdf')
    vi.runAllTimers()

    expect(clicked).toEqual(['INV-2026-000042.pdf'])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1')
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
})

describe('emailErrorMessage', () => {
  const apiError = (status) => Object.assign(new Error('x'), { status })

  test('suggests downloading the PDF when email is not set up (503)', () => {
    expect(emailErrorMessage(apiError(503))).toMatch(/download the PDF/i)
  })

  test('asks the user to wait when the invoice was just sent (429)', () => {
    expect(emailErrorMessage(apiError(429))).toMatch(/wait a minute/i)
  })

  test('explains a missing email address (400)', () => {
    expect(emailErrorMessage(apiError(400))).toMatch(/no email address/i)
  })

  test('uses a general message when sending fails and for network errors', () => {
    expect(emailErrorMessage(apiError(502))).toMatch(/could not be sent/i)
    expect(emailErrorMessage(new TypeError('Failed to fetch'))).toMatch(/could not reach/i)
  })
})
