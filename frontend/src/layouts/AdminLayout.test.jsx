// @vitest-environment jsdom
// Manager panel frame: role-based menu and the phone menu (Sprint 5, manager pages on mobile)
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'

const auth = vi.hoisted(() => ({ value: { user: null } }))
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth.value }))

import AdminLayout from './AdminLayout.jsx'

function renderAs(role, path = '/admin') {
  auth.value = { user: { id: 'u1', name: 'Test', role } }
  const { container } = render(
    <MemoryRouter initialEntries={[path]} future={routerFuture}>
      <Routes>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<p>Overview page</p>} />
          <Route path="*" element={<p>Other page</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  return container
}

const menu = (container) => container.querySelector('.admin-side')

afterEach(cleanup)

describe('AdminLayout', () => {
  test('a product manager sees only her own screens', () => {
    renderAs('product_manager')
    expect(screen.getByRole('link', { name: /Products & Stock/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Deliveries/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Prices & Discounts/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /Live Chat/ })).toBeNull()
  })

  test('a sales manager sees prices, refunds and reports, not stock', () => {
    renderAs('sales_manager')
    expect(screen.getByRole('link', { name: /Prices & Discounts/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Revenue & Profit/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Products & Stock/ })).toBeNull()
  })

  test('a support agent sees only live chat, without the overview', () => {
    renderAs('support_agent')
    expect(screen.getByRole('link', { name: /Live Chat/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Overview/ })).toBeNull()
  })

  test('the phone menu starts closed and the menu button opens it', () => {
    const container = renderAs('product_manager')
    expect(menu(container).classList.contains('open')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    expect(menu(container).classList.contains('open')).toBe(true)
  })

  test('choosing a page closes the phone menu', () => {
    const container = renderAs('product_manager')
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    fireEvent.click(screen.getByRole('link', { name: /Deliveries/ }))
    expect(menu(container).classList.contains('open')).toBe(false)
    expect(screen.getByText('Other page')).toBeTruthy()
  })

  test('tapping outside the open menu closes it', () => {
    const container = renderAs('product_manager')
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    fireEvent.click(container.querySelector('.admin-backdrop'))
    expect(menu(container).classList.contains('open')).toBe(false)
    expect(container.querySelector('.admin-backdrop')).toBeNull()
  })

  test('the page content is shown next to the menu', () => {
    renderAs('product_manager')
    expect(screen.getByText('Overview page')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Back to store/ })).toBeTruthy()
  })
})
