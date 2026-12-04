const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { listDeliveries } = require('../controllers/deliveryController');

// Delivery list (DP-62). Product managers only.
const router = express.Router();
router.use(requireAuth, requireRole('product_manager'));
router.get('/', listDeliveries); // GET /admin/deliveries?status=in_transit

module.exports = router;
