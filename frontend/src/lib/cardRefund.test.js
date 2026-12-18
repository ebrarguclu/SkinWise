// Unit tests for the card refund messages (Jira DP-82).
import { describe, expect, test } from 'vitest'
import { approveMessage, cancelMessage } from './cardRefund.js'

describe('cancelMessage', () => {
  test('says how much went back to which card', () => {
    expect(cancelMessage(50, 40, { refunded: true, amount: 40, cardLast4: '4242' })).toEqual({
      type: 'success',
      text: 'Order #50 cancelled. $40.00 was refunded to your card ending in 4242. We emailed you the details.',
    })
  })
  test('without a card refund it still confirms the cancel', () => {
    expect(cancelMessage(50, 40, { refunded: false, reason: 'No card payment was found for this order.' }))
      .toEqual({ type: 'info', text: 'Order #50 cancelled. $40.00 will be refunded to your card.' })
    expect(cancelMessage(50, 40, undefined).type).toBe('info')
  })
})

describe('approveMessage', () => {
  const refund = (cardRefund) => ({ refundAmount: 20, customer: 'Ayse', cardRefund })
  test('paid back to the card', () => {
    expect(approveMessage(refund({ refunded: true, amount: 20, cardLast4: '4242' })).text)
      .toBe('Refund of $20.00 paid back to the card ending in 4242. Ayse is being emailed.')
  })
  test('the bank refused: the manager sees the reason', () => {
    expect(approveMessage(refund({ refunded: false, reason: 'The refund is more than what is left of the payment.' })))
      .toEqual({ type: 'error', text: 'Return approved, but the card refund failed: The refund is more than what is left of the payment.' })
  })
  test('an older answer without cardRefund keeps the old message', () => {
    expect(approveMessage(refund(undefined))).toEqual({ type: 'success', text: 'Refund of $20.00 approved. Ayse is being emailed.' })
  })
})
