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

describe('add, edit and remove products (DP-74)', () => {
  // jsdom has no scrolling, so the test only checks what the page asks for
  const scrolled = []
  beforeEach(() => {
    scrolled.length = 0
    Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this.id || this.tagName) }
  })

  const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

  test('a new product is sent with every required field; an empty cost is sent as null', async () => {
    api.createProduct.mockResolvedValue(product({ id: 9, name: 'Clay Mask', categoryId: 2, category: 'Masks' }))
    await openPage()
    fireEvent.click(screen.getByRole('button', { name: '+ Add product' }))
    fill('Name', 'Clay Mask'); fill('Brand', 'PureLab'); fill('Category', '2'); fill('Model', '75 ml')
    fill('Serial number', 'S-9'); fill('Distributor', 'PureLab Inc.'); fill('Price ($)', '12.5'); fill('Stock', '4')
    fill('Labels, comma separated', 'Vegan, , Hydrating'); fill('Description', 'Clay mask.')
    fireEvent.click(screen.getByRole('button', { name: 'Add product' }))

    await waitFor(() => expect(api.createProduct).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Clay Mask', brand: 'PureLab', categoryId: 2, model: '75 ml', serialNumber: 'S-9', distributor: 'PureLab Inc.',
      price: 12.5, stock: 4, cost: null, badges: ['Vegan', 'Hydrating'], description: 'Clay mask.',
      warrantyStatus: expect.any(String),
    })))
    expect(await screen.findByText('Clay Mask')).toBeInTheDocument()
    expect(chip('Masks')).toHaveTextContent('(1)')
    expect(screen.queryByRole('form')).toBeNull()
  })

  test('Edit brings the form into view, and closing it goes back to the product row', async () => {
    await openPage()
    fireEvent.click(within(rowOf('Peptide Serum')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('form', { name: 'Edit Peptide Serum' })).toBeInTheDocument()
    expect(scrolled).toEqual(['FORM'])
    expect(screen.getByLabelText('Name')).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(scrolled).toEqual(['FORM', 'product-row-2']))
  })

  test('an edit never sends the price or the stock', async () => {
    api.updateProduct.mockResolvedValue(product({ name: 'New name' }))
    await openPage()
    fireEvent.click(within(rowOf('Niacinamide Serum')).getByRole('button', { name: 'Edit' }))
    expect(screen.queryByLabelText('Price ($)')).toBeNull()
    fill('Name', 'New name')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('New name')
    expect(api.updateProduct.mock.calls[0][1]).not.toHaveProperty('price')
    expect(api.updateProduct.mock.calls[0][1]).not.toHaveProperty('stock')
  })

  test('when saving fails the form stays open with the reason', async () => {
    api.updateProduct.mockRejectedValue(apiError(409, 'This serial number is already used by “Peptide Serum” (#2)'))
    await openPage()
    fireEvent.click(within(rowOf('Niacinamide Serum')).getByRole('button', { name: 'Edit' }))
    fill('Serial number', 'S-2')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already used by “Peptide Serum” (#2)')
    expect(screen.getByLabelText('Serial number')).toHaveValue('S-2')
  })

  test('removing the product that is being edited closes its form', async () => {
    api.removeProduct.mockResolvedValue(null)
    await openPage()
    fireEvent.click(within(rowOf('Peptide Serum')).getByRole('button', { name: 'Edit' }))
    fireEvent.click(within(rowOf('Peptide Serum')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(screen.queryByText('Peptide Serum')).toBeNull())
    expect(screen.queryByRole('form')).toBeNull()
    expect(chip('Serums')).toHaveTextContent('(1)')
  })

  test('nothing is removed when the manager does not confirm', async () => {
    window.confirm = vi.fn(() => false)
    await openPage()
    fireEvent.click(within(rowOf('Peptide Serum')).getByRole('button', { name: 'Remove' }))
    expect(api.removeProduct).not.toHaveBeenCalled()
  })
})
