import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'

const auth = vi.hoisted(() => ({ value: null }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth.value }))
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => toast }))

import Register from './Register.jsx'

const draw = () => render(<MemoryRouter future={routerFuture}><Register /></MemoryRouter>)
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  toast.success.mockReset()
  toast.error.mockReset()
  auth.value = { user: null, register: vi.fn(async () => true) }
})

describe('Register (Madde 14)', () => {
  test('name, email and password are enough; no email confirmation step', async () => {
    draw()
    fill('Full name', 'Ada Lovelace')
    fill('Email', 'ada@example.test')
    fill('Password', 'test-pass-1')
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    await waitFor(() => expect(auth.value.register).toHaveBeenCalledWith({ name: 'Ada Lovelace', email: 'ada@example.test', password: 'test-pass-1' }))
    expect(toast.success).toHaveBeenCalledWith('Account created')
  })

  test('sends the optional home address and tax ID', async () => {
    draw()
    fill('Full name', 'Ada')
    fill('Email', 'ada@example.test')
    fill('Password', 'test-pass-1')
    fill(/Home address/, ' Tuzla, Istanbul ')
    fill(/Tax ID/, '123 456 7890')
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    await waitFor(() => expect(auth.value.register).toHaveBeenCalledWith({
      name: 'Ada', email: 'ada@example.test', password: 'test-pass-1', taxId: '1234567890', address: 'Tuzla, Istanbul',
    }))
  })

  test('a wrong tax ID is not sent', () => {
    draw()
    fill('Full name', 'Ada')
    fill('Email', 'ada@example.test')
    fill('Password', 'test-pass-1')
    fill(/Tax ID/, '12')
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(toast.error).toHaveBeenCalledWith('Tax ID must be 10 or 11 digits')
    expect(auth.value.register).not.toHaveBeenCalled()
  })
})
