import { describe, expect, test } from 'vitest'
import { canCancelOrder, refundLabel, returnInfo } from './orders.js'
import { chartScale, groupDays, istanbulDay, lastDays, niceMax, rangeProblem } from './reports.js'
import { checkChatFile, fileSizeLabel } from './chat.js'

const now = new Date('2026-12-11T12:00:00Z')
const order = (over = {}) => ({ id: 1, status: 'delivered', createdAt: '2026-12-01T10:00:00Z', ...over })
const item = (over = {}) => ({ orderItemId: 10, quantity: 2, unitPrice: 10, refunds: [], ...over })

describe('cancel and return (Madde 14, 16)', () => {
  test('only processing orders can be cancelled', () => {
    expect(canCancelOrder(order({ status: 'processing' }))).toBe(true)
    expect(canCancelOrder(order({ status: 'in_transit' }))).toBe(false)
    expect(canCancelOrder(null)).toBe(false)
  })

  test('a delivered line can be returned within 30 days', () => {
    expect(returnInfo(order(), item(), now)).toEqual({ canReturn: true, left: 2, daysLeft: 20, reason: '' })
  })

  test('not before delivery, not after 30 days, not when everything was already requested', () => {
    expect(returnInfo(order({ status: 'in_transit' }), item(), now).canReturn).toBe(false)
    const late = returnInfo(order({ createdAt: '2026-11-01T00:00:00Z' }), item(), now)
    expect(late).toMatchObject({ canReturn: false, reason: 'The 30-day return period has ended' })
    const done = returnInfo(order(), item({ refunds: [{ status: 'requested', quantity: 2 }] }), now)
    expect(done).toMatchObject({ canReturn: false, left: 0 })
  })

  test('a rejected return gives the pieces back', () => {
    expect(returnInfo(order(), item({ refunds: [{ status: 'rejected', quantity: 2 }] }), now).left).toBe(2)
  })

  test('refund labels', () => {
    expect(refundLabel('approved').label).toBe('Refunded')
    expect(refundLabel('odd').label).toBe('odd')
  })
})

describe('reports (Madde 11)', () => {
  test('days are Istanbul days', () => {
    expect(istanbulDay('2026-11-30T22:30:00Z')).toBe('2026-12-01')
    expect(lastDays(7, now)).toEqual({ from: '2026-12-05', to: '2026-12-11' })
  })

  test('range problems', () => {
    expect(rangeProblem('', '2026-12-01')).toBe('Choose both dates')
    expect(rangeProblem('2026-12-05', '2026-12-01')).toMatch(/end date/)
    expect(rangeProblem('2026-12-01', '2026-12-01')).toBe('')
  })

  test('the axis top is a round number', () => {
    expect(niceMax(0)).toBe(10)
    expect(niceMax(73)).toBe(100)
    expect(niceMax(180)).toBe(200)
    expect(niceMax(2300)).toBe(2500)
  })

  test('a loss day makes room below zero', () => {
    expect(chartScale([{ revenue: 80, cost: 30, profit: 50 }, { revenue: -10, cost: -3, profit: -7 }])).toEqual({ top: 100, bottom: -10 })
  })

  test('long ranges are grouped so the bars stay readable', () => {
    const days = Array.from({ length: 90 }, (_, i) => ({ date: `2026-01-${String(i).padStart(2, '0')}`, revenue: 1.1, cost: 0.5, profit: 0.6 }))
    const groups = groupDays(days, 45)
    expect(groups).toHaveLength(45)
    expect(groups[0]).toMatchObject({ revenue: 2.2, cost: 1, profit: 1.2 })
  })
})

describe('chat files (Madde 13)', () => {
  test('allowed types and sizes', () => {
    expect(checkChatFile({ type: 'application/pdf', size: 1000 })).toBe('')
    expect(checkChatFile({ type: 'video/mp4', size: 5 * 1024 * 1024 })).toBe('')
    expect(checkChatFile({ type: 'text/html', size: 10 })).toMatch(/Only PDFs/)
    expect(checkChatFile({ type: 'image/png', size: 11 * 1024 * 1024 })).toMatch(/10 MB/)
    expect(checkChatFile({ type: 'image/png', size: 0 })).toMatch(/empty/)
  })

  test('readable sizes', () => {
    expect(fileSizeLabel(532)).toBe('532 B')
    expect(fileSizeLabel(20480)).toBe('20 KB')
    expect(fileSizeLabel(3500000)).toBe('3.3 MB')
    expect(fileSizeLabel(null)).toBe('')
  })
})
