import { describe, expect, test } from 'vitest'
import { discountLabel } from './discount.js'

// Jira DP-88: the discount rate shown next to the prices on the product page.
describe('discountLabel', () => {
  test('a whole rate is shown with a hyphen and a percent sign', () => {
    expect(discountLabel(20)).toBe('-20%')
    expect(discountLabel(5)).toBe('-5%')
  })

  test('trailing zeros are dropped: 20.00 is -20%, 12.50 is -12.5%', () => {
    expect(discountLabel(20.0)).toBe('-20%')
    expect(discountLabel('20.00')).toBe('-20%')
    expect(discountLabel(12.5)).toBe('-12.5%')
    expect(discountLabel('12.50')).toBe('-12.5%')
  })

  test('up to two decimals are kept', () => {
    expect(discountLabel(33.33)).toBe('-33.33%')
    expect(discountLabel(0.01)).toBe('-0.01%')
    expect(discountLabel(99.99)).toBe('-99.99%')
  })

  test('more than two decimals are rounded to two', () => {
    expect(discountLabel(12.345)).toBe('-12.35%')
    expect(discountLabel(20.001)).toBe('-20%')
  })

  test('a rate that rounds to 0 or to 100 shows nothing', () => {
    expect(discountLabel(0.004)).toBeNull()
    expect(discountLabel(99.996)).toBeNull()
  })

  test.each([
    [0], ['0'], ['0.00'], [-5], [-0.01], [100], [100.5], [250],
    [null], [undefined], [''], ['  '], ['abc'], [NaN], [Infinity], [true], [[20]], [{}],
  ])('%j shows nothing', (rate) => {
    expect(discountLabel(rate)).toBeNull()
  })
})
