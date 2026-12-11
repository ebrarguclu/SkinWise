// Uses the shared client (secret key) on purpose: orders, order_items and
// cart_items have no RLS policies for users, so a user client cannot write them.
const supabase = require('../config/supabaseClient');

function serverError(res, error) {
  console.error('Order error:', error);
  return res.status(500).json({ error: 'Internal server error' });
}

// Money is added up in kuruş/cents so 0.1 + 0.2 style rounding errors cannot happen.
const toCents = (value) => Math.round(Number(value) * 100);
const fromCents = (cents) => cents / 100;

// The order is made in two steps so that checkout (POST /payments) can ask the
// mock bank in between: first check the cart and work out the total, then ask
// the bank, and only save the order when the payment is approved.
// Both steps return { error: { status, body } } when something is wrong.

// Step 1: reads the cart, checks stock and the address, and works out the total.
// Nothing is saved yet.
const MAX_ADDRESS_LENGTH = 500; // DP-44

async function prepareOrder(userId, deliveryAddress) {
  const fail = (status, body) => ({ error: { status, body } });
  const dbFail = (error) => {
    console.error('Order error:', error);
    return fail(500, { error: 'Internal server error' });
  };

  if (deliveryAddress !== undefined && deliveryAddress !== null && typeof deliveryAddress !== 'string') {
    return fail(400, { error: 'Delivery address must be text' });
  }
  if (typeof deliveryAddress === 'string' && deliveryAddress.trim().length > MAX_ADDRESS_LENGTH) {
    return fail(400, { error: `Delivery address must be at most ${MAX_ADDRESS_LENGTH} characters` });
  }

  // 1) Read the cart
  const { data: cart, error: cartError } = await supabase
    .from('cart_items')
    .select('product_id, quantity')
    .eq('user_id', userId);
  if (cartError) return dbFail(cartError);
  if (!cart || cart.length === 0) return fail(400, { error: 'Your cart is empty' });

  // 2) Read the current price and stock of every product in the cart
  const productIds = cart.map((item) => item.product_id);
  const { data: products, error: productError } = await supabase
    .from('product_catalog')
    .select('id, name, final_price, stock')
    .in('id', productIds);
  if (productError) return dbFail(productError);

  const productById = new Map((products || []).map((p) => [p.id, p]));
  const lines = [];
  for (const item of cart) {
    const product = productById.get(item.product_id);
    if (!product) {
      return fail(400, { error: 'A product in your cart is no longer available', productId: item.product_id });
    }
    if (item.quantity > product.stock) {
      return fail(409, {
        error: `Only ${product.stock} of "${product.name}" left in stock`,
        productId: product.id,
        available: product.stock,
      });
    }
    lines.push({
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      unitPriceCents: toCents(product.final_price),
    });
  }

  // 3) Delivery address: the one sent with the order, otherwise the profile address
  let address = typeof deliveryAddress === 'string' ? deliveryAddress.trim() : '';
  if (!address) {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('address')
      .eq('id', userId)
      .maybeSingle();
    if (profileError) return dbFail(profileError);
    address = (profile && profile.address ? profile.address : '').trim();
  }
  if (!address) return fail(400, { error: 'Please add a delivery address' });

  const totalCents = lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);
  return { lines, address, totalCents, total: fromCents(totalCents) };
}

// Step 2: saves the prepared order and its items and empties the cart.
// Returns { order } with the body that is sent to the frontend.
async function saveOrder(userId, { lines, address, totalCents }) {
  const dbFail = (error) => {
    console.error('Order error:', error);
    return { error: { status: 500, body: { error: 'Internal server error' } } };
  };

  // 4) Create the order. status is not sent: the column default 'processing' is used.
  const { data: order, error: orderError } = await supabase
    .from('orders')
    .insert({ user_id: userId, total_amount: fromCents(totalCents), delivery_address: address })
    .select('id, status, total_amount, delivery_address, created_at')
    .single();
  if (orderError) return dbFail(orderError);

  // 5) Save the items with the price paid
  const { error: itemsError } = await supabase
    .from('order_items')
    .insert(lines.map((line) => ({
      order_id: order.id,
      product_id: line.productId,
      quantity: line.quantity,
      unit_price: fromCents(line.unitPriceCents),
    })));
  if (itemsError) {
    // Do not leave an order without items behind
    await supabase.from('orders').delete().eq('id', order.id);
    return dbFail(itemsError);
  }

  // 6) Empty the cart. The order already exists, so a failure here is only logged.
  const { error: clearError } = await supabase.from('cart_items').delete().eq('user_id', userId);
  if (clearError) console.error('Order created but the cart could not be emptied:', clearError);

  return {
    order: {
      id: order.id,
      status: order.status,
      totalAmount: Number(order.total_amount),
      deliveryAddress: order.delivery_address,
      createdAt: order.created_at,
      items: lines.map((line) => ({
        productId: line.productId,
        name: line.name,
        quantity: line.quantity,
        unitPrice: fromCents(line.unitPriceCents),
      })),
    },
  };
}

// POST /orders   body: { deliveryAddress?: string }
// Turns the logged-in user's cart (cart_items) into an order:
// - every item is saved with the price paid now (final_price, discount included)
// - the order starts as 'processing'
// - the cart is emptied afterwards
// Checkout uses POST /payments instead, which also asks the mock bank.
// Stock is lowered only by checkout (POST /payments, DP-41), after the stock check
// and before the card is charged.
async function createOrder(req, res) {
  // user_id comes only from the token, never from the body
  const userId = req.user.id;
  const { deliveryAddress } = req.body || {};

  const prepared = await prepareOrder(userId, deliveryAddress);
  if (prepared.error) return res.status(prepared.error.status).json(prepared.error.body);

  const saved = await saveOrder(userId, prepared);
  if (saved.error) return res.status(saved.error.status).json(saved.error.body);
  return res.status(201).json(saved.order);
}

// GET /orders
// Order history of the logged-in user: newest first, each order with its date,
// items (with the price paid) and total.
async function getMyOrders(req, res) {
  // user_id comes only from the token: a user can never see someone else's orders
  const userId = req.user.id;

  const { data, error } = await supabase
    .from('orders')
    .select('id, status, total_amount, delivery_address, created_at, '
      + 'order_items(product_id, quantity, unit_price, id, products(name, image_url, emoji), '
      + 'refund_requests(id, status, quantity, refund_amount, created_at))')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) return serverError(res, error);

  const orders = (data || []).map((order) => ({
    id: order.id,
    status: order.status,
    totalAmount: Number(order.total_amount),
    deliveryAddress: order.delivery_address,
    createdAt: order.created_at,
    items: (order.order_items || []).map((item) => ({
      productId: item.product_id,
      name: item.products ? item.products.name : 'Product no longer available',
      imageUrl: item.products ? item.products.image_url : null,
      emoji: item.products ? item.products.emoji : null,
      quantity: item.quantity,
      unitPrice: Number(item.unit_price),
      // Madde 16: the line id is needed to ask for a return, and earlier requests are shown
      orderItemId: item.id,
      refunds: (item.refund_requests || []).map((r) => ({
        id: r.id,
        status: r.status,
        quantity: r.quantity,
        refundAmount: Number(r.refund_amount),
        createdAt: r.created_at,
      })),
    })),
  }));

  return res.status(200).json(orders);
}

module.exports = { createOrder, getMyOrders, prepareOrder, saveOrder };
