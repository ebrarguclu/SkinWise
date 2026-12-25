// @vitest-environment jsdom
// Accessibility rules found with the Sprint 5 audit: no skipped heading levels and a main landmark.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'

const auth = vi.hoisted(() => ({ value: { user: null } }))
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth.value }))

import EmptyState from './EmptyState.jsx'
import Footer from './Footer.jsx'
import AdminLayout from '../layouts/AdminLayout.jsx'

const inRouter = (ui) => render(<MemoryRouter future={routerFuture}>{ui}</MemoryRouter>)

afterEach(cleanup)

describe('accessibility (Sprint 5 audit)', () => {
  test('an empty state title is an h2, right under the page h1', () => {
    inRouter(<EmptyState title="Your cart is empty" />)
    expect(screen.getByRole('heading', { level: 2, name: 'Your cart is empty' })).toBeTruthy()
  })

  test('footer column titles are h2, not h4', () => {
    auth.value = { user: null }
    inRouter(<Footer />)
    expect(screen.getByRole('heading', { level: 2, name: 'Shop' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Account' })).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 4 })).toBeNull()
  })

  test('the footer management title is an h2 too for staff', () => {
    auth.value = { user: { id: 'u1', role: 'sales_manager' } }
    inRouter(<Footer />)
    expect(screen.getByRole('heading', { level: 2, name: 'Management' })).toBeTruthy()
  })

  test('manager pages put their content in a main landmark', () => {
    auth.value = { user: { id: 'u1', name: 'Test', role: 'product_manager' } }
    render(
      <MemoryRouter initialEntries={['/admin']} future={routerFuture}>
        <Routes>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<h1>Overview</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    const main = screen.getByRole('main')
    expect(main.textContent).toContain('Overview')
  })
})
