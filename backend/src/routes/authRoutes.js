const express = require('express');
const { register, login, refresh, logout, getMe } = require('../controllers/authController');
const { updateMe } = require('../controllers/profileController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.post('/register', register);
router.post('/login', login);
router.post('/refresh', refresh);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, getMe);
router.patch('/me', requireAuth, updateMe); // profile page: name, tax ID, home address (Madde 14)

module.exports = router;
