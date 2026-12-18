import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'
import { useAuth } from '../context/AuthContext.jsx'
import Footer from './Footer.jsx'

// The footer only reads the logged-in user; each test sets who that is (DP-106).
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: vi.fn() }))

const renderFooter = () => render(<MemoryRouter future={routerFuture}><Footer /></MemoryRouter>)
const loginAs = (user) => useAuth.mockReturnValue({ user })

describe('Footer', () => {
  beforeEach(() => useAuth.mockReset())

  test('guests do not see the admin panel link, but see Log in', () => {
    loginAs(null)
    renderFooter()
    expect(screen.queryByRole('link', { name: 'Admin panel' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login')
  })

  test('customers do not see the admin panel link or Log in', () => {
    loginAs({ id: 'u1', role: 'customer' })
    renderFooter()
    expect(screen.queryByRole('link', { name: 'Admin panel' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument()
  })

  test.each(['product_manager', 'sales_manager', 'support_agent'])('%s sees the admin panel link', (role) => {
    loginAs({ id: 'u2', role })
    renderFooter()
    expect(screen.getByRole('link', { name: 'Admin panel' })).toHaveAttribute('href', '/admin')
  })
})
