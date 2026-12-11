// Revenue, cost and profit between two dates (Madde 11). Pure functions.
//
// - Revenue: what customers paid for orders placed in the range (cancelled orders do not count).
// - Cost: the product's cost set by the product manager, or 50% of the price paid when
//   no cost was given (the default the requirement allows).
// - Approved refunds are taken off on the day they were approved: the money goes back
//   (less revenue) and the product goes back to stock (its cost is taken off too).
// Everything is added up in cents. Days are Istanbul days (UTC+3, no summer time).

const ISTANBUL_OFFSET = '+03:00';
const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

const toCents = (value) => Math.round(Number(value) * 100);
const fromCents = (cents) => cents / 100;

// "2026-12-01" -> a Date at 00:00 Istanbul time, or null when it is not a real day
function startOfDay(text) {
  if (typeof text !== 'string' || !DATE_FORMAT.test(text)) return null;
  const date = new Date(`${text}T00:00:00${ISTANBUL_OFFSET}`);
  if (Number.isNaN(date.getTime())) return null;
  // 2026-02-31 becomes 3 March in JS: reject it
  return istanbulDay(date) === text ? date : null;
}

// Date -> "2026-12-01" in Istanbul time
function istanbulDay(value) {
  const shifted = new Date(new Date(value).getTime() + 3 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

// Checks ?from=&to= (both days included). -> { start, end, days } or { error }
// end is the first moment AFTER the range, so queries use created_at >= start and < end.
function parseRange(from, to) {
  const start = startOfDay(from);
  const last = startOfDay(to);
  if (!start || !last) return { error: 'Dates must be real days written as YYYY-MM-DD' };
  if (last < start) return { error: 'The end date must be on or after the start date' };
  const end = new Date(last.getTime() + DAY_MS);
  const count = Math.round((end - start) / DAY_MS);
  if (count > MAX_DAYS) return { error: `The range can be at most ${MAX_DAYS} days` };
  const days = [];
  for (let i = 0; i < count; i += 1) days.push(istanbulDay(new Date(start.getTime() + i * DAY_MS)));
  return { start, end, days };
}

// Cost of one piece: the product's cost, or half of the price paid
function unitCostCents(unitPrice, productCost) {
  if (productCost !== null && productCost !== undefined && productCost !== '') return toCents(productCost);
  return Math.round(toCents(unitPrice) / 2);
}

const one = (value) => (Array.isArray(value) ? value[0] : value);

// orders:  [{ created_at, status, order_items: [{ quantity, unit_price, products: { cost } }] }]
// refunds: [{ decided_at, quantity, refund_amount, order_items: { unit_price, products: { cost } } }]
// -> { totals: { revenue, cost, profit, orders, refunds }, days: [{ date, revenue, cost, profit }] }
function revenueReport({ days, orders = [], refunds = [] }) {
  const byDay = new Map(days.map((d) => [d, { revenue: 0, cost: 0 }]));
  let orderCount = 0;
  let refundCount = 0;

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const bucket = byDay.get(istanbulDay(order.created_at));
    if (!bucket) continue;
    orderCount += 1;
    for (const item of order.order_items || []) {
      const product = one(item.products);
      bucket.revenue += toCents(item.unit_price) * item.quantity;
      bucket.cost += unitCostCents(item.unit_price, product ? product.cost : null) * item.quantity;
    }
  }

  for (const refund of refunds) {
    const bucket = byDay.get(istanbulDay(refund.decided_at));
    if (!bucket) continue;
    refundCount += 1;
    const item = one(refund.order_items) || {};
    const product = one(item.products);
    bucket.revenue -= toCents(refund.refund_amount);
    bucket.cost -= unitCostCents(item.unit_price, product ? product.cost : null) * refund.quantity;
  }

  let revenue = 0;
  let cost = 0;
  const dayRows = days.map((date) => {
    const b = byDay.get(date);
    revenue += b.revenue;
    cost += b.cost;
    return { date, revenue: fromCents(b.revenue), cost: fromCents(b.cost), profit: fromCents(b.revenue - b.cost) };
  });

  return {
    totals: {
      revenue: fromCents(revenue),
      cost: fromCents(cost),
      profit: fromCents(revenue - cost),
      orders: orderCount,
      refunds: refundCount,
    },
    days: dayRows,
  };
}

module.exports = { parseRange, istanbulDay, startOfDay, unitCostCents, revenueReport, MAX_DAYS };
