// Wishlist emails after a discount (DP-87): who is emailed, and what happens when
// the mail server, an email lookup or the wishlist fails.
// Real Express app over HTTP, in-memory Supabase, mail sending mocked (no SMTP).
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
const wish = (userId, productId) => fake.db.wishlist_items.push({ user_id: userId, product_id: productId });

beforeEach(() => {
  sendMail.mockReset();
  sendMail.mockResolvedValue({});
  fake.reset({
    categories: [{ id: 1, name: 'Serums', slug: 'serum', icon: '✨' }],
    products: [
      product(3, { name: 'Niacinamide Serum', price: 20 }),
      product(5, { name: 'Retinol Serum', price: 50, discount_rate: 10 }),
      product(6, { name: 'Azelaic Serum', price: 40, discount_rate: 30 }),
      product(7, { name: 'Vitamin C Serum', price: 10 }),
    ],
    wishlist_items: [],
  });
  fake.addUser('t-sm', { id: 'u-sm', email: 'sm@example.test', role: 'sales_manager' });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test', name: 'Ayse Yilmaz' });
  fake.addUser('t-mert', { id: 'u-mert', email: 'mert@example.test', name: 'Mert Kaya' });
});
afterEach(() => jest.restoreAllMocks());

async function setDiscount(body) {
  const res = await fetch(`${baseUrl}/admin/sales/discounts`, {
    method: 'POST',
    headers: { Authorization: 'Bearer t-sm', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

// Emails go out in the background, so wait for them before checking.
const flush = () => new Promise((resolve) => setImmediate(resolve));
const mails = () => sendMail.mock.calls.map(([message]) => message);
const recipients = () => mails().map((m) => m.to).sort();

describe('who gets an email', () => {
  test('a new discount (0 to 25 percent) emails the wishlist owner with the new and the old price', async () => {
    wish('u-ayse', 3);
    const res = await setDiscount({ productIds: [3], rate: 25 });
    await flush();

    expect(res.status).toBe(200);
    expect(mails()).toHaveLength(1);
    expect(mails()[0]).toMatchObject({ to: 'ayse@example.test', subject: 'Niacinamide Serum is now 25% off at SkinWise' });
    expect(mails()[0].text).toContain('New price: $15.00 (was $20.00).');
  });

  test('a bigger discount than before (10 to 25 percent) emails; "was" is the old discounted price', async () => {
    wish('u-ayse', 5);
    await setDiscount({ productIds: [5], rate: 25 });
    await flush();

    expect(mails()).toHaveLength(1);
    expect(mails()[0].text).toContain('New price: $37.50 (was $45.00).');
  });

  test('a smaller discount (30 to 10 percent) saves the rate but sends no email', async () => {
    wish('u-ayse', 6);
    const res = await setDiscount({ productIds: [6], rate: 10 });
    await flush();

    expect(res.status).toBe(200);
    expect(fake.db.products.find((p) => p.id === 6).discount_rate).toBe(10);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('the same rate again sends no email', async () => {
    wish('u-ayse', 5);
    const res = await setDiscount({ productIds: [5], rate: 10 });
    await flush();

    expect(res.status).toBe(200);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('ending a discount (rate 0) sends no email and notifies nobody', async () => {
    wish('u-ayse', 5);
    const res = await setDiscount({ productIds: [5], rate: 0 });
    await flush();

    expect(res.body.notified).toBe(0);
    expect(sendMail).not.toHaveBeenCalled();
  });

  // Count semantics are not pinned on purpose: only the simple single-owner case is checked.
  test('one wishlist owner of a raised product is counted as notified: 1', async () => {
    wish('u-ayse', 3);
    const res = await setDiscount({ productIds: [3], rate: 25 });
    await flush();
    expect(res.body.notified).toBe(1);
  });

  test('a product that nobody has in the wishlist sends no email', async () => {
    const res = await setDiscount({ productIds: [3], rate: 25 });
    await flush();

    expect(res.status).toBe(200);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('in a mixed request only the owners of the raised product are emailed, not those of the lowered one', async () => {
    wish('u-ayse', 3); // 0 -> 20: raised
    wish('u-mert', 6); // 30 -> 20: lowered
    await setDiscount({ productIds: [3, 6], rate: 20 });
    await flush();

    expect(recipients()).toEqual(['ayse@example.test']);
  });

  test('owners of products that are not in the request are not emailed', async () => {
    wish('u-ayse', 3);
    wish('u-mert', 7);
    await setDiscount({ productIds: [3], rate: 20 });
    await flush();

    expect(recipients()).toEqual(['ayse@example.test']);
  });
});

describe('several owners and several products', () => {
  test('two owners of one product each get their own email, greeted by their own name', async () => {
    wish('u-ayse', 3);
    wish('u-mert', 3);
    await setDiscount({ productIds: [3], rate: 20 });
    await flush();

    expect(recipients()).toEqual(['ayse@example.test', 'mert@example.test']);
    const byTo = Object.fromEntries(mails().map((m) => [m.to, m]));
    expect(byTo['ayse@example.test'].text.startsWith('Hi Ayse Yilmaz,')).toBe(true);
    expect(byTo['mert@example.test'].text.startsWith('Hi Mert Kaya,')).toBe(true);
  });

  test('one owner with two raised products gets one email for each product', async () => {
    wish('u-ayse', 3);
    wish('u-ayse', 7);
    await setDiscount({ productIds: [3, 7], rate: 20 });
    await flush();

    expect(recipients()).toEqual(['ayse@example.test', 'ayse@example.test']);
    expect(mails().map((m) => m.subject).sort()).toEqual([
      'Niacinamide Serum is now 20% off at SkinWise',
      'Vitamin C Serum is now 20% off at SkinWise',
    ]);
  });
});

describe('when something goes wrong, the discount stays saved', () => {
  test('an owner whose email cannot be found (no account, or an empty email) is skipped; the others are emailed', async () => {
    fake.addUser('t-empty', { id: 'u-empty', email: '', name: 'No Email' });
    wish('u-ghost', 3); // has no account at all
    wish('u-empty', 3);
    wish('u-ayse', 3);
    const res = await setDiscount({ productIds: [3], rate: 20 });
    await flush();

    expect(res.status).toBe(200);
    expect(recipients()).toEqual(['ayse@example.test']);
  });

  test('an email lookup that throws is logged and skipped; the next owner is still emailed', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(fake.client.auth.admin, 'getUserById').mockImplementationOnce(async () => { throw new Error('auth service down'); });
    wish('u-ayse', 3); // looked up first, so this lookup throws
    wish('u-mert', 3);
    const res = await setDiscount({ productIds: [3], rate: 20 });
    await flush();

    expect(res.status).toBe(200);
    expect(recipients()).toEqual(['mert@example.test']);
    expect(logged).toHaveBeenCalledWith('Could not read the email of a user:', 'auth service down');
    logged.mockRestore();
  });

  test('a mail server that fails still gives 200; the discount is saved and the next owner is still emailed', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    sendMail.mockRejectedValueOnce(new Error('smtp down'));
    wish('u-ayse', 3);
    wish('u-mert', 3);
    const res = await setDiscount({ productIds: [3], rate: 20 });
    await flush();

    expect(res.status).toBe(200);
    expect(fake.db.products.find((p) => p.id === 3).discount_rate).toBe(20);
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('was not sent'), 'smtp down');
    logged.mockRestore();
  });

  test('the answer does not wait for the emails (a slow mail server never delays the manager)', async () => {
    let release;
    sendMail.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    wish('u-ayse', 3);

    const res = await setDiscount({ productIds: [3], rate: 20 }); // returns while the send is still open
    expect(res.status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1);

    release({});
    await flush();
  });

  test('a wishlist that cannot be read gives 200, keeps the discount, sends no email and is logged', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    const realFrom = fake.client.from;
    const failing = new Proxy({}, {
      get: (_t, method) => (method === 'then'
        ? (resolve) => resolve({ data: null, error: { message: 'wishlist unavailable' } })
        : () => failing),
    });
    jest.spyOn(fake.client, 'from').mockImplementation((table) => (table === 'wishlist_items' ? failing : realFrom(table)));
    wish('u-ayse', 3);

    const res = await setDiscount({ productIds: [3], rate: 20 });
    await flush();

    expect(res.status).toBe(200);
    expect(res.body.products[0]).toMatchObject({ id: 3, discountRate: 20, finalPrice: 16 });
    expect(fake.db.products.find((p) => p.id === 3).discount_rate).toBe(20);
    expect(sendMail).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith('Discount saved but the wishlists could not be read:', 'wishlist unavailable');
    logged.mockRestore();
  });
});
