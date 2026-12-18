// The remaining requirements through the real Express app over HTTP, with an in-memory
// Supabase (tests/helpers/fakeSupabase.js): role checks, cancel, returns, refunds,
// order status, stock, discounts, wishlist, profile and chat files.
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);
jest.mock('../src/lib/mailer', () => ({ sendMail: jest.fn(async () => ({})) }));

const fake = require('./helpers/fakeSupabase');
const { sendMail } = require('../src/lib/mailer');
const app = require('../src/app');

let server;
let baseUrl;
beforeAll(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();

beforeEach(() => {
  sendMail.mockClear();
  fake.reset({
    categories: [{ id: 1, name: 'Serums', slug: 'serum', icon: '✨' }, { id: 2, name: 'Empty', slug: 'empty', icon: '🧴' }],
    products: [
      { id: 3, category_id: 1, name: 'Niacinamide Serum', brand: 'PureLab', model: 'NS', serial_number: 'S-3', description: 'd', price: 20, cost: 8, discount_rate: 0, stock: 5, warranty_status: 'w', distributor: 'x', is_active: true, badges: [] },
      { id: 7, category_id: 1, name: 'Vitamin C Serum', brand: 'PureLab', model: 'VC', serial_number: 'S-7', description: 'd', price: 10, cost: null, discount_rate: 0, stock: 2, warranty_status: 'w', distributor: 'x', is_active: true, badges: [] },
    ],
    orders: [
      { id: 50, user_id: 'u-ayse', status: 'processing', total_amount: 40, delivery_address: 'Tuzla', created_at: daysAgo(1) },
      { id: 51, user_id: 'u-ayse', status: 'delivered', total_amount: 30, delivery_address: 'Tuzla', created_at: daysAgo(5) },
      { id: 52, user_id: 'u-ayse', status: 'delivered', total_amount: 10, delivery_address: 'Tuzla', created_at: daysAgo(40) },
    ],
    order_items: [
      { id: 500, order_id: 50, product_id: 3, quantity: 2, unit_price: 20 },
      { id: 510, order_id: 51, product_id: 7, quantity: 3, unit_price: 10 },
      { id: 520, order_id: 52, product_id: 7, quantity: 1, unit_price: 10 },
    ],
    refund_requests: [],
    // Card payments of orders 50 and 51 (mock bank refunds, DP-82)
    payments: [
      { id: 900, order_id: 50, amount: 40, refunded_amount: 0, card_last4: '4242', card_hash: 'h', status: 'approved' },
      { id: 901, order_id: 51, amount: 30, refunded_amount: 0, card_last4: '4242', card_hash: 'h', status: 'approved' },
    ],
    wishlist_items: [],
    cart_items: [],
    invoices: [],
    chat_conversations: [],
    chat_messages: [],
  });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test', name: 'Ayse' });
  fake.addUser('t-mert', { id: 'u-mert', email: 'mert@example.test', name: 'Mert' });
  fake.addUser('t-pm', { id: 'u-pm', email: 'pm@example.test', role: 'product_manager' });
  fake.addUser('t-sm', { id: 'u-sm', email: 'sm@example.test', role: 'sales_manager' });
  fake.addUser('t-agent', { id: 'u-agent', email: 'agent@example.test', role: 'support_agent' });
});

async function call(method, path, token, body, headers = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (Buffer.isBuffer(body)) payload = body;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${baseUrl}${path}`, { method, headers: h, body: payload });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, body: data, headers: res.headers };
}

const product = (id) => fake.db.products.find((p) => p.id === id);

describe('roles are not mixed (Madde 17)', () => {
  test.each([
    ['GET', '/admin/catalog/products', 't-ayse', 403],
    ['GET', '/admin/catalog/products', 't-sm', 403],
    ['GET', '/admin/sales/revenue?from=2026-12-01&to=2026-12-02', 't-pm', 403],
    ['GET', '/admin/sales/refunds', 't-agent', 403],
    ['GET', '/admin/invoices?from=2026-12-01&to=2026-12-02', 't-ayse', 403],
    ['PATCH', '/admin/deliveries/orders/50/status', 't-sm', 403],
    ['GET', '/wishlist', null, 401],
    ['GET', '/admin/sales/products', null, 401],
  ])('%s %s as %s -> %i', async (method, path, token, status) => {
    expect((await call(method, path, token, method === 'PATCH' ? { status: 'in_transit' } : undefined)).status).toBe(status);
  });

  test('both managers can see invoices', async () => {
    expect((await call('GET', '/admin/invoices?from=2026-01-01&to=2026-12-31', 't-pm')).status).toBe(200);
    expect((await call('GET', '/admin/invoices?from=2026-01-01&to=2026-12-31', 't-sm')).status).toBe(200);
  });
});

describe('cancel an order (Madde 14)', () => {
  test('a processing order is cancelled and its products go back to stock', async () => {
    const res = await call('POST', '/orders/50/cancel', 't-ayse');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 50, status: 'cancelled', refundedAmount: 40,
      cardRefund: { refunded: true, amount: 40, cardLast4: '4242' },
    });
    expect(product(3).stock).toBe(7);
    // The mock bank paid the whole order back to the card and the customer is emailed
    expect(fake.db.payments.find((p) => p.order_id === 50)).toMatchObject({ refunded_amount: 40, status: 'refunded' });
    await new Promise((r) => setImmediate(r));
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'ayse@example.test', subject: expect.stringContaining('#50 was cancelled'), text: expect.stringContaining('card ending in 4242'),
    }));
  });

  test('a delivered order cannot be cancelled, and nobody can cancel someone else\'s order', async () => {
    expect((await call('POST', '/orders/51/cancel', 't-ayse')).status).toBe(409);
    expect((await call('POST', '/orders/50/cancel', 't-mert')).status).toBe(404);
    expect(fake.db.orders.find((o) => o.id === 50).status).toBe('processing');
  });
});

describe('returns and refunds (Madde 16)', () => {
  test('a delivered product is returned, approved once, put back in stock and the customer is emailed', async () => {
    const asked = await call('POST', '/orders/51/items/510/refund', 't-ayse', { quantity: 2, reason: 'Too strong' });
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ quantity: 2, refundAmount: 20, status: 'requested' });

    const waiting = await call('GET', '/admin/sales/refunds?status=requested', 't-sm');
    expect(waiting.body).toHaveLength(1);
    expect(waiting.body[0]).toMatchObject({ customer: 'Ayse', orderId: 51, product: { id: 7, name: 'Vitamin C Serum' } });

    const approved = await call('PATCH', `/admin/sales/refunds/${asked.body.id}`, 't-sm', { action: 'approve' });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');
    expect(approved.body.cardRefund).toEqual({ refunded: true, amount: 20, cardLast4: '4242' });
    expect(fake.db.payments.find((p) => p.order_id === 51)).toMatchObject({ refunded_amount: 20, status: 'partially_refunded' });
    expect(product(7).stock).toBe(4);
    await new Promise((r) => setImmediate(r));
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ayse@example.test', subject: expect.stringContaining('$20.00') }));

    const again = await call('PATCH', `/admin/sales/refunds/${asked.body.id}`, 't-sm', { action: 'reject' });
    expect(again.status).toBe(409);
    expect(product(7).stock).toBe(4);
  });

  test('not more than was bought, not before delivery, not after 30 days, not someone else\'s', async () => {
    expect((await call('POST', '/orders/51/items/510/refund', 't-ayse', { quantity: 4 })).status).toBe(400);
    expect((await call('POST', '/orders/50/items/500/refund', 't-ayse', {})).status).toBe(409);
    expect((await call('POST', '/orders/52/items/520/refund', 't-ayse', {})).status).toBe(409);
    expect((await call('POST', '/orders/51/items/510/refund', 't-mert', {})).status).toBe(404);
  });

  test('order history shows the line id and the return requests', async () => {
    await call('POST', '/orders/51/items/510/refund', 't-ayse', { quantity: 1 });
    const res = await call('GET', '/orders', 't-ayse');
    const line = res.body.find((o) => o.id === 51).items[0];
    expect(line.orderItemId).toBe(510);
    expect(line.refunds).toEqual([expect.objectContaining({ status: 'requested', quantity: 1, refundAmount: 10 })]);
  });
});

describe('product manager (Madde 12)', () => {
  test('moves an order forward one step at a time', async () => {
    expect((await call('PATCH', '/admin/deliveries/orders/50/status', 't-pm', { status: 'delivered' })).status).toBe(409);
    const res = await call('PATCH', '/admin/deliveries/orders/50/status', 't-pm', { status: 'in_transit' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('in_transit');
    expect((await call('PATCH', '/admin/deliveries/orders/50/status', 't-pm', { status: 'processing' })).status).toBe(400);
  });

  test('adds and removes stock without ever going below 0', async () => {
    expect((await call('PATCH', '/admin/catalog/products/3/stock', 't-pm', { change: 10 })).body).toEqual({ id: 3, stock: 15 });
    expect((await call('PATCH', '/admin/catalog/products/3/stock', 't-pm', { change: -4 })).body).toEqual({ id: 3, stock: 11 });
    const tooMany = await call('PATCH', '/admin/catalog/products/3/stock', 't-pm', { change: -50 });
    expect(tooMany.status).toBe(409);
    expect(product(3).stock).toBe(11);
  });

  test('adds a product, edits it, and takes it off sale', async () => {
    const created = await call('POST', '/admin/catalog/products', 't-pm', {
      name: 'Eye Cream', brand: 'Dermia', model: 'EC', serialNumber: 'S-9', description: 'Light.', categoryId: 1,
      price: 24.5, stock: 3, warrantyStatus: 'None', distributor: 'Dermia', cost: 9,
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Eye Cream', price: 24.5, cost: 9, stock: 3, category: 'Serums' });

    expect((await call('PATCH', `/admin/catalog/products/${created.body.id}`, 't-pm', { price: 1 })).status).toBe(400);
    expect((await call('PATCH', `/admin/catalog/products/${created.body.id}`, 't-pm', { name: 'Eye Gel' })).body.name).toBe('Eye Gel');

    fake.db.wishlist_items.push({ user_id: 'u-ayse', product_id: created.body.id });
    expect((await call('DELETE', `/admin/catalog/products/${created.body.id}`, 't-pm')).status).toBe(204);
    expect(product(created.body.id).is_active).toBe(false);
    expect(fake.db.wishlist_items).toHaveLength(0);
  });

  test('a category with products cannot be deleted; an empty one can', async () => {
    expect((await call('DELETE', '/admin/catalog/categories/1', 't-pm')).status).toBe(409);
    expect((await call('DELETE', '/admin/catalog/categories/2', 't-pm')).status).toBe(204);
    const created = await call('POST', '/admin/catalog/categories', 't-pm', { name: 'Eye Care', icon: '👁️' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Eye Care', slug: 'eye-care', productCount: 0 });
    expect((await call('POST', '/admin/catalog/categories', 't-pm', { name: 'Eye Care' })).status).toBe(409);
  });
});

describe('sales manager (Madde 11)', () => {
  test('a discount sets the new price and emails the wishlist owners', async () => {
    fake.db.wishlist_items.push({ user_id: 'u-ayse', product_id: 3 }, { user_id: 'u-mert', product_id: 7 });
    const res = await call('POST', '/admin/sales/discounts', 't-sm', { productIds: [3], rate: 25 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ products: [{ id: 3, name: 'Niacinamide Serum', price: 20, discountRate: 25, finalPrice: 15 }], notified: 1 });
    expect(product(3).discount_rate).toBe(25);
    await new Promise((r) => setImmediate(r));
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: 'ayse@example.test', subject: expect.stringContaining('25% off') });
  });

  test('ending a discount sends no email; a new price is saved', async () => {
    fake.db.wishlist_items.push({ user_id: 'u-ayse', product_id: 3 });
    product(3).discount_rate = 10;
    expect((await call('POST', '/admin/sales/discounts', 't-sm', { productIds: [3], rate: 0 })).body.notified).toBe(0);
    expect(sendMail).not.toHaveBeenCalled();
    expect((await call('PATCH', '/admin/sales/products/3/price', 't-sm', { price: 22.5 })).body).toMatchObject({ price: 22.5, finalPrice: 22.5 });
  });

  test('the revenue report adds up orders without cancelled ones', async () => {
    const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    const from = new Date(Date.now() - 45 * DAY + 3 * 3600 * 1000).toISOString().slice(0, 10);
    fake.db.orders.push({ id: 53, user_id: 'u-ayse', status: 'cancelled', total_amount: 99, delivery_address: 'x', created_at: daysAgo(2) });
    fake.db.order_items.push({ id: 530, order_id: 53, product_id: 3, quantity: 5, unit_price: 20 });
    const res = await call('GET', `/admin/sales/revenue?from=${from}&to=${today}`, 't-sm');
    expect(res.status).toBe(200);
    // 2 x 20 (cost 8 each) + 3 x 10 + 1 x 10 (cost 50% = 5 each)
    expect(res.body.totals).toEqual({ revenue: 80, cost: 36, profit: 44, orders: 3, refunds: 0 });
    expect((await call('GET', '/admin/sales/revenue?from=2026-12-05&to=2026-12-01', 't-sm')).status).toBe(400);
  });

  test('invoices in a range get their number, and a manager can download any invoice PDF', async () => {
    const list = await call('GET', '/admin/invoices?from=2020-01-01&to=2030-12-31', 't-sm');
    expect(list.status).toBe(400); // more than 366 days
    const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    const from = new Date(Date.now() - 10 * DAY).toISOString().slice(0, 10);
    const res = await call('GET', `/admin/invoices?from=${from}&to=${today}`, 't-sm');
    expect(res.body.map((r) => r.orderId).sort()).toEqual([50, 51]);
    expect(res.body[0].invoiceNumber).toMatch(/^INV-\d{4}-0000\d\d$/);
    const pdf = await call('GET', '/admin/invoices/51/pdf', 't-pm');
    expect(pdf.status).toBe(200);
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('wishlist and profile (Madde 14)', () => {
  test('add, list and remove; adding twice is fine', async () => {
    expect((await call('POST', '/wishlist', 't-ayse', { productId: 3 })).status).toBe(201);
    expect((await call('POST', '/wishlist', 't-ayse', { productId: 3 })).status).toBe(200);
    expect((await call('POST', '/wishlist', 't-ayse', { productId: 999 })).status).toBe(404);
    const list = await call('GET', '/wishlist', 't-ayse');
    expect(list.body).toEqual([expect.objectContaining({ productId: 3, product: expect.objectContaining({ name: 'Niacinamide Serum' }) })]);
    expect((await call('GET', '/wishlist', 't-mert')).body).toEqual([]);
    expect((await call('DELETE', '/wishlist/3', 't-ayse')).status).toBe(204);
    expect((await call('GET', '/wishlist', 't-ayse')).body).toEqual([]);
  });

  test('the profile saves tax ID and home address but never the role', async () => {
    const res = await call('PATCH', '/auth/me', 't-ayse', { taxId: '12345678901', address: 'Kadikoy, Istanbul', role: 'sales_manager' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: 'ayse@example.test', taxId: '12345678901', address: 'Kadikoy, Istanbul', role: 'customer' });
    expect((await call('PATCH', '/auth/me', 't-ayse', { taxId: 'abc' })).status).toBe(400);
  });
});

describe('chat files and customer details (Madde 13)', () => {
  const pdf = Buffer.from('%PDF-1.7\nhello');

  async function claimedChat() {
    const chat = await call('POST', '/chat/conversations', 't-ayse', {});
    await call('POST', `/chat/conversations/${chat.body.id}/messages`, 't-ayse', { body: 'Help with my order' });
    await call('POST', `/chat/conversations/${chat.body.id}/claim`, 't-agent');
    return chat.body.id;
  }

  test('a customer sends a PDF; the agent sees it and downloads the same file', async () => {
    const id = await claimedChat();
    const sent = await call('POST', `/chat/conversations/${id}/attachments?name=invoice.pdf&body=My%20invoice`, 't-ayse', pdf, { 'Content-Type': 'application/pdf' });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ body: 'My invoice', attachment: { name: 'invoice.pdf', type: 'application/pdf', kind: 'file', size: pdf.length } });

    const messages = await call('GET', `/chat/conversations/${id}/messages`, 't-agent');
    expect(messages.body.find((m) => m.attachment)).toBeTruthy();

    const file = await call('GET', `/chat/conversations/${id}/messages/${sent.body.id}/attachment`, 't-agent');
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.compare(file.body, pdf)).toBe(0);

    expect((await call('GET', `/chat/conversations/${id}/messages/${sent.body.id}/attachment`, 't-mert')).status).toBe(404);
  });

  test('a fake file type is refused', async () => {
    const id = await claimedChat();
    const res = await call('POST', `/chat/conversations/${id}/attachments?name=x.png`, 't-ayse', Buffer.from('not a png'), { 'Content-Type': 'image/png' });
    expect(res.status).toBe(415);
  });

  test('the agent of the chat sees the customer\'s orders, cart and wishlist; others do not', async () => {
    fake.db.cart_items.push({ user_id: 'u-ayse', product_id: 7, quantity: 1 });
    fake.db.wishlist_items.push({ user_id: 'u-ayse', product_id: 3 });
    const id = await claimedChat();
    const res = await call('GET', `/chat/conversations/${id}/customer`, 't-agent');
    expect(res.status).toBe(200);
    expect(res.body.customer).toMatchObject({ name: 'Ayse', email: 'ayse@example.test' });
    expect(res.body.orders.map((o) => o.status)).toEqual(expect.arrayContaining(['processing', 'delivered']));
    expect(res.body.cart).toEqual([expect.objectContaining({ name: 'Vitamin C Serum', quantity: 1 })]);
    expect(res.body.wishlist).toEqual([expect.objectContaining({ name: 'Niacinamide Serum' })]);
    expect(JSON.stringify(res.body)).not.toContain('tax');
    expect((await call('GET', `/chat/conversations/${id}/customer`, 't-ayse')).status).toBe(403);
  });
});
