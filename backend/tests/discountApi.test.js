// Discount endpoint (DP-86): POST /admin/sales/discounts { productIds, rate }.
// Real Express app over HTTP with the in-memory Supabase (tests/helpers/fakeSupabase.js).
// The emails of DP-87 are tested in discountEmails.test.js.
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

const product = (id, over = {}) => ({
  id, category_id: 1, name: `Product ${id}`, brand: 'B', model: 'M', serial_number: `S-${id}`, description: 'd',
  price: 20, cost: 8, discount_rate: 0, stock: 5, warranty_status: 'w', distributor: 'x', is_active: true, badges: [], ...over,
});

beforeEach(() => {
  sendMail.mockReset();
  sendMail.mockResolvedValue({});
  fake.reset({
    categories: [{ id: 1, name: 'Serums', slug: 'serum', icon: '✨' }],
    products: [
      product(3, { name: 'Niacinamide Serum', price: 20 }),
      product(7, { name: 'Vitamin C Serum', price: 10, discount_rate: 10 }),
      product(9, { name: 'Old Cream', price: 5, is_active: false }),
      product(11, { name: 'Peptide Serum', price: 17.99 }),
    ],
    wishlist_items: [],
  });
  fake.addUser('t-sm', { id: 'u-sm', email: 'sm@example.test', role: 'sales_manager' });
  fake.addUser('t-pm', { id: 'u-pm', email: 'pm@example.test', role: 'product_manager' });
  fake.addUser('t-agent', { id: 'u-agent', email: 'agent@example.test', role: 'support_agent' });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test', name: 'Ayse' });
});
afterEach(() => jest.restoreAllMocks());

