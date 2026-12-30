// Sales manager (Madde 11, 16): prices, discounts with wishlist emails, refund
// decisions and the revenue / profit report. Shared client (secret key); the role check
// is done by requireRole('sales_manager') in routes/adminSalesRoutes.js.
const supabase = require('../config/supabaseClient');
const { cleanPrice, cleanDiscount, discountedPrice } = require('../lib/productRules');
const { parseRange, revenueReport } = require('../lib/revenue');
const { releaseStock } = require('../lib/stock');
const { notifyDiscount } = require('../lib/notify');
const { refundToCard } = require('../lib/cardRefund');

const MAX_ROWS = 5000;
const REFUND_STATUSES = ['requested', 'approved', 'rejected'];

function serverError(res, error) {
  console.error('Sales error:', error && error.message ? error.message : error);
  return res.status(500).json({ error: 'Internal server error' });
}

const one = (value) => (Array.isArray(value) ? value[0] : value);
const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// Emails go out in the background: the manager gets the answer at once, and a slow or
// missing mail server never undoes a price or a refund.
const inBackground = (promise) => { promise.catch((error) => console.error('Background email failed:', error.message)); };

// GET /admin/sales/products -> products on sale with price, discount and the price customers pay
async function listPrices(req, res) {
  const { data, error } = await supabase.from('product_catalog')
    .select('id, name, brand, category_name, price, discount_rate, final_price, stock')
    .order('id', { ascending: true });
  if (error) return serverError(res, error);
  return res.status(200).json((data || []).map((p) => ({
    id: p.id,
    name: p.name,
    brand: p.brand,
    category: p.category_name,
    price: Number(p.price),
    discountRate: Number(p.discount_rate),
    finalPrice: Number(p.final_price),
    stock: p.stock,
  })));
}

// PATCH /admin/sales/products/:id/price  body: { price } -> { id, price, discountRate, finalPrice }
async function setPrice(req, res) {
  const id = toId(req.params.id);
  if (!id) return res.status(404).json({ error: 'Product not found' });
  const { price, error: inputError } = cleanPrice(req.body);
  if (inputError) return res.status(400).json({ error: inputError });

  const { data, error } = await supabase.from('products').update({ price })
    .eq('id', id).eq('is_active', true).select('id, price, discount_rate').maybeSingle();
  if (error) return serverError(res, error);
  if (!data) return res.status(404).json({ error: 'Product not found' });
  const rate = Number(data.discount_rate);
  return res.status(200).json({ id: data.id, price: Number(data.price), discountRate: rate, finalPrice: discountedPrice(data.price, rate) });
}

// POST /admin/sales/discounts  body: { productIds: [3, 7], rate: 20 }
// -> { products: [{ id, name, price, discountRate, finalPrice }], notified }
// Sets the discount rate of the chosen products; the new price is worked out by the
// product_catalog view. Everyone with one of these products in the wishlist is emailed
// when the discount is new or bigger than before. rate 0 ends the discount (no email).
async function setDiscount(req, res) {
  const { rate, productIds, error: inputError } = cleanDiscount(req.body);
  if (inputError) return res.status(400).json({ error: inputError });

  const { data: before, error: readError } = await supabase.from('products')
    .select('id, name, price, discount_rate').in('id', productIds).eq('is_active', true);
  if (readError) return serverError(res, readError);
  if (!before || before.length !== productIds.length) {
    return res.status(404).json({ error: 'Some of the chosen products are not on sale' });
  }

  const { error } = await supabase.from('products').update({ discount_rate: rate }).in('id', productIds).eq('is_active', true);
  if (error) return serverError(res, error);

  const products = before.map((p) => ({
    id: p.id,
    name: p.name,
    price: Number(p.price),
    discountRate: rate,
    finalPrice: discountedPrice(p.price, rate),
  }));

  // Who to tell: wishlist owners of products whose discount went up
  const raised = before.filter((p) => rate > Number(p.discount_rate));
  let notified = 0;
  if (raised.length > 0) {
    const { data: wishes, error: wishError } = await supabase.from('wishlist_items')
      .select('user_id, product_id, profiles(full_name)').in('product_id', raised.map((p) => p.id));
    if (wishError) {
      console.error('Discount saved but the wishlists could not be read:', wishError.message);
    } else {
      notified = (wishes || []).length;
      for (const product of raised) {
        const recipients = (wishes || [])
          .filter((w) => w.product_id === product.id)
          .map((w) => ({ userId: w.user_id, name: (one(w.profiles) || {}).full_name || '' }));
        inBackground(notifyDiscount(recipients, {
          product: product.name,
          rate,
          oldPrice: discountedPrice(product.price, Number(product.discount_rate)),
          newPrice: discountedPrice(product.price, rate),
        }));
      }
    }
  }

  return res.status(200).json({ products, notified });
}

