import { describe, expect, test } from 'vitest'
import { isStaff, STAFF_ROLES } from './roles.js'

describe('isStaff', () => {
  test('guests are not staff', () => {
    expect(isStaff(null)).toBe(false)
    expect(isStaff(undefined)).toBe(false)
  })

  test('customers are not staff', () => {
    expect(isStaff({ role: 'customer' })).toBe(false)
  })

  test('managers and support agents are staff', () => {
    for (const role of STAFF_ROLES) expect(isStaff({ role })).toBe(true)
  })

  test('an unknown or missing role is not staff', () => {
    expect(isStaff({ role: 'admin' })).toBe(false)
    expect(isStaff({})).toBe(false)
  })
})
