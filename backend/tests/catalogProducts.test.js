// Product manager: add, edit and remove products (requirements 9 and 12, Jira DP-74).
// Runs the real Express app over HTTP with an in-memory Supabase, so the routes, the role
// check, the input rules and the controller are tested together.
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);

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

beforeEach(() => {
  fake.reset({
    categories: [{ id: 1, name: 'Serums', slug: 'serum', icon: '✨' }, { id: 2, name: 'Masks', slug: 'mask', icon: '🌿' }],
    products: [
      { id: 3, category_id: 1, name: 'Niacinamide Serum', brand: 'PureLab', model: '30 ml', serial_number: 'S-3', description: 'd', price: 20, cost: 8, discount_rate: 0, stock: 5, warranty_status: 'w', distributor: 'x', is_active: true, badges: [], emoji: '✨' },
      { id: 7, category_id: 1, name: 'Vitamin C Serum', brand: 'PureLab', model: '30 ml', serial_number: 'S-7', description: 'd', price: 10, cost: null, discount_rate: 0, stock: 2, warranty_status: 'w', distributor: 'x', is_active: true, badges: [], emoji: '✨' },
    ],
    orders: [{ id: 50, user_id: 'u-ayse', status: 'delivered', total_amount: 40, delivery_address: 'Tuzla', created_at: '2026-12-01T10:00:00Z' }],
    order_items: [{ id: 500, order_id: 50, product_id: 3, quantity: 2, unit_price: 20 }],
    cart_items: [], wishlist_items: [], refund_requests: [], invoices: [],
  });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test' });
  fake.addUser('t-pm', { id: 'u-pm', email: 'pm@example.test', role: 'product_manager' });
  fake.addUser('t-sm', { id: 'u-sm', email: 'sm@example.test', role: 'sales_manager' });
  fake.addUser('t-agent', { id: 'u-agent', email: 'agent@example.test', role: 'support_agent' });
});

