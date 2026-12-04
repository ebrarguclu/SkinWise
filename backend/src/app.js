const express = require('express');
const cors = require('cors');
const productRoutes = require('./routes/productRoutes');
const chatRoutes = require('./routes/chatRoutes');
const authRoutes = require('./routes/authRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const orderRoutes = require('./routes/orderRoutes');
const cartRoutes = require('./routes/cartRoutes');
const paymentRoutes = require('./routes/paymentRoutes');

const app = express();
app.use(cors());           // frontend'den gelen isteklere izin ver
app.use(express.json());   // gelen JSON verisini okuyabilmek için

// sunucu ayakta mı diye kontrol etmek için
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/products', productRoutes);
app.use('/chat', chatRoutes); // canli destek (Madde 13)
app.use('/auth', authRoutes);
app.use('/categories', categoryRoutes);
app.use('/orders', orderRoutes);
app.use('/cart', cartRoutes);
app.use('/payments', paymentRoutes); // checkout: mock bank + order

module.exports = app;