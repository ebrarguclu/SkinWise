import { describe, expect, test } from 'vitest'
import { invoiceErrorMessage, orDash } from './invoice.js'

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