function toRefund(row) {
  const item = one(row.order_items) || {};
  const product = one(item.products) || {};
  const profile = one(row.profiles) || {};
  const order = one(item.orders) || {};
  return {
    id: row.id,
    status: row.status,
    quantity: row.quantity,
    refundAmount: Number(row.refund_amount),
    reason: row.reason,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    customer: profile.full_name || 'Unknown customer',
    orderId: item.order_id || null,
    orderDate: order.created_at || null,
    product: product.name ? { id: item.product_id, name: product.name } : null,
    unitPrice: item.unit_price === undefined ? null : Number(item.unit_price),
  };
}

const REFUND_FIELDS = 'id, status, quantity, refund_amount, reason, created_at, decided_at, user_id, '
  + 'profiles(full_name), order_items(order_id, product_id, unit_price, products(name), orders(created_at))';

// GET /admin/sales/refunds?status=requested|approved|rejected -> newest first
async function listRefunds(req, res) {
  const { status } = req.query;
  if (status !== undefined && (typeof status !== 'string' || !REFUND_STATUSES.includes(status))) {
    return res.status(400).json({ error: `Status must be one of: ${REFUND_STATUSES.join(', ')}` });
  }
  let query = supabase.from('refund_requests').select(REFUND_FIELDS);
  if (status) query = query.eq('status', status);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(500);
  if (error) return serverError(res, error);
  return res.status(200).json((data || []).map(toRefund));
}

// PATCH /admin/sales/refunds/:id  body: { action: 'approve' | 'reject' }
// approve (after the product came back to the store): the product goes back to stock,
// the amount paid is returned to the card by the mock bank and the customer gets an
// email (lib/cardRefund.js, DP-82). The response has cardRefund with the result.
// The "status = requested" condition in the UPDATE means a request is decided only once,
// even if two managers click at the same time.
async function decideRefund(req, res) {
  const id = toId(req.params.id);
  if (!id) return res.status(404).json({ error: 'Refund request not found' });
  const action = req.body && req.body.action;
  if (action !== 'approve' && action !== 'reject') return res.status(400).json({ error: 'Action must be approve or reject' });

  const { data, error } = await supabase.from('refund_requests')
    .update({ status: action === 'approve' ? 'approved' : 'rejected', decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'requested')
    .select(REFUND_FIELDS);
  if (error) return serverError(res, error);
  if (!data || data.length === 0) {
    const { data: existing, error: readError } = await supabase.from('refund_requests').select('id, status').eq('id', id).maybeSingle();
    if (readError) return serverError(res, readError);
    if (!existing) return res.status(404).json({ error: 'Refund request not found' });
    return res.status(409).json({ error: `This request was already ${existing.status}`, status: existing.status });
  }

  const refund = toRefund(data[0]);
  if (action === 'approve') {
    if (refund.product) await releaseStock([{ productId: refund.product.id, quantity: refund.quantity }]);
    // The price paid for these items (discount included) goes back to the card (DP-82)
    refund.cardRefund = await refundToCard({
      orderId: refund.orderId,
      userId: data[0].user_id,
      amount: refund.refundAmount,
      kind: 'return',
      name: refund.customer,
      product: refund.product ? refund.product.name : 'your product',
      quantity: refund.quantity,
    });
  }
  return res.status(200).json(refund);
}

// GET /admin/sales/revenue?from=2026-12-01&to=2026-12-31 -> { from, to, totals, days }
async function getRevenue(req, res) {
  const range = parseRange(req.query.from, req.query.to);
  if (range.error) return res.status(400).json({ error: range.error });
  const start = range.start.toISOString();
  const end = range.end.toISOString();

  const { data: orders, error } = await supabase.from('orders')
    .select('id, status, created_at, order_items(quantity, unit_price, products(cost))')
    .neq('status', 'cancelled')
    .gte('created_at', start)
    .lt('created_at', end)
    .limit(MAX_ROWS);
  if (error) return serverError(res, error);

  const { data: refunds, error: refundError } = await supabase.from('refund_requests')
    .select('quantity, refund_amount, decided_at, order_items(unit_price, products(cost))')
    .eq('status', 'approved')
    .gte('decided_at', start)
    .lt('decided_at', end)
    .limit(MAX_ROWS);
  if (refundError) return serverError(res, refundError);

  const report = revenueReport({ days: range.days, orders: orders || [], refunds: refunds || [] });
  return res.status(200).json({ from: req.query.from, to: req.query.to, ...report });
}

module.exports = { listPrices, setPrice, setDiscount, listRefunds, decideRefund, getRevenue, toRefund };
