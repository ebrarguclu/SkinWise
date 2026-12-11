// Order rules for cancelling, returning and shipping (Madde 12, 14, 16).
// Pure functions, so every rule can be unit tested without a database.

const REFUND_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REASON_LENGTH = 500;

// Madde 14: an order can only be cancelled while it is "processing".
const canCancel = (order) => Boolean(order) && order.status === 'processing';

// Madde 12: the product manager moves an order forward one step at a time.
// processing -> in_transit -> delivered. Nothing goes back, and a cancelled
// or delivered order does not change any more.
const NEXT_STATUS = { processing: 'in_transit', in_transit: 'delivered' };
const DELIVERY_STATUSES = ['processing', 'in_transit', 'delivered'];

function canMoveTo(current, next) {
  return NEXT_STATUS[current] === next;
}

// Madde 16: days left to ask for a refund. The 30 days start on the purchase date.
function refundDeadline(createdAt) {
  return new Date(new Date(createdAt).getTime() + REFUND_WINDOW_DAYS * DAY_MS);
}

function withinRefundWindow(createdAt, now = new Date()) {
  const bought = new Date(createdAt);
  if (Number.isNaN(bought.getTime())) return false;
  return new Date(now) <= refundDeadline(createdAt);
}

// How many pieces of an order line can still be returned: requested and approved
// returns count, rejected ones do not.
function requestedQuantity(refunds = []) {
  return refunds
    .filter((r) => r.status !== 'rejected')
    .reduce((sum, r) => sum + Number(r.quantity || 0), 0);
}

function returnableQuantity(item, refunds = []) {
  return Math.max(Number(item.quantity) - requestedQuantity(refunds), 0);
}

// Refund = the price paid per piece (discount included) x pieces returned (Madde 16:
// a product bought during a campaign is refunded at the discounted price, even after
// the campaign ends). Worked out in cents.
function refundAmount(unitPrice, quantity) {
  return (Math.round(Number(unitPrice) * 100) * quantity) / 100;
}

// Checks a refund request for one order line.
// order: { status, created_at }, item: { quantity, unit_price }, refunds: earlier requests for the line
// -> { quantity, amount, reason } or { error: { status, message } }
function checkRefundRequest({ order, item, refunds, body, now = new Date() }) {
  const fail = (status, message) => ({ error: { status, message } });
  if (!order || !item) return fail(404, 'Order item not found');
  if (order.status !== 'delivered') return fail(409, 'Only delivered products can be returned');
  if (!withinRefundWindow(order.created_at, now)) {
    return fail(409, `Products can only be returned within ${REFUND_WINDOW_DAYS} days of purchase`);
  }

  const input = body && typeof body === 'object' ? body : {};
  const quantity = input.quantity === undefined ? Number(item.quantity) : Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0) return fail(400, 'Quantity must be a whole number above 0');

  const left = returnableQuantity(item, refunds);
  if (left === 0) return fail(409, 'A return was already requested for this product');
  if (quantity > left) return fail(400, `You can return at most ${left} of this product`);

  if (input.reason !== undefined && input.reason !== null && typeof input.reason !== 'string') {
    return fail(400, 'Reason must be text');
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length > MAX_REASON_LENGTH) return fail(400, `Reason must be at most ${MAX_REASON_LENGTH} characters`);

  return { quantity, amount: refundAmount(item.unit_price, quantity), reason: reason || null };
}

module.exports = {
  REFUND_WINDOW_DAYS,
  MAX_REASON_LENGTH,
  DELIVERY_STATUSES,
  NEXT_STATUS,
  canCancel,
  canMoveTo,
  refundDeadline,
  withinRefundWindow,
  requestedQuantity,
  returnableQuantity,
  refundAmount,
  checkRefundRequest,
};