async function call(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const setDiscount = (body, token = 't-sm') => call('POST', '/admin/sales/discounts', token, body);
const rateOf = (id) => fake.db.products.find((p) => p.id === id).discount_rate;
const rates = () => fake.db.products.map((p) => [p.id, p.discount_rate]);
const flush = () => new Promise((resolve) => setImmediate(resolve));

// Fails the n-th query on a table with a database error, other queries work as normal.
function failQuery(table, n) {
  const realFrom = fake.client.from;
  let count = 0;
  const failing = {};
  const chain = new Proxy(failing, {
    get: (_t, method) => (method === 'then'
      ? (resolve) => resolve({ data: null, error: { message: 'secret-db-detail' } })
      : () => chain),
  });
  jest.spyOn(fake.client, 'from').mockImplementation((name) => (name === table && ++count === n ? chain : realFrom(name)));
}

describe('who may set a discount', () => {
  test('a request without a login gets 401 and nothing changes', async () => {
    const before = rates();
    const res = await setDiscount({ productIds: [3], rate: 20 }, null);
    expect(res.status).toBe(401);
    expect(rates()).toEqual(before);
  });

  test('a customer, a product manager and a support agent get 403 and nothing changes', async () => {
    const before = rates();
    for (const token of ['t-ayse', 't-pm', 't-agent']) {
      const res = await setDiscount({ productIds: [3], rate: 20 }, token);
      expect(res.status).toBe(403);
    }
    expect(rates()).toEqual(before);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('a sales manager can set a discount', async () => {
    const res = await setDiscount({ productIds: [3], rate: 20 });
    expect(res.status).toBe(200);
    expect(rateOf(3)).toBe(20);
  });
});

describe('the rate and the product list are checked (400, nothing saved)', () => {
  test.each([
    [-1], [100], [100.5], [150], ['20'], ['abc'], [null], [true], [[20]], [12.345], [undefined],
  ])('rate %j is refused', async (rate) => {
    const before = rates();
    const res = await setDiscount({ productIds: [3], rate });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/rate/i);
    expect(rates()).toEqual(before);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test.each([
    [undefined], [[]], ['3'], [3], [{ 0: 3 }], [[0]], [[-1]], [[1.5]], [['3']], [[3, 'x']], [[null]],
  ])('productIds %j is refused', async (productIds) => {
    const before = rates();
    const res = await setDiscount({ productIds, rate: 20 });
    expect(res.status).toBe(400);
    expect(rates()).toEqual(before);
  });

  test('more than 200 products in one request is refused', async () => {
    const res = await setDiscount({ productIds: Array.from({ length: 201 }, (_, i) => i + 1), rate: 20 });
    expect(res.status).toBe(400);
  });

  test('a request without a body is refused with 400', async () => {
    const res = await call('POST', '/admin/sales/discounts', 't-sm');
    expect(res.status).toBe(400);
  });

  test('99.99 percent is the highest rate allowed', async () => {
    expect((await setDiscount({ productIds: [3], rate: 99.99 })).status).toBe(200);
    expect(rateOf(3)).toBe(99.99);
    expect((await setDiscount({ productIds: [3], rate: 99.999 })).status).toBe(400);
  });

  test('a list of 200 products passes the check (and is then 404 because they do not exist)', async () => {
    const res = await setDiscount({ productIds: Array.from({ length: 200 }, (_, i) => i + 1), rate: 5 });
    expect(res.status).toBe(404);
  });

  test('the same id twice counts once', async () => {
    const res = await setDiscount({ productIds: [3, 3], rate: 20 });
    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(1);
  });
});

describe('products that are not on sale (404, nothing saved)', () => {
  test('an unknown product id', async () => {
    const before = rates();
    const res = await setDiscount({ productIds: [999], rate: 20 });
    expect(res.status).toBe(404);
    expect(rates()).toEqual(before);
  });

  test('an inactive product', async () => {
    const res = await setDiscount({ productIds: [9], rate: 20 });
    expect(res.status).toBe(404);
    expect(rateOf(9)).toBe(0);
  });

  test('one unknown id in a list stops the whole change, even for the valid products', async () => {
    const before = rates();
    const res = await setDiscount({ productIds: [3, 7, 999], rate: 20 });
    expect(res.status).toBe(404);
    expect(rates()).toEqual(before);
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe('the new price', () => {
  test('the answer has the new price of every chosen product, rounded to cents (17.99 at 20% is 14.39)', async () => {
    const res = await setDiscount({ productIds: [11, 3], rate: 20 });
    const byId = Object.fromEntries(res.body.products.map((p) => [p.id, p]));

    expect(res.status).toBe(200);
    expect(byId[11]).toEqual({ id: 11, name: 'Peptide Serum', price: 17.99, discountRate: 20, finalPrice: 14.39 });
    expect(byId[3]).toEqual({ id: 3, name: 'Niacinamide Serum', price: 20, discountRate: 20, finalPrice: 16 });
  });

  test('only the chosen products get the new rate, and the base price never changes', async () => {
    await setDiscount({ productIds: [3], rate: 25 });
    expect(rateOf(3)).toBe(25);
    expect(rateOf(7)).toBe(10);
    expect(rateOf(11)).toBe(0);
    expect(fake.db.products.find((p) => p.id === 3).price).toBe(20);
  });

  test('rate 0 ends the discount and the customer pays the full price again', async () => {
    const res = await setDiscount({ productIds: [7], rate: 0 });
    expect(res.status).toBe(200);
    expect(res.body.products[0]).toMatchObject({ discountRate: 0, price: 10, finalPrice: 10 });
    expect(rateOf(7)).toBe(0);
  });

  test('setting the same rate again changes nothing', async () => {
    await setDiscount({ productIds: [3], rate: 20 });
    const again = await setDiscount({ productIds: [3], rate: 20 });
    expect(again.status).toBe(200);
    expect(again.body.products[0].finalPrice).toBe(16);
    expect(rateOf(3)).toBe(20);
  });

  test('the sales price list shows the same price the answer gave', async () => {
    const res = await setDiscount({ productIds: [11], rate: 20 });
    const list = await call('GET', '/admin/sales/products', 't-sm');
    const row = list.body.find((p) => p.id === 11);
    expect(row.finalPrice).toBe(res.body.products[0].finalPrice);
    expect(row.discountRate).toBe(20);
  });
});

describe('database errors', () => {
  test.each([
    ['reading the products', 1],
    ['saving the discount', 2],
  ])('an error while %s gives a generic 500, is logged, and sends no email', async (_what, nth) => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    failQuery('products', nth);

    const res = await setDiscount({ productIds: [3], rate: 20 });
    await flush();

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(JSON.stringify(res.body)).not.toContain('secret-db-detail');
    expect(logged).toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
    logged.mockRestore();
  });
});
