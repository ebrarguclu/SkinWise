import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminComments from './AdminComments.jsx'
import { ToastProvider } from '../../context/ToastContext.jsx'
import { fetchPendingReviews, moderateReview } from '../../api/adminReviews.js'

vi.mock('../../api/adminReviews.js', () => ({
  fetchPendingReviews: vi.fn(),
  moderateReview: vi.fn(),
}))

const review = (over = {}) => ({
  id: 1,
  rating: 4,
  comment: 'Works well',
  author: 'Ada Yilmaz',
  product: { id: 3, name: 'Niacinamide Serum' },
  createdAt: '2026-12-01T10:00:00Z',
  ...over,
})

const renderPage = () => render(<ToastProvider><AdminComments /></ToastProvider>)
const apiError = (status) => Object.assign(new Error('x'), { status })

beforeEach(() => {
  fetchPendingReviews.mockReset()
  moderateReview.mockReset()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => vi.restoreAllMocks())

describe('AdminComments', () => {
  test('shows a loader, then product, user and text of each pending comment', async () => {
    fetchPendingReviews.mockResolvedValue([review(), review({ id: 2, author: 'Unknown customer', comment: 'Second' })])
    renderPage()

    expect(screen.getByText('Loading comments…')).toBeInTheDocument()
    expect(await screen.findByText('Works well')).toBeInTheDocument()
    expect(screen.getAllByText('Niacinamide Serum')).toHaveLength(2)
    expect(screen.getByText('Ada Yilmaz')).toBeInTheDocument()
    expect(screen.getByText('Unknown customer')).toBeInTheDocument()
    expect(screen.getByText('2 awaiting approval')).toBeInTheDocument()
  })

  test('shows an empty state when nothing is pending', async () => {
    fetchPendingReviews.mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('No comments awaiting approval')).toBeInTheDocument()
  })

  test('shows an error and retries', async () => {
    fetchPendingReviews.mockRejectedValueOnce(apiError(500)).mockResolvedValueOnce([review()])
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('Comments could not be loaded')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Works well')).toBeInTheDocument()
  })

  test('approve calls the API and removes the card', async () => {
    fetchPendingReviews.mockResolvedValue([review(), review({ id: 2, comment: 'Second' })])
    moderateReview.mockResolvedValue({ id: 1, commentStatus: 'approved' })
    renderPage()
    await screen.findByText('Works well')

    const card = screen.getByText('Works well').closest('li')
    await userEvent.click(within(card).getByRole('button', { name: 'Approve' }))

    expect(moderateReview).toHaveBeenCalledWith(1, 'approve')
    await waitFor(() => expect(screen.queryByText('Works well')).not.toBeInTheDocument())
    expect(screen.getByText('Second')).toBeInTheDocument()
    expect(screen.getByText(/Comment approved/)).toBeInTheDocument()
  })

  test('reject asks for confirmation, then calls the API and removes the card', async () => {
    fetchPendingReviews.mockResolvedValue([review()])
    moderateReview.mockResolvedValue({ id: 1, commentStatus: 'rejected' })
    renderPage()
    await screen.findByText('Works well')

    await userEvent.click(screen.getByRole('button', { name: 'Reject' }))

    expect(window.confirm).toHaveBeenCalled()
    expect(moderateReview).toHaveBeenCalledWith(1, 'reject')
    await waitFor(() => expect(screen.queryByText('Works well')).not.toBeInTheDocument())
  })

  test('reject does nothing when the manager cancels the confirmation', async () => {
    window.confirm.mockReturnValue(false)
    fetchPendingReviews.mockResolvedValue([review()])
    renderPage()
    await screen.findByText('Works well')

    await userEvent.click(screen.getByRole('button', { name: 'Reject' }))

    expect(moderateReview).not.toHaveBeenCalled()
    expect(screen.getByText('Works well')).toBeInTheDocument()
  })

  test('a 409 removes the card with an "already handled" message', async () => {
    fetchPendingReviews.mockResolvedValue([review()])
    moderateReview.mockRejectedValue(apiError(409))
    renderPage()
    await screen.findByText('Works well')

    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(screen.queryByText('Works well')).not.toBeInTheDocument())
    expect(screen.getByText(/already handled/)).toBeInTheDocument()
  })

  test('a server error keeps the card and shows an error toast', async () => {
    fetchPendingReviews.mockResolvedValue([review()])
    moderateReview.mockRejectedValue(apiError(500))
    renderPage()
    await screen.findByText('Works well')

    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))

    expect(await screen.findByText(/could not be updated/)).toBeInTheDocument()
    expect(screen.getByText('Works well')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
  })

  test('a 403 keeps the card and shows a permission message', async () => {
    fetchPendingReviews.mockResolvedValue([review()])
    moderateReview.mockRejectedValue(apiError(403))
    renderPage()
    await screen.findByText('Works well')

    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))

    expect(await screen.findByText(/do not have permission/)).toBeInTheDocument()
    expect(screen.getByText('Works well')).toBeInTheDocument()
  })

  test('shows comment HTML as plain text', async () => {
    fetchPendingReviews.mockResolvedValue([review({ comment: '<img src=x onerror=alert(1)> <b>hi</b>' })])
    const { container } = renderPage()

    expect(await screen.findByText('<img src=x onerror=alert(1)> <b>hi</b>')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
  })
})
