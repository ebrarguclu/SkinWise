const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { listDeliveries } = require('../controllers/deliveryController');
const { updateOrderStatus } = require('../controllers/orderStatusController');

// Delivery list (DP-62). Product managers only.
const router = express.Router();
router.use(requireAuth, requireRole('product_manager'));
router.get('/', listDeliveries); // GET /admin/deliveries?status=in_transit
router.patch('/orders/:orderId/status', updateOrderStatus); // PATCH /admin/deliveries/orders/12/status { status } (DP-63)

module.exports = router;
