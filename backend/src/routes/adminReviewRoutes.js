const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { listPendingReviews, moderateReview } = require('../controllers/reviewModerationController');

// Comment moderation (DP-61). Product managers only.
const router = express.Router();
router.use(requireAuth, requireRole('product_manager'));
router.get('/pending', listPendingReviews);  // GET /admin/reviews/pending
router.patch('/:id', moderateReview);        // PATCH /admin/reviews/12  { action }

module.exports = router;
