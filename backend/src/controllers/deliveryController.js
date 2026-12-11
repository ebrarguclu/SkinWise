// Delivery list for product managers (DP-62).
// Shared client (secret key) on purpose: orders, order_items and profiles are not
// readable with a user client. The role check is done by requireRole in the route file.
const supabase = require('../config/supabaseClient');

const DELIVERY_STATUSES = ['processing', 'in_transit', 'delivered'];
const MAX_DELIVERIES = 200;

function serverError(res, error) {
  console.error('Delivery list error:', error);
  return res.status(500).json({ error: 'Internal server error' });
}

const one = (value) => (Array.isArray(value) ? value[0] : value);

// GET /admin/deliveries?status=processing|in_transit|delivered
// One row per order item, newest orders first. No status = the three statuses above
// (cancelled orders are never listed).
async function listDeliveries(req, res) {
  const { status } = req.query;
  if (status !== undefined && (typeof status !== 'string' || !DELIVERY_STATUSES.includes(status))) {
    return res.status(400).json({ error: `Status must be one of: ${DELIVERY_STATUSES.join(', ')}` });
  }

  // Madde 12: the delivery list has a customer ID. Only a short form of it (the first
  // 8 characters) is sent, with the name; no email, tax_id or payment data.
  let query = supabase
    .from('order_items')
    .select('id, order_id, quantity, unit_price, products(id, name), '
      + 'orders!inner(status, delivery_address, created_at, user_id, profiles(full_name))');
  query = status === undefined
    ? query.in('orders.status', DELIVERY_STATUSES)
    : query.eq('orders.status', status);

  const { data, error } = await query
    .order('order_id', { ascending: false })
    .order('id', { ascending: false })
    .limit(MAX_DELIVERIES);
  if (error) return serverError(res, error);

  return res.status(200).json((data || []).map((row) => {
    const order = one(row.orders) || {};
    const profile = one(order.profiles);
    const product = one(row.products);
    const name = profile && typeof profile.full_name === 'string' ? profile.full_name.trim() : '';
    const totalCents = Math.round(Number(row.unit_price) * 100) * row.quantity;
    return {
      id: row.id,
      orderId: row.order_id,
      customer: name || 'Unknown customer',
      customerId: typeof order.user_id === 'string' ? order.user_id.slice(0, 8) : null,
      product: product ? { id: product.id, name: product.name } : null,
      quantity: row.quantity,
      total: totalCents / 100,
      address: order.delivery_address,
      status: order.status,
      createdAt: order.created_at,
    };
  }));
}

module.exports = { listDeliveries, MAX_DELIVERIES };
