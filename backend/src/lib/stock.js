// Stock after payment (Sprint 3, Jira DP-41 and DP-42, Safiye - Catalog & Search).
//
// The stock is lowered by the database function reserve_stock (see
// supabase/migrations/2026-12-04_stock_after_payment.sql). It checks and lowers the
// stock in one step and locks the product row, so two customers can never buy the
// last item at the same time: the second one gets "out of stock" and pays nothing.
const supabase = require('../config/supabaseClient');

// Order lines { productId, quantity } -> the format the SQL functions read
const toRpcItems = (lines) => lines.map((line) => ({ product_id: line.productId, quantity: line.quantity }));

// Reads the { product_id, available } the database sends with OUT_OF_STOCK
function outOfStockInfo(error) {
  try {
    const info = JSON.parse(error.details);
    return { productId: Number(info.product_id), available: Math.max(Number(info.available) || 0, 0) };
  } catch {
    return null;
  }
}

// Lowers the stock of every line. All lines or none.
// -> { ok: true }
// -> { error: { status: 409, body } } when a product does not have enough stock left
// -> { error: { status: 500, body } } for any other database error
async function reserveStock(lines) {
  const { error } = await supabase.rpc('reserve_stock', { p_items: toRpcItems(lines) });
  if (!error) return { ok: true };

  if (error.message === 'OUT_OF_STOCK') {
    const info = outOfStockInfo(error);
    const line = info && lines.find((l) => l.productId === info.productId);
    const name = line ? line.name : 'a product in your cart';
    const available = info ? info.available : 0;
    return {
      error: {
        status: 409,
        body: {
          error: available > 0
            ? `Only ${available} of "${name}" left in stock`
            : `"${name}" just sold out`,
          productId: info ? info.productId : undefined,
          available,
        },
      },
    };
  }

  console.error('Stock error:', error);
  return { error: { status: 500, body: { error: 'Internal server error' } } };
}

// Gives the stock back (bank declined, or the order could not be saved).
// Never throws: a failure is only logged, the customer already got her answer.
async function releaseStock(lines) {
  const { error } = await supabase.rpc('release_stock', { p_items: toRpcItems(lines) });
  if (error) console.error('Stock could not be given back:', error);
  return !error;
}

module.exports = { reserveStock, releaseStock, toRpcItems };
