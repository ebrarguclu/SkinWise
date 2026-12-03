const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { createOrder, getMyOrders } = require('../controllers/orderController');
const { getInvoice } = require('../controllers/invoiceController');

const router = express.Router();
router.get('/', requireAuth, getMyOrders);   // GET /orders -> kullanıcının sipariş geçmişi
router.post('/', requireAuth, createOrder); // POST /orders -> sepetten sipariş oluşturur
router.get('/:id/invoice', requireAuth, getInvoice); // GET /orders/:id/invoice -> siparişin faturası

module.exports = router;
