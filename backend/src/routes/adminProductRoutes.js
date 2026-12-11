const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const c = require('../controllers/catalogAdminController');

// Products, categories and stock (Madde 12). Product managers only.
const router = express.Router();
router.use(requireAuth, requireRole('product_manager'));
router.get('/products', c.listProducts);               // GET    /admin/catalog/products
router.post('/products', c.createProduct);             // POST   /admin/catalog/products
router.patch('/products/:id', c.updateProduct);        // PATCH  /admin/catalog/products/3
router.delete('/products/:id', c.removeProduct);       // DELETE /admin/catalog/products/3 (taken off sale)
router.patch('/products/:id/stock', c.changeStock);    // PATCH  /admin/catalog/products/3/stock { change }
router.get('/categories', c.listCategories);           // GET    /admin/catalog/categories
router.post('/categories', c.createCategory);          // POST   /admin/catalog/categories
router.delete('/categories/:id', c.removeCategory);    // DELETE /admin/catalog/categories/2

module.exports = router;
