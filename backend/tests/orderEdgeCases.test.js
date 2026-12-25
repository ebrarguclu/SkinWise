// Edge cases for cancelling orders (DP-83, Madde 14), returns (DP-84, Madde 16) and
// invoices between two dates (DP-85, Madde 11), through the real Express app over HTTP
// with the in-memory Supabase from tests/helpers/fakeSupabase.js.
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);
jest.mock('../src/lib/mailer', () => ({ sendMail: jest.fn(async () => ({})) }));

const fake = require('./helpers/fakeSupabase');
const app = require('../src/app');

let server;
let baseUrl;
beforeAll(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

beforeEach(() => {
  fake.reset({
    products: [
      { id: 3, name: 'Niacinamide Serum', price: 20, stock: 5, is_active: true },
      { id: 7, name: 'Vitamin C Serum', price: 10, stock: 2, is_active: true },
    ],
    orders: [
      { id: 50, user_id: 'u-ayse', status: 'processing', total_amount: 50, delivery_address: 'Tuzla', created_at: ago(DAY) },
      { id: 51, user_id: 'u-ayse', status: 'delivered', total_amount: 24, delivery_address: 'Tuzla', created_at: ago(5 * DAY) },
      { id: 53, user_id: 'u-ayse', status: 'in_transit', total_amount: 10, delivery_address: 'Tuzla', created_at: ago(2 * DAY) },
      { id: 54, user_id: 'u-ayse', status: 'cancelled', total_amount: 10, delivery_address: 'Tuzla', created_at: ago(3 * DAY) },
    ],
    order_items: [
      { id: 500, order_id: 50, product_id: 3, quantity: 2, unit_price: 20 },
      { id: 501, order_id: 50, product_id: 7, quantity: 1, unit_price: 10 },
      { id: 510, order_id: 51, product_id: 7, quantity: 3, unit_price: 8 }, // bought at a discount
      { id: 530, order_id: 53, product_id: 7, quantity: 1, unit_price: 10 },
      { id: 540, order_id: 54, product_id: 7, quantity: 1, unit_price: 10 },
    ],
    refund_requests: [],
    invoices: [],
  });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test', name: 'Ayse' });
  fake.addUser('t-mert', { id: 'u-mert', email: 'mert@example.test', name: 'Mert' });
  fake.addUser('t-sm', { id: 'u-sm', email: 'sm@example.test', role: 'sales_manager' });
  fake.addUser('t-pm', { id: 'u-pm', email: 'pm@example.test', role: 'product_manager' });
  fake.addUser('t-agent', { id: 'u-agent', email: 'agent@example.test', role: 'support_agent' });
});

async function call(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}

const stock = (id) => fake.db.products.find((p) => p.id === id).stock;
const orderStatus = (id) => fake.db.orders.find((o) => o.id === id).status;
const setOrderDate = (id, iso) => { fake.db.orders.find((o) => o.id === id).created_at = iso; };

describe('cancel an order: edge cases (DP-83)', () => {
  test('every product of the order goes back to stock', async () => {
    const res = await call('POST', '/orders/50/cancel', 't-ayse');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 50, status: 'cancelled', refundedAmount: 50 });
    expect(stock(3)).toBe(7);
    expect(stock(7)).toBe(3);
  });

  test('cancelling twice: the second time is refused and the stock is not given back twice', async () => {
    await call('POST', '/orders/50/cancel', 't-ayse');
    const again = await call('POST', '/orders/50/cancel', 't-ayse');
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ status: 'cancelled' });
    expect(stock(3)).toBe(7);
  });

  test('an order in transit cannot be cancelled', async () => {
    const res = await call('POST', '/orders/53/cancel', 't-ayse');
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'Only orders that are still processing can be cancelled', status: 'in_transit' });
    expect(orderStatus(53)).toBe('in_transit');
  });

  test('a wrong id, a missing order and no login', async () => {
    expect((await call('POST', '/orders/abc/cancel', 't-ayse')).status).toBe(404);
    expect((await call('POST', '/orders/0/cancel', 't-ayse')).status).toBe(404);
    expect((await call('POST', '/orders/999/cancel', 't-ayse')).status).toBe(404);
    expect((await call('POST', '/orders/50/cancel')).status).toBe(401);
    expect(orderStatus(50)).toBe('processing');
  });

  test('a cancelled order stays in the order history with its new status', async () => {
    await call('POST', '/orders/50/cancel', 't-ayse');
    const history = await call('GET', '/orders', 't-ayse');
    expect(history.body.find((o) => o.id === 50)).toMatchObject({ status: 'cancelled' });
  });
});

