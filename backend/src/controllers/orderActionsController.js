// Customer actions on an order (Madde 14, 16): cancel a processing order and ask to
// return a delivered product. Uses the shared client like the other order code;
// the owner is checked in every query with the user id from the token.
const supabase = require('../config/supabaseClient');
const { releaseStock } = require('../lib/stock');
const { checkRefundRequest, requestedQuantity } = require('../lib/orderRules');
const { notifyCancel } = require('../lib/notify');

function serverError(res, error) {
  console.error('Order action error:', error && error.message ? error.message : error);
  return res.status(500).json({ error: 'Internal server error' });
}

const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// POST /orders/:id/cancel -> 200 { id, status: 'cancelled', refundedAmount }
// Only while the order is "processing". The "status = processing" condition is in the
// same UPDATE, so a product manager who ships the order at the same moment cannot
// end up with a shipped and cancelled order: one of the two wins.
// The products go back on sale, and the amount paid is returned to the card (mock bank).
async function cancelOrder(req, res) {
  const orderId = toId(req.params.id);
  if (!orderId) return res.status(404).json({ error: 'Order not found' });

  const { data: updated, error } = await supabase
    .from('orders')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', orderId)
    .eq('user_id', req.user.id)
    .eq('status', 'processing')
    .select('id, status, total_amount');
  if (error) return serverError(res, error);

  if (!updated || updated.length === 0) {
    const { data: order, error: readError } = await supabase
      .from('orders')
      .select('id, status')
      .eq('id', orderId)
      .eq('user_id', req.user.id)
      .maybeSingle();
    if (readError) return serverError(res, readError);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    return res.status(409).json({ error: 'Only orders that are still processing can be cancelled', status: order.status });
  }

  const { data: items, error: itemsError } = await supabase
    .from('order_items')
    .select('product_id, quantity')
    .eq('order_id', orderId);
  if (itemsError) {
    console.error(`Order ${orderId} cancelled but its items could not be read to give the stock back:`, itemsError.message);
  } else if (items && items.length > 0) {
    await releaseStock(items.map((item) => ({ productId: item.product_id, quantity: item.quantity })));
  }

  // Tell the customer by email (Sprint 5). It runs in the background: a slow or missing
  // mail server never delays or undoes the cancellation.
  const refundedAmount = Number(updated[0].total_amount);
  notifyCancel({
    userId: req.user.id,
    email: req.user.email,
    orderId: updated[0].id,
    amount: refundedAmount,
  }).catch((mailError) => console.error(`Cancel email for order ${orderId} failed:`, mailError.message));

  return res.status(200).json({
    id: updated[0].id,
    status: updated[0].status,
    refundedAmount,
  });
}

// POST /orders/:id/items/:itemId/refund  body: { quantity?, reason? }
// -> 201 { id, orderItemId, quantity, refundAmount, status: 'requested' }
// The sales manager then approves or rejects it (Madde 16).
async function requestRefund(req, res) {
  const orderId = toId(req.params.id);
  const itemId = toId(req.params.itemId);
  if (!orderId || !itemId) return res.status(404).json({ error: 'Order item not found' });

  const { data: item, error } = await supabase
    .from('order_items')
    .select('id, order_id, product_id, quantity, unit_price, orders!inner(id, user_id, status, created_at)')
    .eq('id', itemId)
    .eq('order_id', orderId)
    .eq('orders.user_id', req.user.id)
    .maybeSingle();
  if (error) return serverError(res, error);

  const order = item ? (Array.isArray(item.orders) ? item.orders[0] : item.orders) : null;

  const { data: refunds, error: refundsError } = await supabase
    .from('refund_requests')
    .select('id, status, quantity')
    .eq('order_item_id', itemId);
  if (refundsError) return serverError(res, refundsError);

  const checked = checkRefundRequest({ order, item, refunds: refunds || [], body: req.body });
  if (checked.error) return res.status(checked.error.status).json({ error: checked.error.message });

  const { data: created, error: insertError } = await supabase
    .from('refund_requests')
    .insert({
      order_item_id: itemId,
      user_id: req.user.id,
      quantity: checked.quantity,
      refund_amount: checked.amount,
      reason: checked.reason,
    })
    .select('id, order_item_id, quantity, refund_amount, status, created_at')
    .single();
  if (insertError) return serverError(res, insertError);

  // Two requests sent at the same moment could both pass the check above.
  // Count again, but only the requests saved BEFORE this one (smaller id): if they and
  // this one ask for more than was bought, this one is taken back and the earlier one
  // stays. Counting all of them made both requests take themselves back (bug fix).
  const { data: after, error: afterError } = await supabase
    .from('refund_requests')
    .select('id, status, quantity')
    .eq('order_item_id', itemId);
  const earlier = (after || []).filter((r) => r.id < created.id);
  if (!afterError && after && requestedQuantity(earlier) + Number(created.quantity) > Number(item.quantity)) {
    await supabase.from('refund_requests').delete().eq('id', created.id);
    return res.status(409).json({ error: 'A return was already requested for this product' });
  }

  return res.status(201).json({
    id: created.id,
    orderItemId: created.order_item_id,
    quantity: created.quantity,
    refundAmount: Number(created.refund_amount),
    status: created.status,
    createdAt: created.created_at,
  });
}

module.exports = { cancelOrder, requestRefund };
