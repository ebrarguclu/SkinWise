import { describe, expect, test } from 'vitest'
import { customerPrice, priceInfo } from './price.js'

// Jira DP-64 (Safiye): cards and the guest cart show the price the customer pays.
describe('priceInfo / customerPrice', () => {
  test('discounted product: final_price is the price, the normal price is struck through', () => {
    expect(priceInfo({ price: 20, final_price: 15 })).toEqual({ price: 20, finalPrice: 15, discounted: true })
    expect(customerPrice({ price: 20, final_price: 15 })).toBe(15)
  })

  test('no discount: the normal price, nothing struck through', () => {
    expect(priceInfo({ price: 20, final_price: 20 })).toEqual({ price: 20, finalPrice: 20, discounted: false })
  })

  test('prices that arrive as text from the API are numbers', () => {
    expect(priceInfo({ price: '17.99', final_price: '14.39' })).toEqual({ price: 17.99, finalPrice: 14.39, discounted: true })
  })

  test('no final_price (old data): the normal price is used', () => {
    expect(customerPrice({ price: 9.99 })).toBe(9.99)
    expect(customerPrice({ price: 9.99, final_price: null })).toBe(9.99)
  })

  test('a final_price higher than the price is not a discount', () => {
    expect(priceInfo({ price: 10, final_price: 12 })).toMatchObject({ finalPrice: 10, discounted: false })
  })
})
