// Empty report check (DP-141)
import { describe, expect, test } from 'vitest'
import { hasSales } from './reports.js'

describe('hasSales', () => {
  test('false for no days or only zero days', () => {
    expect(hasSales([])).toBe(false)
    expect(hasSales(undefined)).toBe(false)
    expect(hasSales([{ revenue: 0, cost: 0, profit: 0 }, { revenue: '0', cost: '0.00', profit: 0 }])).toBe(false)
  })

  test('true when any day has revenue, cost or a loss', () => {
    expect(hasSales([{ revenue: 0, cost: 0, profit: 0 }, { revenue: 120, cost: 60, profit: 60 }])).toBe(true)
    expect(hasSales([{ revenue: 0, cost: 15, profit: -15 }])).toBe(true)
  })
})
