import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'
import ProductDetail from './ProductDetail.jsx'
import { fetchProduct } from '../api/products.js'

// The page is tested for what it shows; the product API, cart, toasts and the
// review / wishlist parts (tested elsewhere) are stubs.
vi.mock('../api/products.js', () => ({ fetchProduct: vi.fn() }))
vi.mock('../context/CartContext.jsx', () => ({ useCart: () => ({ add: vi.fn(), items: [] }) }))
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))
vi.mock('../components/ReviewList.jsx', () => ({ default: () => null }))
vi.mock('../components/ReviewForm.jsx', () => ({ default: () => null }))
vi.mock('../components/WishlistButton.jsx', () => ({ default: () => null }))

const product = (over = {}) => ({
  id: 7, name: 'Niacinamide Serum', brand: 'PureLab', category_name: 'Serums', description: 'A light serum.',
  model: 'NS10', serial_number: 'S-7', warranty_status: 'None', distributor: 'PureLab Europe',
  price: 20, final_price: 16, discount_rate: 20, stock: 5, emoji: '✨', image_url: null,
  badges: [], skin: 'Oily', rating: 0, review_count: 0, ...over,
})

// Draws the page for a product and waits until it is loaded.
async function showPage(over) {
  fetchProduct.mockResolvedValue(product(over))
  const view = render(
    <MemoryRouter initialEntries={['/products/7']} future={routerFuture}>
      <Routes><Route path="/products/:id" element={<ProductDetail />} /></Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { name: 'Niacinamide Serum' })
  return view.container
}

const priceLine = (container) => container.querySelector('p.price')
const badge = (container) => container.querySelector('.pd-discount-badge')

beforeEach(() => fetchProduct.mockReset())

describe('ProductDetail: discount badge (DP-88)', () => {
  test('a discounted product shows the new price, the old price struck through and the rate', async () => {
    const container = await showPage()

    expect(priceLine(container).firstChild.textContent).toContain('$16.00')
    expect(priceLine(container).querySelector('s').textContent).toBe('$20.00')
    expect(badge(container).textContent).toBe('-20%')
    expect(priceLine(container).contains(badge(container))).toBe(true)
  })

  test('a product without a discount looks as before: one price, no old price, no badge', async () => {
    const container = await showPage({ final_price: 20, discount_rate: 0 })

    expect(priceLine(container).textContent).toBe('$20.00')
    expect(priceLine(container).querySelector('s')).toBeNull()
    expect(badge(container)).toBeNull()
  })

  test.each([[undefined], [null]])('a lower price with discount_rate %s shows both prices but no badge', async (rate) => {
    const container = await showPage({ discount_rate: rate })

    expect(priceLine(container).firstChild.textContent).toContain('$16.00')
    expect(priceLine(container).querySelector('s').textContent).toBe('$20.00')
    expect(badge(container)).toBeNull()
  })

  test('a decimal rate keeps its decimals: 12.5 is -12.5%', async () => {
    const container = await showPage({ price: 20, final_price: 17.5, discount_rate: 12.5 })
    expect(badge(container).textContent).toBe('-12.5%')
  })

  test('a rate that arrives as text, "20.00", is shown as -20%', async () => {
    const container = await showPage({ discount_rate: '20.00' })
    expect(badge(container).textContent).toBe('-20%')
  })

  test('a rate above 0 but a price that is not lower shows no old price and no badge', async () => {
    const container = await showPage({ price: 20, final_price: 20, discount_rate: 5 })

    expect(priceLine(container).textContent).toBe('$20.00')
    expect(priceLine(container).querySelector('s')).toBeNull()
    expect(badge(container)).toBeNull()
  })

  test('a rate but no final_price shows the normal price and no badge', async () => {
    const container = await showPage({ final_price: null, discount_rate: 20 })

    expect(priceLine(container).textContent).toBe('$20.00')
    expect(badge(container)).toBeNull()
  })

  test.each([[0], ['0'], [-5], [100], [NaN], ['abc']])(
    'a lower price with the unusable rate %j shows no badge',
    async (rate) => {
      const container = await showPage({ discount_rate: rate })

      expect(priceLine(container).querySelector('s').textContent).toBe('$20.00')
      expect(badge(container)).toBeNull()
    },
  );

  test.each([[undefined], [null]])('a product with skin %s and no badges still shows the page', async (skin) => {
    const container = await showPage({ skin, badges: undefined })

    expect(screen.queryByText(/Suitable for/)).toBeNull()
    expect(badge(container).textContent).toBe('-20%')
  })

  test('the skin type is still shown when there is one', async () => {
    await showPage({ skin: 'Oily' })
    expect(screen.getByText('· Suitable for oily skin')).toBeInTheDocument()
  })
})

describe('ProductDetail: loading and error states (DP-141)', () => {
  const renderPage = () => render(
    <MemoryRouter initialEntries={['/products/7']} future={routerFuture}>
      <Routes><Route path="/products/:id" element={<ProductDetail />} /></Routes>
    </MemoryRouter>,
  )

  test('shows the shared spinner while the product loads', async () => {
    let finish
    fetchProduct.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading product…')
    finish(product())
    expect(await screen.findByRole('heading', { name: 'Niacinamide Serum' })).toBeInTheDocument()
  })

  test('a failed load shows an error with "Try again" that loads the product again', async () => {
    fetchProduct.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(product())
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Product could not be loaded')
    expect(screen.getByRole('link', { name: /Back to shop/ })).toHaveAttribute('href', '/products')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Niacinamide Serum' })).toBeInTheDocument()
    expect(fetchProduct).toHaveBeenCalledTimes(2)
  })
})
