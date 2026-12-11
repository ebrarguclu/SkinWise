// Product manager changes the status of an order (Madde 12, Jira DP-63).
// processing -> in_transit -> delivered, one step at a time. Shared client; the role
// check is done by requireRole('product_manager') in routes/adminDeliveryRoutes.js.
const supabase = require('../config/supabaseClient');
const { canMoveTo, DELIVERY_STATUSES } = require('../lib/orderRules');

// PATCH /admin/deliveries/orders/:orderId/status  body: { status } -> { id, status, updatedAt }
async function updateOrderStatus(req, res) {
  const orderId = Number(req.params.orderId);
  if (!Number.isInteger(orderId) || orderId <= 0) return res.status(404).json({ error: 'Order not found' });

  const next = req.body && req.body.status;
  if (typeof next !== 'string' || !DELIVERY_STATUSES.includes(next) || next === 'processing') {
    return res.status(400).json({ error: 'Status must be in_transit or delivered' });
  }

  const { data: order, error } = await supabase.from('orders').select('id, status').eq('id', orderId).maybeSingle();
  if (error) {
    console.error('Order status error:', error.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!canMoveTo(order.status, next)) {
    return res.status(409).json({ error: `An order that is ${order.status.replace('_', ' ')} cannot become ${next.replace('_', ' ')}`, status: order.status });
  }

  // The old status is part of the condition: if the customer cancels at the same
  // moment, or another manager already moved it, nothing changes and we answer 409.
  const updatedAt = new Date().toISOString();
  const { data: rows, error: updateError } = await supabase.from('orders')
    .update({ status: next, updated_at: updatedAt })
    .eq('id', orderId)
    .eq('status', order.status)
    .select('id, status, updated_at');
  if (updateError) {
    console.error('Order status error:', updateError.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
  if (!rows || rows.length === 0) return res.status(409).json({ error: 'The order was changed by someone else. Please refresh.' });
  return res.status(200).json({ id: rows[0].id, status: rows[0].status, updatedAt: rows[0].updated_at });
}

module.exports = { updateOrderStatus };
