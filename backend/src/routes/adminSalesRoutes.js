const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const s = require('../controllers/salesController');

// Prices, discounts, refunds and revenue (Madde 11, 16). Sales managers only.
const router = express.Router();
router.use(requireAuth, requireRole('sales_manager'));
router.get('/products', s.listPrices);              // GET   /admin/sales/products
router.patch('/products/:id/price', s.setPrice);    // PATCH /admin/sales/products/3/price { price }
router.post('/discounts', s.setDiscount);           // POST  /admin/sales/discounts { productIds, rate }
router.get('/refunds', s.listRefunds);              // GET   /admin/sales/refunds?status=requested
router.patch('/refunds/:id', s.decideRefund);       // PATCH /admin/sales/refunds/4 { action }
router.get('/revenue', s.getRevenue);               // GET   /admin/sales/revenue?from=&to=

module.exports = router;
