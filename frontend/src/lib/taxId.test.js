// Unit tests for the tax ID field on the checkout page.
import { describe, expect, test } from 'vitest'
import { formatTaxId, validateTaxId } from './taxId.js'

describe('formatTaxId', () => {
  test('keeps only digits and stops at 11', () => {
    expect(formatTaxId('12a34 567-890123')).toBe('12345678901')
  })
})

describe('validateTaxId', () => {
  test('10 digits (tax number) and 11 digits (T.C. ID) are fine', () => {
    expect(validateTaxId('1234567890')).toBeNull()
    expect(validateTaxId('12345678901')).toBeNull()
  })
  test('empty tax ID asks for it', () => {
    expect(validateTaxId('')).toBe('Enter your tax ID')
  })
  test('too short, too long or with letters is refused', () => {
    expect(validateTaxId('123456789')).toBe('Tax ID must be 10 or 11 digits')
    expect(validateTaxId('123456789012')).toBe('Tax ID must be 10 or 11 digits')
    expect(validateTaxId('12345abcde')).toBe('Tax ID must be 10 or 11 digits')
  })
})