async function call(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const PRODUCTS = '/admin/catalog/products';
const row = (id) => fake.db.products.find((p) => p.id === id);
const newProduct = {
  name: 'Eye Cream', brand: 'Dermia', model: '15 ml', serialNumber: 'S-9', description: 'Light eye cream.', categoryId: 2,
  price: 24.5, cost: 9, stock: 3, warrantyStatus: 'Expires 2028-01-01', distributor: 'Dermia Inc.',
};

describe('only product managers can change products', () => {
  const requests = [
    ['GET', PRODUCTS],
    ['POST', PRODUCTS, newProduct],
    ['PATCH', `${PRODUCTS}/3`, { name: 'Hacked' }],
    ['PATCH', `${PRODUCTS}/3/stock`, { change: 5 }],
    ['DELETE', `${PRODUCTS}/3`],
  ];
  const people = [['a guest', null, 401], ['a customer', 't-ayse', 403], ['a sales manager', 't-sm', 403], ['a support agent', 't-agent', 403]];

  test.each(people)('%s is refused on every endpoint', async (who, token, status) => {
    const before = JSON.stringify(fake.db.products);
    for (const [method, path, body] of requests) {
      expect([method, path, (await call(method, path, token, body)).status]).toEqual([method, path, status]);
    }
    expect(JSON.stringify(fake.db.products)).toBe(before); // nothing changed
  });
});

describe('add a product', () => {
  test('saves every field of requirement 9 and the store shows it', async () => {
    const created = await call('POST', PRODUCTS, 't-pm', newProduct);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ ...newProduct, category: 'Masks', discountRate: 0, isActive: true });

    const inStore = await call('GET', `/products/${created.body.id}`);
    expect(inStore.status).toBe(200);
    expect(inStore.body).toMatchObject({
      name: 'Eye Cream', model: '15 ml', serial_number: 'S-9', description: 'Light eye cream.', stock: 3, price: 24.5,
      warranty_status: 'Expires 2028-01-01', distributor: 'Dermia Inc.',
    });
  });

  test.each(['name', 'brand', 'model', 'serialNumber', 'description', 'categoryId', 'price', 'warrantyStatus', 'distributor'])(
    'is refused without %s', async (field) => {
      const res = await call('POST', PRODUCTS, 't-pm', { ...newProduct, [field]: undefined });
      expect(res.status).toBe(400);
      expect(res.body.error).toBeTruthy();
      expect(fake.db.products).toHaveLength(2);
    },
  );

  test('an empty cost is saved as empty (reports then use 50% of the price)', async () => {
    const res = await call('POST', PRODUCTS, 't-pm', { ...newProduct, cost: null });
    expect(res.status).toBe(201);
    expect(res.body.cost).toBeNull();
  });

  test('the same label twice is kept once', async () => {
    const res = await call('POST', PRODUCTS, 't-pm', { ...newProduct, badges: ['Vegan', ' Vegan ', 'Hydrating'] });
    expect(res.body.badges).toEqual(['Vegan', 'Hydrating']);
  });

  test('a used serial number names the product that has it', async () => {
    const res = await call('POST', PRODUCTS, 't-pm', { ...newProduct, serialNumber: 'S-7' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('This serial number is already used by “Vitamin C Serum” (#7)');
  });

  test('the serial number of a removed product is explained too', async () => {
    await call('DELETE', `${PRODUCTS}/7`, 't-pm');
    const res = await call('POST', PRODUCTS, 't-pm', { ...newProduct, serialNumber: 'S-7' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Vitamin C Serum.*removed from the store/);
  });
});

describe('edit a product', () => {
  test('changes only the fields that were sent', async () => {
    const res = await call('PATCH', `${PRODUCTS}/3`, 't-pm', { name: 'Niacinamide 10% Serum', categoryId: 2 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Niacinamide 10% Serum', category: 'Masks', brand: 'PureLab', price: 20, stock: 5 });
  });

  test('cannot take the serial number of another product, but can keep its own', async () => {
    const taken = await call('PATCH', `${PRODUCTS}/3`, 't-pm', { serialNumber: 'S-7' });
    expect(taken.status).toBe(409);
    expect(taken.body.error).toMatch(/Vitamin C Serum/);
    expect(row(3).serial_number).toBe('S-3');
    expect((await call('PATCH', `${PRODUCTS}/3`, 't-pm', { serialNumber: 'S-3', name: 'New' })).status).toBe(200);
  });

  test.each(['abc', '0', '-3', '999', '99999999999999999999'])('id %s is "not found"', async (id) => {
    expect((await call('PATCH', `${PRODUCTS}/${id}`, 't-pm', { name: 'X' })).status).toBe(404);
    expect((await call('DELETE', `${PRODUCTS}/${id}`, 't-pm')).status).toBe(404);
  });
});

describe('remove a product', () => {
  test('it leaves the store, the manager list and carts, but old orders still show it', async () => {
    fake.db.cart_items.push({ user_id: 'u-ayse', product_id: 3, quantity: 1 });
    expect((await call('DELETE', `${PRODUCTS}/3`, 't-pm')).status).toBe(204);

    expect(row(3).is_active).toBe(false); // deactivated, not deleted
    expect((await call('GET', '/products/3')).status).toBe(404);
    expect((await call('GET', '/products')).body.map((p) => p.id)).toEqual([7]);
    expect((await call('GET', PRODUCTS, 't-pm')).body.map((p) => p.id)).toEqual([7]);
    expect(fake.db.cart_items).toHaveLength(0);

    const orders = await call('GET', '/orders', 't-ayse');
    expect(orders.status).toBe(200);
    expect(JSON.stringify(orders.body)).toContain('Niacinamide Serum');
  });

  test('a removed product cannot be put in a cart, edited or removed again', async () => {
    await call('DELETE', `${PRODUCTS}/3`, 't-pm');
    expect((await call('POST', '/cart', 't-ayse', { productId: 3, quantity: 1 })).status).toBeGreaterThanOrEqual(400);
    expect((await call('PATCH', `${PRODUCTS}/3`, 't-pm', { name: 'Back' })).status).toBe(404);
    expect((await call('DELETE', `${PRODUCTS}/3`, 't-pm')).status).toBe(404);
  });
});
