const express = require('express');
const cors = require('cors');
const productRoutes = require('./routes/productRoutes');
const chatRoutes = require('./routes/chatRoutes');
const authRoutes = require('./routes/authRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const orderRoutes = require('./routes/orderRoutes');
const cartRoutes = require('./routes/cartRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const adminReviewRoutes = require('./routes/adminReviewRoutes');
const adminDeliveryRoutes = require('./routes/adminDeliveryRoutes');
const wishlistRoutes = require('./routes/wishlistRoutes');
const adminProductRoutes = require('./routes/adminProductRoutes');
const adminSalesRoutes = require('./routes/adminSalesRoutes');
const adminInvoiceRoutes = require('./routes/adminInvoiceRoutes');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();
app.use(cors());           // frontend'den gelen isteklere izin ver
app.use(express.json({ limit: '100kb' })); // gelen JSON verisini okuyabilmek için (DP-44: boyut siniri)

// sunucu ayakta mı diye kontrol etmek için
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/products', productRoutes);
app.use('/chat', chatRoutes); // canli destek (Madde 13)
app.use('/auth', authRoutes);
app.use('/categories', categoryRoutes);
app.use('/orders', orderRoutes);
app.use('/cart', cartRoutes);
app.use('/payments', paymentRoutes); // checkout: mock bank + order
app.use('/admin/reviews', adminReviewRoutes); // comment moderation (product_manager)
app.use('/admin/deliveries', adminDeliveryRoutes); // delivery list (product_manager)
app.use('/wishlist', wishlistRoutes); // customer wishlist (Madde 14)
app.use('/admin/catalog', adminProductRoutes); // products, categories, stock (product_manager, Madde 12)
app.use('/admin/sales', adminSalesRoutes); // prices, discounts, refunds, revenue (sales_manager, Madde 11, 16)
app.use('/admin/invoices', adminInvoiceRoutes); // invoices in a date range (both managers, Madde 11, 12)

// Bozuk JSON, cok buyuk istek ve beklenmeyen hatalar icin JSON cevap (DP-44)
app.use(errorHandler);

module.exports = app;