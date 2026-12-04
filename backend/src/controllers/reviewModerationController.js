// Comment moderation for product managers (DP-61).
// Shared client (secret key) on purpose: reviews and profiles are not readable
// with a user client. The role check is done by requireRole in the route file.
const supabase = require('../config/supabaseClient');

const MAX_PENDING_LISTED = 100;
const ACTION_TO_STATUS = { approve: 'approved', reject: 'rejected' };

function serverError(res, error) {
  console.error('Review moderation error:', error);
  return res.status(500).json({ error: 'Internal server error' });
}

// GET /admin/reviews/pending
// Pending comments with text only (rating-only reviews are also "pending").
async function listPendingReviews(req, res) {
  const { data, error } = await supabase
    .from('reviews')
    .select('id, rating, comment, created_at, profiles(full_name), products(id, name)')
    .eq('comment_status', 'pending')
    .not('comment', 'is', null)
    .neq('comment', '')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(MAX_PENDING_LISTED);
  if (error) return serverError(res, error);

  const one = (value) => (Array.isArray(value) ? value[0] : value);
  return res.status(200).json((data || []).map((row) => {
    const profile = one(row.profiles);
    const product = one(row.products);
    const name = profile && typeof profile.full_name === 'string' ? profile.full_name.trim() : '';
    return {
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      author: name || 'Unknown customer',
      product: product ? { id: product.id, name: product.name } : null,
      createdAt: row.created_at,
    };
  }));
}

// PATCH /admin/reviews/:id  body: { action: 'approve' | 'reject' }
async function moderateReview(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(404).json({ error: 'Review not found' });
  }

  const action = req.body && req.body.action;
  const status = typeof action === 'string' && Object.hasOwn(ACTION_TO_STATUS, action)
    ? ACTION_TO_STATUS[action]
    : null;
  if (!status) {
    return res.status(400).json({ error: 'Action must be "approve" or "reject"' });
  }

  // Only a pending review can change, so two managers cannot overwrite each other.
  const { data: updated, error: updateError } = await supabase
    .from('reviews')
    .update({ comment_status: status })
    .eq('id', id)
    .eq('comment_status', 'pending')
    .select('id, comment_status')
    .maybeSingle();
  if (updateError) return serverError(res, updateError);
  if (updated) {
    return res.status(200).json({ id: updated.id, commentStatus: updated.comment_status });
  }

  // Nothing changed: the review is missing (404) or was already moderated (409).
  const { data: existing, error: lookupError } = await supabase
    .from('reviews')
    .select('id')
    .eq('id', id)
    .maybeSingle();
  if (lookupError) return serverError(res, lookupError);
  if (!existing) return res.status(404).json({ error: 'Review not found' });
  return res.status(409).json({ error: 'This comment has already been moderated' });
}

module.exports = { listPendingReviews, moderateReview };
