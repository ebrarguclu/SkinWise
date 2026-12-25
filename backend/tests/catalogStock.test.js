// Product manager: change the stock (requirement 12, Jira DP-76).
// Real Express app over HTTP with an in-memory Supabase.
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);

const fake = require('./helpers/fakeSupabase');
const app = require('../src/app');
const { MAX_STOCK } = require('../src/lib/productRules');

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
    categories: [{ id: 1, name: 'Serums', slug: 'serum', icon: '✨' }],
    products: [
      { id: 3, category_id: 1, name: 'Niacinamide Serum', price: 20, stock: 5, is_active: true, badges: [] },
      { id: 4, category_id: 1, name: 'Peptide Serum', price: 20, stock: 0, is_active: true, badges: [] },
      { id: 5, category_id: 1, name: 'Old Serum', price: 20, stock: 8, is_active: false, badges: [] },
    ],
  });
  fake.addUser('t-pm', { id: 'u-pm', email: 'pm@example.test', role: 'product_manager' });
});

async function changeStock(id, change) {
  const res = await fetch(`${baseUrl}/admin/catalog/products/${id}/stock`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer t-pm', 'Content-Type': 'application/json' },
    body: JSON.stringify({ change }),
  });
  return { status: res.status, body: await res.json() };
}
const stockOf = (id) => fake.db.products.find((p) => p.id === id).stock;

test('a delivery adds stock, and the store shows the new number', async () => {
  expect(await changeStock(4, 12)).toEqual({ status: 200, body: { id: 4, stock: 12 } });
  const inStore = await (await fetch(`${baseUrl}/products/4`)).json();
  expect(inStore.stock).toBe(12);
});

test('the last pieces can be removed, but never more than there are', async () => {
  expect((await changeStock(3, -6))).toEqual({ status: 409, body: { error: 'Only 5 in stock, cannot remove 6' } });
  expect(stockOf(3)).toBe(5);
  expect((await changeStock(3, -5)).body).toEqual({ id: 3, stock: 0 });
  expect((await changeStock(3, -1))).toEqual({ status: 409, body: { error: 'This product is already out of stock' } });
  expect(stockOf(3)).toBe(0);
});

test('changes sent at the same moment never go below 0', async () => {
  const results = await Promise.all([changeStock(3, -2), changeStock(3, -2), changeStock(3, -2)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 200, 409]);
  expect(stockOf(3)).toBe(1);
});

test('the stock has an upper limit, also when it is reached in steps', async () => {
  expect((await changeStock(3, MAX_STOCK - 5)).body.stock).toBe(MAX_STOCK);
  const tooMany = await changeStock(3, 1);
  expect(tooMany.status).toBe(409);
  expect(tooMany.body.error).toBe(`Stock can be at most ${MAX_STOCK}. There are ${MAX_STOCK} now, so you can add up to 0.`);
  expect(stockOf(3)).toBe(MAX_STOCK);
});

test.each([0, 2.5, '3', null, MAX_STOCK + 1])('change %p is refused with 400', async (change) => {
  expect((await changeStock(3, change)).status).toBe(400);
  expect(stockOf(3)).toBe(5);
});

test.each([5, 999, 'abc'])('product %p (removed or unknown) is "not found"', async (id) => {
  expect((await changeStock(id, 1)).status).toBe(404);
  expect(stockOf(5)).toBe(8);
});
