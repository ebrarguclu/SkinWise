const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { createOrder, getMyOrders } = require('../controllers/orderController');
const { getInvoice, getInvoicePdf } = require('../controllers/invoiceController');

const router = express.Router();
router.get('/', requireAuth, getMyOrders);   // GET /orders -> kullanıcının sipariş geçmişi
router.post('/', requireAuth, createOrder); // POST /orders -> sepetten sipariş oluşturur
router.get('/:id/invoice', requireAuth, getInvoice); // GET /orders/:id/invoice -> siparişin faturası
router.get('/:id/invoice/pdf', requireAuth, getInvoicePdf); // GET /orders/:id/invoice/pdf -> faturanın PDF'i

module.exports = router;
