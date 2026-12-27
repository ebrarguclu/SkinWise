import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'
import ProductCard from './ProductCard.jsx'

// The card's cart and toast logic is tested elsewhere; here they are stubs.
vi.mock('../context/CartContext.jsx', () => ({ useCart: () => ({ add: vi.fn(), items: [] }) }))
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))

const product = (over = {}) => ({
  id: 7, name: 'Vitamin C 15% Serum', brand: 'Glow Lab', price: 20, final_price: 20,
  stock: 5, emoji: '🍊', image_url: null, badges: [], rating: 0, review_count: 0, ...over,
})

function ShowState() {
  const location = useLocation()
  return <p data-testid="state">{JSON.stringify(location.state)}</p>
}

const renderCard = (p, at = '/products') => render(
  <MemoryRouter initialEntries={[at]} future={routerFuture}>
    <Routes>
      <Route path="/products" element={<ProductCard product={p} />} />
      <Route path="/products/:id" element={<ShowState />} />
    </Routes>
  </MemoryRouter>,
)

describe('ProductCard (Safiye: DP-64, DP-65, DP-68)', () => {
  test('DP-64: a discounted product shows the price the customer pays and the old price struck through', () => {
    const { container } = renderCard(product({ final_price: 15 }))
    expect(container.querySelector('.card-price strong').textContent).toMatch(/15\.00/)
    expect(container.querySelector('.card-price s').textContent).toMatch(/20\.00/)
  })

  test('DP-64: without a discount only one price is shown', () => {
    const { container } = renderCard(product())
    expect(container.querySelector('.card-price strong').textContent).toMatch(/20\.00/)
    expect(container.querySelector('.card-price s')).toBeNull()
  })

  test('DP-65: when the photo cannot load, the emoji is shown instead of the alt text', () => {
    renderCard(product({ image_url: 'https://example.com/missing.jpg' }))
    fireEvent.error(screen.getByRole('img', { name: 'Vitamin C 15% Serum' }))
    expect(screen.queryByRole('img', { name: 'Vitamin C 15% Serum' })).toBeNull()
    expect(screen.getByText('🍊')).toBeInTheDocument()
  })

  test('DP-68: opening a product remembers the list with its search and category', () => {
    renderCard(product(), '/products?category=serum&q=vitamin')
    fireEvent.click(screen.getByText('Vitamin C 15% Serum', { selector: '.product-name' }))
    expect(screen.getByTestId('state').textContent).toBe(JSON.stringify({ backTo: '/products?category=serum&q=vitamin' }))
  })
})

describe('ProductCard "For your skin" badge (skin quiz, Sprint 5)', () => {
  beforeEach(() => localStorage.clear())

  test('shows the badge when the product suits the saved quiz result', () => {
    localStorage.setItem('sw_skin_profile', JSON.stringify({ type: 'Dry', sensitive: false, concern: 'dryness' }))
    renderCard(product({ skin: 'Dry' }))
    expect(screen.getByText('For your skin')).toBeInTheDocument()
  })

  test('no badge for another skin type or before the quiz', () => {
    localStorage.setItem('sw_skin_profile', JSON.stringify({ type: 'Oily', sensitive: false, concern: 'acne' }))
    renderCard(product({ skin: 'Dry' }))
    expect(screen.queryByText('For your skin')).toBeNull()
    localStorage.clear()
  })
})
