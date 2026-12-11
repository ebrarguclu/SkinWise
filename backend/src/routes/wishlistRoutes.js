const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { getWishlist, addToWishlist, removeFromWishlist } = require('../controllers/wishlistController');

// Wishlist (Madde 14). Logged-in users only; each user sees only her own list.
const router = express.Router();
router.use(requireAuth);
router.get('/', getWishlist);                    // GET    /wishlist
router.post('/', addToWishlist);                 // POST   /wishlist      { productId }
router.delete('/:productId', removeFromWishlist); // DELETE /wishlist/3

module.exports = router;
