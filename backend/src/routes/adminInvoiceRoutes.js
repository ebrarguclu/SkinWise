const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { listInvoices, getAnyInvoice, getAnyInvoicePdf } = require('../controllers/adminInvoiceController');

// Invoices (Madde 11, 12). Sales managers and product managers.
const router = express.Router();
router.use(requireAuth, requireRole('sales_manager', 'product_manager'));
router.get('/', listInvoices);                   // GET /admin/invoices?from=2026-12-01&to=2026-12-31
router.get('/:orderId', getAnyInvoice);          // GET /admin/invoices/12
router.get('/:orderId/pdf', getAnyInvoicePdf);   // GET /admin/invoices/12/pdf

module.exports = router;
