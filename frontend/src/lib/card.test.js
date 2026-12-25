// Unit tests for the checkout card form rules.
import { describe, expect, test } from 'vitest'
import {
  cardBrand, formatCardNumber, formatCvc, formatExpiry, paymentErrorMessage, previewNumber, validateCard,
} from './card.js'

const NOW = new Date('2026-12-03T12:00:00')
const card = (over) => ({ name: 'Ebrar Guclu', number: '4242 4242 4242 4242', expiry: '12/28', cvc: '123', ...over })

describe('formatting while typing', () => {
  test('card number is grouped by 4 and stops at 16 digits', () => {
    expect(formatCardNumber('42424242424242429999')).toBe('4242 4242 4242 4242')
    expect(formatCardNumber('4242ab42')).toBe('4242 42')
  })
  test('expiry gets a slash after the month', () => {
    expect(formatExpiry('1')).toBe('1')
    expect(formatExpiry('122')).toBe('12/2')
    expect(formatExpiry('12/289')).toBe('12/28')
  })
  test('CVV keeps only 3 digits', () => {
    expect(formatCvc('12a34')).toBe('123')
  })
})

describe('validateCard', () => {
  test('a correct card has no errors', () => {
    expect(validateCard(card(), NOW)).toEqual({})
  })
  test('card number must have 16 digits', () => {
    expect(validateCard(card({ number: '4242 4242' }), NOW).number).toBe('Card number must have 16 digits')
  })
  test('expiry must be MM/YY with a real month', () => {
    expect(validateCard(card({ expiry: '13/28' }), NOW).expiry).toBe('Use the format MM/YY')
    expect(validateCard(card({ expiry: '1228' }), NOW).expiry).toBe('Use the format MM/YY')
  })
  test('expired card is refused, but the expiry month itself is still fine', () => {
    expect(validateCard(card({ expiry: '11/26' }), NOW).expiry).toBe('This card has expired')
    expect(validateCard(card({ expiry: '12/26' }), NOW)).toEqual({})
  })
  test('CVV must have 3 digits and the name is required', () => {
    const errors = validateCard(card({ cvc: '12', name: '' }), NOW)
    expect(errors.cvc).toBe('CVV must have 3 digits')
    expect(errors.name).toBe('Enter the name on the card')
  })
  test('an empty form reports all four fields', () => {
    expect(Object.keys(validateCard({}, NOW)).sort()).toEqual(['cvc', 'expiry', 'name', 'number'])
  })
})

describe('paymentErrorMessage', () => {
  test('a declined payment shows the reason from the bank', () => {
    expect(paymentErrorMessage({ status: 402, data: { reason: 'Insufficient funds on this card.' } }))
      .toBe('Insufficient funds on this card.')
  })
  test('not enough stock asks to update the cart', () => {
    expect(paymentErrorMessage({ status: 409, message: 'Only 1 of "Toner" left in stock.' }))
      .toBe('Only 1 of "Toner" left in stock. Please update your cart.')
  })
  test('a payment already running in another tab is not told to update the cart', () => {
    const message = 'Your payment is already being processed. Please wait for it to finish and check My Orders before trying again.'
    expect(paymentErrorMessage({ status: 409, message, data: { reason: 'payment_in_progress' } })).toBe(message)
  })
  test('anything else gives a general message', () => {
    expect(paymentErrorMessage(new Error('Failed to fetch'))).toBe('The payment could not be completed. Please try again.')
  })
})

describe('cardBrand (shown on the card preview)', () => {
  test('Visa starts with 4', () => {
    expect(cardBrand('4242 4242 4242 4242')).toBe('visa')
  })
  test('Mastercard starts with 51-55 or 2221-2720', () => {
    expect(cardBrand('5555 5555')).toBe('mastercard')
    expect(cardBrand('2221 00')).toBe('mastercard')
    expect(cardBrand('2721 00')).toBeNull()
  })
  test('Troy starts with 9792', () => {
    expect(cardBrand('9792 1234')).toBe('troy')
  })
  test('unknown or empty number has no brand', () => {
    expect(cardBrand('')).toBeNull()
    expect(cardBrand('1234')).toBeNull()
  })
})

describe('previewNumber (card preview while typing)', () => {
  test('typed digits are shown and the rest are dots, in groups of 4', () => {
    expect(previewNumber('4242 42')).toBe('4242 42•• •••• ••••')
  })
  test('an empty field shows only dots', () => {
    expect(previewNumber('')).toBe('•••• •••• •••• ••••')
  })
  test('a full number is shown as typed', () => {
    expect(previewNumber('4242424242424242')).toBe('4242 4242 4242 4242')
  })
})
