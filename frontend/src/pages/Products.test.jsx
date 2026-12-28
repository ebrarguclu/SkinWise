// Shop page: "Only for my skin" filter from the skin quiz (Sprint 5)
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'
import Products from './Products.jsx'
import { useProducts } from '../hooks/useProducts.js'
import { useCategories } from '../hooks/useCategories.js'

vi.mock('../hooks/useProducts.js', () => ({ useProducts: vi.fn() }))
vi.mock('../hooks/useCategories.js', () => ({ useCategories: vi.fn() }))
vi.mock('../components/ProductCard.jsx', () => ({
  default: ({ product }) => <article data-testid="product">{product.name}</article>,
}))

const items = [
  { id: 1, name: 'Oil-free gel', skin: 'Oily' },
  { id: 2, name: 'Rich cream', skin: 'Dry' },
  { id: 3, name: 'Gentle cleanser', skin: 'All' },
]
const names = () => screen.getAllByTestId('product').map((n) => n.textContent)
const renderShop = (at = '/products') => render(<MemoryRouter initialEntries={[at]} future={routerFuture}><Products /></MemoryRouter>)
const saveSkin = (type) => localStorage.setItem('sw_skin_profile', JSON.stringify({ type, sensitive: false, concern: 'acne' }))

beforeEach(() => {
  localStorage.clear()
  useCategories.mockReturnValue({ categories: [], loading: false, error: null })
  useProducts.mockReturnValue({ products: items, loading: false, error: null })
})

describe('Products page skin filter', () => {
  test('there is no skin filter before the quiz, even with the link flag', () => {
    renderShop('/products?forme=1')
    expect(screen.queryByRole('button', { name: /Only for my skin/ })).toBeNull()
    expect(names()).toHaveLength(3)
  })

  test('the filter shows only products for her skin and can be turned off', () => {
    saveSkin('Oily')
    renderShop()
    const toggle = screen.getByRole('button', { name: 'Only for my skin (oily)' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(names()).toEqual(['Oil-free gel', 'Gentle cleanser'])
    fireEvent.click(toggle)
    expect(names()).toHaveLength(3)
  })

  test('the home page link opens the list already filtered', () => {
    saveSkin('Dry')
    renderShop('/products?forme=1')
    expect(names()).toEqual(['Rich cream', 'Gentle cleanser'])
  })

  test('screen readers hear how many products suit her skin', () => {
    saveSkin('Oily')
    renderShop('/products?forme=1')
    expect(screen.getByRole('status')).toHaveTextContent('2 products for your skin')
  })

  test('explains when nothing in the list suits her skin', () => {
    saveSkin('Normal')
    useProducts.mockReturnValue({ products: [items[0], items[1]], loading: false, error: null })
    renderShop('/products?forme=1&category=x')
    expect(screen.getByText('No products for your skin here')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Show all of them' })).toHaveAttribute('href', '/products?category=x')
  })
})