describe('returns: edge cases (DP-84)', () => {
  const ask = (body, order = 51, item = 510, token = 't-ayse') => call('POST', `/orders/${order}/items/${item}/refund`, token, body);

  test('still possible one minute before the 30 days end', async () => {
    setOrderDate(51, ago(30 * DAY - MINUTE));
    expect((await ask({ quantity: 1 })).status).toBe(201);
  });

  test('refused one minute after the 30 days', async () => {
    setOrderDate(51, ago(30 * DAY + MINUTE));
    const res = await ask({ quantity: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Products can only be returned within 30 days of purchase');
  });

  test('wrong quantities are refused', async () => {
    for (const quantity of [0, -1, 1.5, 'abc', null]) {
      expect((await ask({ quantity })).status).toBe(400);
    }
    expect(fake.db.refund_requests).toHaveLength(0);
  });

  test('a reason must be text of at most 500 characters', async () => {
    expect((await ask({ quantity: 1, reason: 42 })).status).toBe(400);
    expect((await ask({ quantity: 1, reason: 'x'.repeat(501) })).status).toBe(400);
    const ok = await ask({ quantity: 1, reason: `  ${'x'.repeat(500)}  ` });
    expect(ok.status).toBe(201);
    expect(fake.db.refund_requests[0].reason).toHaveLength(500);
  });

  test('pieces can be returned in parts, but not more than were bought', async () => {
    expect((await ask({ quantity: 1 })).status).toBe(201);
    expect((await ask({ quantity: 2 })).status).toBe(201);
    const extra = await ask({ quantity: 1 });
    expect(extra.status).toBe(409);
    expect(extra.body.error).toBe('A return was already requested for this product');
  });

  test('after a rejection the same pieces can be asked for again', async () => {
    const first = await ask({});
    await call('PATCH', `/admin/sales/refunds/${first.body.id}`, 't-sm', { action: 'reject' });
    expect(stock(7)).toBe(2); // a rejected return does not go back to stock
    expect((await ask({})).status).toBe(201);
  });

  test('the refund is the discounted price that was paid, not today\'s price', async () => {
    const res = await ask({ quantity: 3 });
    expect(res.body).toMatchObject({ quantity: 3, refundAmount: 24 });
  });

  test('cancelled and in-transit orders cannot be returned', async () => {
    expect((await ask({}, 54, 540)).status).toBe(409);
    expect((await ask({}, 53, 530)).status).toBe(409);
  });

  test('an item of another order, another customer\'s item, and no login', async () => {
    expect((await ask({}, 51, 500)).status).toBe(404); // item 500 belongs to order 50
    expect((await ask({}, 51, 510, 't-mert')).status).toBe(404);
    expect((await call('POST', '/orders/51/items/510/refund', undefined, {})).status).toBe(401);
  });

  test('only the sales manager decides, and only once', async () => {
    const asked = await ask({ quantity: 2 });
    expect((await call('PATCH', `/admin/sales/refunds/${asked.body.id}`, 't-ayse', { action: 'approve' })).status).toBe(403);
    expect((await call('PATCH', `/admin/sales/refunds/${asked.body.id}`, 't-sm', { action: 'maybe' })).status).toBe(400);
    expect((await call('PATCH', `/admin/sales/refunds/${asked.body.id}`, 't-sm', { action: 'approve' })).status).toBe(200);
    expect((await call('PATCH', `/admin/sales/refunds/${asked.body.id}`, 't-sm', { action: 'approve' })).status).toBe(409);
    expect(stock(7)).toBe(4); // given back once
  });
});

describe('invoices between two dates: edge cases (DP-85)', () => {
  const list = (from, to, token = 't-sm') => call('GET', `/admin/invoices?from=${from}&to=${to}`, token);

  test('wrong dates are refused', async () => {
    expect((await list('2026-12-10', '2026-12-01')).status).toBe(400); // end before start
    expect((await list('2026/12/01', '2026-12-10')).status).toBe(400); // wrong format
    expect((await list('2026-02-31', '2026-03-01')).status).toBe(400); // no such day
    expect((await call('GET', '/admin/invoices', 't-sm')).status).toBe(400); // missing
    expect((await list('2025-01-01', '2026-12-31')).status).toBe(400); // more than 366 days
  });

  test('customers and support agents cannot see invoices; no login gets 401', async () => {
    expect((await list('2026-12-01', '2026-12-10', 't-ayse')).status).toBe(403);
    expect((await list('2026-12-01', '2026-12-10', 't-agent')).status).toBe(403);
    expect((await call('GET', '/admin/invoices?from=2026-12-01&to=2026-12-10')).status).toBe(401);
    expect((await call('GET', '/admin/invoices/50/pdf', 't-ayse')).status).toBe(403);
  });

  test('days are Istanbul days and both ends are included', async () => {
    setOrderDate(50, '2026-12-10T21:30:00Z'); // 11 Dec, 00:30 in Istanbul
    setOrderDate(51, '2026-12-11T20:59:00Z'); // 11 Dec, 23:59 in Istanbul
    setOrderDate(53, '2026-12-11T21:00:00Z'); // 12 Dec, 00:00 in Istanbul
    setOrderDate(54, '2026-12-01T00:00:00Z');

    const oneDay = await list('2026-12-11', '2026-12-11');
    expect(oneDay.status).toBe(200);
    expect(oneDay.body.map((r) => r.orderId).sort()).toEqual([50, 51]);
    expect((await list('2026-12-10', '2026-12-10')).body).toEqual([]);
  });

  test('cancelled orders are listed with their status, newest first', async () => {
    setOrderDate(50, '2026-12-05T10:00:00Z');
    setOrderDate(54, '2026-12-06T10:00:00Z');
    const res = await list('2026-12-05', '2026-12-06');
    expect(res.body.map((r) => [r.orderId, r.status])).toEqual([[54, 'cancelled'], [50, 'processing']]);
  });

  test('opening the list twice does not make a second invoice for an order', async () => {
    setOrderDate(50, '2026-12-05T10:00:00Z');
    const first = await list('2026-12-05', '2026-12-05');
    const second = await list('2026-12-05', '2026-12-05');
    expect(second.body[0].invoiceNumber).toBe(first.body[0].invoiceNumber);
    expect(fake.db.invoices.filter((i) => i.order_id === 50)).toHaveLength(1);
  });

  test('the PDF of a missing or wrong order is 404', async () => {
    expect((await call('GET', '/admin/invoices/999/pdf', 't-sm')).status).toBe(404);
    expect((await call('GET', '/admin/invoices/abc/pdf', 't-sm')).status).toBe(404);
    expect((await call('GET', '/admin/invoices/999', 't-pm')).status).toBe(404);
  });
});
