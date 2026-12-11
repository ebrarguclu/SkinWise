import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const auth = vi.hoisted(() => ({ value: null }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth.value }))
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => toast }))

import Profile from './Profile.jsx'

beforeEach(() => {
  toast.success.mockReset()
  auth.value = {
    user: { id: 'u1', name: 'Ayse Yilmaz', email: 'ayse@example.test', address: '', taxId: '' },
    updateProfile: vi.fn(async (changes) => changes),
  }
})

describe('Profile (Madde 14)', () => {
  test('shows name, email and home address', () => {
    auth.value.user.address = 'Tuzla, Istanbul'
    render(<Profile />)
    expect(screen.getByText('Ayse Yilmaz')).toBeInTheDocument()
    expect(screen.getByText('ayse@example.test')).toBeInTheDocument()
    expect(screen.getByText('Tuzla, Istanbul')).toBeInTheDocument()
  })

  test('asks for the address and tax ID when they are missing', () => {
    render(<Profile />)
    expect(screen.getAllByText('Not added yet')).toHaveLength(2)
  })

  test('saves the home address and tax ID', async () => {
    render(<Profile />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
    fireEvent.change(screen.getByLabelText('Home address'), { target: { value: ' Kadikoy ' } })
    fireEvent.change(screen.getByLabelText(/Tax ID/), { target: { value: '123 4567 890' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(auth.value.updateProfile).toHaveBeenCalledWith({ name: 'Ayse Yilmaz', taxId: '1234567890', address: 'Kadikoy' }))
    expect(toast.success).toHaveBeenCalledWith('Profile saved')
  })

  test('a wrong tax ID is not sent', () => {
    render(<Profile />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
    fireEvent.change(screen.getByLabelText(/Tax ID/), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Tax ID must be 10 or 11 digits')
    expect(auth.value.updateProfile).not.toHaveBeenCalled()
  })
})
