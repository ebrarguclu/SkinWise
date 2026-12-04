import { describe, expect, test } from 'vitest'
import { backToShopPath, shopLinkState } from './backToShop.js'

// Jira DP-68 (Safiye): "Back to shop" keeps the search and the category.
describe('back to shop', () => {
  test('a card remembers the list with its search, category and sort', () => {
    expect(shopLinkState({ pathname: '/products', search: '?category=serum&q=vitamin&sort=popular' }))
      .toEqual({ backTo: '/products?category=serum&q=vitamin&sort=popular' })
  })

  test('the product page goes back to that list', () => {
    expect(backToShopPath({ backTo: '/products?q=rice' })).toBe('/products?q=rice')
    expect(backToShopPath({ backTo: '/' })).toBe('/')
  })

  test('opened directly (no state): all products', () => {
    expect(backToShopPath(null)).toBe('/products')
    expect(backToShopPath(undefined)).toBe('/products')
    expect(backToShopPath({})).toBe('/products')
  })

  test('never leaves the site', () => {
    expect(backToShopPath({ backTo: '//evil.example' })).toBe('/products')
    expect(backToShopPath({ backTo: 'https://evil.example' })).toBe('/products')
    expect(backToShopPath({ backTo: 42 })).toBe('/products')
  })
})
