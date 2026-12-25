import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('../../context/ToastContext.jsx', () => ({ useToast: () => toast }))
vi.mock('../../api/adminCatalog.js', () => ({
  fetchAdminProducts: vi.fn(), createProduct: vi.fn(), updateProduct: vi.fn(), removeProduct: vi.fn(), changeStock: vi.fn(),
  fetchAdminCategories: vi.fn(), createCategory: vi.fn(), removeCategory: vi.fn(),
}))

import AdminProducts from './AdminProducts.jsx'
import * as api from '../../api/adminCatalog.js'

const product = (over = {}) => ({
  id: 1, categoryId: 1, category: 'Serums', name: 'Niacinamide Serum', brand: 'PureLab', model: '30 ml', serialNumber: 'S-1',
  description: 'Light serum.', price: 20, cost: null, discountRate: 0, stock: 12, warrantyStatus: 'w', distributor: 'PureLab Inc.',
  skinType: null, badges: [], emoji: '✨', imageUrl: null, isActive: true, ...over,
})

const apiError = (status, message) => Object.assign(new Error(message), { status })

beforeEach(() => {
  vi.resetAllMocks()
  window.confirm = vi.fn(() => true)
  api.fetchAdminProducts.mockResolvedValue([product(), product({ id: 2, name: 'Peptide Serum', serialNumber: 'S-2', stock: 5 })])
  api.fetchAdminCategories.mockResolvedValue([
    { id: 1, name: 'Serums', slug: 'serum', icon: '✨', productCount: 2 },
    { id: 2, name: 'Masks', slug: 'mask', icon: '🌿', productCount: 0 },
  ])
})

const openPage = async () => {
  render(<AdminProducts />)
  await screen.findByText('Niacinamide Serum')
}
const rowOf = (name) => screen.getByText(name).closest('tr')
const chip = (name) => screen.getByRole('button', { name: `Delete category ${name}` }).closest('.adm-chip')

describe('categories (DP-75)', () => {
  test('a category is added with name, slug and icon', async () => {
    api.createCategory.mockResolvedValue({ id: 3, name: 'Eye Care', slug: 'eyes', icon: '👁️', productCount: 0 })
    await openPage()
    fireEvent.change(screen.getByLabelText('New category name'), { target: { value: ' Eye Care ' } })
    fireEvent.change(screen.getByLabelText(/Category slug/), { target: { value: 'eyes' } })
    fireEvent.change(screen.getByLabelText('Category emoji'), { target: { value: '👁️' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }))

    await waitFor(() => expect(api.createCategory).toHaveBeenCalledWith({ name: 'Eye Care', slug: 'eyes', icon: '👁️' }))
    await waitFor(() => expect(chip('Eye Care')).toHaveTextContent('(0)'))
    expect(screen.getByLabelText('New category name')).toHaveValue('') // ready for the next one
    expect(screen.getByLabelText(/Category slug/)).toHaveValue('')
  })

  test('without a slug the backend makes it from the name', async () => {
    api.createCategory.mockResolvedValue({ id: 3, name: 'Eye Care', slug: 'eye-care', icon: '🧴', productCount: 0 })
    await openPage()
    fireEvent.change(screen.getByLabelText('New category name'), { target: { value: 'Eye Care' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }))
    await waitFor(() => expect(api.createCategory).toHaveBeenCalledWith({ name: 'Eye Care', slug: undefined, icon: '🧴' }))
  })

  test('the reason is shown and the typed name stays when the category exists', async () => {
    api.createCategory.mockRejectedValue(apiError(409, 'The category “Serums” (serum) already exists'))
    await openPage()
    fireEvent.change(screen.getByLabelText('New category name'), { target: { value: 'serums' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The category “Serums” (serum) already exists'))
    expect(screen.getByLabelText('New category name')).toHaveValue('serums')
  })

  test('a category with products stays in the list when the backend refuses to delete it', async () => {
    api.removeCategory.mockRejectedValue(apiError(409, 'Move or remove the products in this category first'))
    await openPage()
    fireEvent.click(screen.getByRole('button', { name: 'Delete category Serums' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Move or remove the products in this category first'))
    expect(chip('Serums')).toBeInTheDocument()
  })

  test('moving a product to another category changes both counts', async () => {
    api.updateProduct.mockResolvedValue(product({ categoryId: 2, category: 'Masks' }))
    await openPage()
    expect(chip('Serums')).toHaveTextContent('(2)')
    fireEvent.click(within(rowOf('Niacinamide Serum')).getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(chip('Masks')).toHaveTextContent('(1)'))
    expect(chip('Serums')).toHaveTextContent('(1)')
    expect(api.updateProduct).toHaveBeenCalledWith(1, expect.objectContaining({ categoryId: 2 }))
  })
})
