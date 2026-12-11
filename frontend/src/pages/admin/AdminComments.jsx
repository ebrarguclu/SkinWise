import { useCallback, useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import Button from '../../components/Button.jsx'
import StarDisplay from '../../components/StarDisplay.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { fetchPendingReviews, moderateReview } from '../../api/adminReviews.js'
import { formatReviewDate } from '../../lib/review.js'
import './AdminComments.css'

// Product manager screen (Jira DP-61): approve or reject comments before they are shown.
export default function AdminComments() {
  const toast = useToast()
  const [reviews, setReviews] = useState([])
  const [status, setStatus] = useState('loading') // 'loading' | 'error' | 'ready'
  const [busy, setBusy] = useState(null) // { id, action } while a request is running

  const load = useCallback(async () => {
    setStatus('loading')
    try {
      setReviews(await fetchPendingReviews())
      setStatus('ready')
    } catch {
      setStatus('error')
    }
  }, [])

  useEffect(() => { load() }, [load])

  const remove = (id) => setReviews((list) => list.filter((r) => r.id !== id))

  const decide = async (review, action) => {
    if (action === 'reject' && !window.confirm('Reject this comment? It will not be shown on the product page.')) return
    setBusy({ id: review.id, action })
    try {
      await moderateReview(review.id, action)
      remove(review.id)
      toast.success(action === 'approve' ? 'Comment approved' : 'Comment rejected')
    } catch (e) {
      if (e.status === 409 || e.status === 404) {
        remove(review.id) // someone else already handled it
        toast.info('This comment was already handled')
      } else if (e.status === 403) {
        toast.error('You do not have permission to moderate comments')
      } else {
        toast.error('The comment could not be updated. Please try again.')
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title="Review Approval" subtitle="Approve a comment to show it on the product page, or reject it to hide it." />

      {status === 'loading' && <Loader label="Loading comments…" />}
      {status === 'error' && (
        <ErrorMessage title="Comments could not be loaded" message="Please check your connection and try again." onRetry={load} />
      )}
      {status === 'ready' && reviews.length === 0 && (
        <EmptyState icon="💬" title="No comments awaiting approval" text="New comments will appear here." />
      )}
      {status === 'ready' && reviews.length > 0 && (
        <>
          <p className="muted acm-count">{reviews.length} awaiting approval</p>
          <ul className="acm-list">
            {reviews.map((r) => {
              const working = busy && busy.id === r.id
              return (
                <li key={r.id} className="acm-card">
                  <div className="acm-head">
                    <span className="acm-product">{r.product ? r.product.name : 'Unknown product'}</span>
                    <span className="acm-meta muted">
                      <span>{r.author}</span>
                      <StarDisplay value={r.rating} />
                      <span>{formatReviewDate(r.createdAt)}</span>
                    </span>
                  </div>
                  {/* Plain text only: React escapes it, so HTML in a comment is shown as text. */}
                  <p className="acm-text">{r.comment}</p>
                  <div className="acm-actions">
                    <Button size="sm" loading={working && busy.action === 'approve'} disabled={Boolean(busy)} onClick={() => decide(r, 'approve')}>
                      Approve
                    </Button>
                    <Button size="sm" variant="danger" loading={working && busy.action === 'reject'} disabled={Boolean(busy)} onClick={() => decide(r, 'reject')}>
                      Reject
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </>
  )
}
