const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { pay } = require('../controllers/paymentController');

const router = express.Router();
router.post('/', requireAuth, pay); // POST /payments -> pay with the mock bank and place the order

module.exports = router;
