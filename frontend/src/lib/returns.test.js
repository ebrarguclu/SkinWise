// Edge cases of the Return button (Madde 16, DP-84). The rules match the backend:
// delivered, within 30 days of purchase, and not more pieces than are left.
import { describe, expect, test } from 'vitest'
import { returnInfo } from './orders.js'

const DAY = 24 * 60 * 60 * 1000
const bought = new Date('2026-12-01T10:00:00Z')
const after = (ms) => new Date(bought.getTime() + ms)
const order = (over = {}) => ({ id: 1, status: 'delivered', createdAt: bought.toISOString(), ...over })
const item = (over = {}) => ({ orderItemId: 10, quantity: 2, unitPrice: 10, refunds: [], ...over })

describe('returnInfo edge cases (DP-84)', () => {
  test('still possible on the last day, with 1 day left', () => {
    expect(returnInfo(order(), item(), after(30 * DAY - 60 * 1000))).toMatchObject({ canReturn: true, daysLeft: 1 })
  })

  test('not possible one minute after the 30 days', () => {
    expect(returnInfo(order(), item(), after(30 * DAY + 60 * 1000)))
      .toMatchObject({ canReturn: false, daysLeft: 0, reason: 'The 30-day return period has ended' })
  })

  test('no Return button when the order date cannot be read (bug fix)', () => {
    expect(returnInfo(order({ createdAt: 'not a date' }), item(), after(DAY)).canReturn).toBe(false)
    expect(returnInfo(order({ createdAt: undefined }), item(), after(DAY)).canReturn).toBe(false)
  })

  test('cancelled and processing orders cannot be returned', () => {
    expect(returnInfo(order({ status: 'cancelled' }), item(), after(DAY)).canReturn).toBe(false)
    expect(returnInfo(order({ status: 'processing' }), item(), after(DAY)).canReturn).toBe(false)
  })

  test('approved returns count, so only the rest can be returned', () => {
    const info = returnInfo(order(), item({ quantity: 3, refunds: [{ status: 'approved', quantity: 2 }] }), after(DAY))
    expect(info).toMatchObject({ canReturn: true, left: 1 })
  })

  test('a line without an id (older orders) has no Return button', () => {
    expect(returnInfo(order(), item({ orderItemId: undefined }), after(DAY)).canReturn).toBe(false)
  })
})
