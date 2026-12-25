// Product manager: add and remove categories (requirement 12, Jira DP-75).
// Real Express app over HTTP with an in-memory Supabase.
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);

const fake = require('./helpers/fakeSupabase');
const app = require('../src/app');
const { slugify, cleanCategory, findSameCategory } = require('../src/lib/productRules');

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
      { id: 3, category_id: 1, name: 'Niacinamide Serum', serial_number: 'S-3', price: 20, stock: 5, is_active: true, badges: [] },
      { id: 4, category_id: 1, name: 'Old Serum', serial_number: 'S-4', price: 20, stock: 5, is_active: false, badges: [] },
    ],
  });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test' });
  fake.addUser('t-pm', { id: 'u-pm', email: 'pm@example.test', role: 'product_manager' });
  fake.addUser('t-sm', { id: 'u-sm', email: 'sm@example.test', role: 'sales_manager' });
});

async function call(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const CATEGORIES = '/admin/catalog/categories';
const add = (body) => call('POST', CATEGORIES, 't-pm', body);

describe('add a category', () => {
  test('with name, slug and icon; the store menu shows it at once', async () => {
    const res = await add({ name: 'Eye Care', slug: 'eyes', icon: '👁️' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Eye Care', slug: 'eyes', icon: '👁️', productCount: 0 });

    const menu = await call('GET', '/categories'); // what the home page and the Shop page read
    expect(menu.body.map((c) => c.slug)).toEqual(['serum', 'mask', 'eyes']);
  });

  test('without a slug it is made from the name', async () => {
    expect((await add({ name: 'Lip  Care' })).body).toMatchObject({ name: 'Lip Care', slug: 'lip-care', icon: '🧴' });
  });

  test.each(['Serums', 'serums', ' SERUMS '])('%p is refused because "Serums" exists', async (name) => {
    const res = await add({ name });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('The category “Serums” (serum) already exists');
    expect(fake.db.categories).toHaveLength(2);
  });

  test('a used slug is refused and the message names the category that has it', async () => {
    const res = await add({ name: 'Night Care', slug: 'mask' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Masks/);
  });

  test.each([
    [{ name: '' }, /name is required/],
    [{ name: 'x'.repeat(51) }, /at most 50/],
    [{ name: 'Eye Care', slug: 'Eye Care' }, /small letters/],
    [{ name: 'Eye Care', slug: 'a'.repeat(51) }, /Slug must be at most 50/],
    [{ name: '日本' }, /Type a slug/],
  ])('%j is refused with a clear reason', async (body, message) => {
    const res = await add(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
  });

  test('a name in another alphabet works when a slug is typed', async () => {
    expect((await add({ name: '日本', slug: 'japan' })).status).toBe(201);
  });

  test('only product managers can add or remove categories', async () => {
    for (const [token, status] of [[null, 401], ['t-ayse', 403], ['t-sm', 403]]) {
      expect((await call('POST', CATEGORIES, token, { name: 'Eye Care' })).status).toBe(status);
      expect((await call('DELETE', `${CATEGORIES}/2`, token)).status).toBe(status);
    }
    expect(fake.db.categories).toHaveLength(2);
  });
});

describe('remove a category', () => {
  test('a category that still has products cannot be removed', async () => {
    const res = await call('DELETE', `${CATEGORIES}/1`, 't-pm');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Move or remove the products/);
    expect(fake.db.categories.map((c) => c.id)).toEqual([1, 2]);
  });

  test('an empty category is removed and leaves the store menu', async () => {
    expect((await call('DELETE', `${CATEGORIES}/2`, 't-pm')).status).toBe(204);
    expect((await call('GET', '/categories')).body.map((c) => c.slug)).toEqual(['serum']);
    expect((await call('DELETE', `${CATEGORIES}/2`, 't-pm')).status).toBe(404); // already gone
  });

  test('the list counts only products that are on sale', async () => {
    const res = await call('GET', CATEGORIES, 't-pm');
    expect(res.body.map((c) => [c.slug, c.productCount])).toEqual([['serum', 1], ['mask', 0]]);
  });
});

describe('slug rules', () => {
  test.each([
    ['Göz Bakımı', 'goz-bakimi'],
    ['Yağlı Cilt', 'yagli-cilt'],
    ['GÜNEŞ KREMİ', 'gunes-kremi'],
    ['Sun Care & Après', 'sun-care-apres'],
    ['Fuß', 'fuss'],
    ['--- ', ''],
  ])('%p becomes %p', (name, slug) => expect(slugify(name)).toBe(slug));

  test('a cut slug does not end with a dash', () => {
    expect(slugify(`${'a'.repeat(49)} bcd`)).toBe('a'.repeat(49));
  });

  test('every slug passes the check of the store and the database', () => {
    expect(cleanCategory({ name: 'Göz Bakımı' }).values.slug).toMatch(/^[a-z0-9-]+$/);
  });

  test('findSameCategory compares names without upper/lower case', () => {
    const list = [{ name: 'Serums', slug: 'serum' }];
    expect(findSameCategory(list, { name: 'sErUmS', slug: 'x' })).toBe(list[0]);
    expect(findSameCategory(list, { name: 'Other', slug: 'serum' })).toBe(list[0]);
    expect(findSameCategory(list, { name: 'Serum Sets', slug: 'serum-sets' })).toBeNull();
    expect(findSameCategory(null, { name: 'A', slug: 'a' })).toBeNull();
  });
});
