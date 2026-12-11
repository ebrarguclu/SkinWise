const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { createOrder, getMyOrders } = require('../controllers/orderController');
const { getInvoice, getInvoicePdf } = require('../controllers/invoiceController');
const { emailInvoice } = require('../controllers/invoiceEmailController');
const { cancelOrder, requestRefund } = require('../controllers/orderActionsController');

const router = express.Router();
router.get('/', requireAuth, getMyOrders);   // GET /orders -> kullanıcının sipariş geçmişi
router.post('/', requireAuth, createOrder); // POST /orders -> sepetten sipariş oluşturur
router.get('/:id/invoice', requireAuth, getInvoice); // GET /orders/:id/invoice -> siparişin faturası
router.get('/:id/invoice/pdf', requireAuth, getInvoicePdf); // GET /orders/:id/invoice/pdf -> faturanın PDF'i
router.post('/:id/invoice/email', requireAuth, emailInvoice); // POST /orders/:id/invoice/email -> PDF faturayı e-postayla gönderir
router.post('/:id/cancel', requireAuth, cancelOrder); // POST /orders/:id/cancel -> only while processing (Madde 14)
router.post('/:id/items/:itemId/refund', requireAuth, requestRefund); // POST /orders/:id/items/:itemId/refund -> return request (Madde 16)

module.exports = router;
