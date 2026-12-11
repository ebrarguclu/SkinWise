// Delivery list (DP-62): real Express app over HTTP, Supabase faked.

const mockUsers = {
  'token-customer': { id: 'customer-id', role: 'customer' },
  'token-sales': { id: 'sales-id', role: 'sales_manager' },
  'token-agent': { id: 'agent-id', role: 'support_agent' },
  'token-manager': { id: 'manager-id', role: 'product_manager' },
};

const mockState = { result: null };
const mockCalls = { tables: [], chains: [] };

jest.mock('../src/config/supabaseClient', () => ({
  from: (table) => {
    mockCalls.tables.push(table);
    const calls = [];
    mockCalls.chains.push(calls);
    const chain = new Proxy({}, {
      get(_t, method) {
        if (method === 'then') {
          return (resolve, reject) => Promise.resolve(mockState.result).then(resolve, reject);
        }
        return (...args) => { calls.push([method, ...args]); return chain; };
      },
    });
    return chain;
  },
}));

jest.mock('../src/config/supabaseFactory', () => ({
  createAuthClient: () => ({
    auth: {
      getUser: async (token) => (mockUsers[token]
        ? { data: { user: { id: mockUsers[token].id } }, error: null }
        : { data: { user: null }, error: { message: 'invalid JWT' } }),
    },
  }),
  // The role lookup runs on the user client (profiles of the caller only).
  createUserClient: (token) => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: { role: mockUsers[token].role }, error: null }),
      };
      return chain;
    },
  }),
}));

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
  mockState.result = { data: [], error: null };
  mockCalls.tables.length = 0;
  mockCalls.chains.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

async function get(path, token = 'token-manager') {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const res = await fetch(baseUrl + path, { headers });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const row = (over = {}) => ({
  id: 41,
  order_id: 17,
  quantity: 3,
  unit_price: '19.99',
  products: { id: 3, name: 'Niacinamide Serum' },
  orders: {
    status: 'processing',
    delivery_address: 'Tuzla, Istanbul',
    created_at: '2026-12-01T10:00:00Z',
    profiles: { full_name: 'Ada Yilmaz' },
  },
  ...over,
});

const called = (...c) => mockCalls.chains[0].some((x) => JSON.stringify(x) === JSON.stringify(c));
const callsOf = (method) => mockCalls.chains[0].filter(([m]) => m === method);

describe('access control', () => {
  test('no token or a bad token gets 401 and nothing is read', async () => {
    expect((await get('/admin/deliveries', null)).status).toBe(401);
    expect((await get('/admin/deliveries', 'nope')).status).toBe(401);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test.each(['token-customer', 'token-sales', 'token-agent'])('%s gets 403 and nothing is read', async (token) => {
    expect((await get('/admin/deliveries', token)).status).toBe(403);
    expect((await get('/admin/deliveries?status=delivered', token)).status).toBe(403);
    expect(mockCalls.tables).toHaveLength(0);
  });
});

describe('GET /admin/deliveries', () => {
  test('returns one row per order item with the expected fields', async () => {
    mockState.result = { data: [row()], error: null };
    const res = await get('/admin/deliveries');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{
      id: 41,
      orderId: 17,
      customer: 'Ada Yilmaz',
      customerId: null, // the fixture row has no user_id
      product: { id: 3, name: 'Niacinamide Serum' },
      quantity: 3,
      total: 59.97,
      address: 'Tuzla, Istanbul',
      status: 'processing',
      createdAt: '2026-12-01T10:00:00Z',
    }]);
  });

  test('works with the shared client on order_items only', async () => {
    await get('/admin/deliveries');
    expect(mockCalls.tables).toEqual(['order_items']);
  });

  test('computes totals in cents without rounding errors', async () => {
    mockState.result = { data: [row({ quantity: 3, unit_price: 0.1 }), row({ id: 42, quantity: 7, unit_price: '1.15' })], error: null };
    const res = await get('/admin/deliveries');
    expect(res.body.map((r) => r.total)).toEqual([0.3, 8.05]);
  });

  test('without a status it asks for exactly the three statuses, never cancelled', async () => {
    await get('/admin/deliveries');
    expect(called('in', 'orders.status', ['processing', 'in_transit', 'delivered'])).toBe(true);
    expect(callsOf('eq')).toHaveLength(0);
    expect(JSON.stringify(mockCalls.chains[0])).not.toContain('cancelled');
  });

  test.each(['processing', 'in_transit', 'delivered'])('status=%s filters on that status only', async (status) => {
    await get(`/admin/deliveries?status=${status}`);
    expect(called('eq', 'orders.status', status)).toBe(true);
    expect(callsOf('in')).toHaveLength(0);
  });

  test.each(['cancelled', 'in-transit', 'IN_TRANSIT', '', 'foo', 'processing&status=delivered'])(
    'status=%s returns 400 without touching the database',
    async (status) => {
      const res = await get(`/admin/deliveries?status=${encodeURIComponent(status)}`);
      expect(res.status).toBe(400);
      expect(mockCalls.tables).toHaveLength(0);
    },
  );

  test('a repeated status (array) returns 400', async () => {
    const res = await get('/admin/deliveries?status=processing&status=delivered');
    expect(res.status).toBe(400);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test('newest orders first and at most 200 rows', async () => {
    await get('/admin/deliveries');
    const orders = callsOf('order');
    expect(orders[0]).toEqual(['order', 'order_id', { ascending: false }]);
    expect(orders[1]).toEqual(['order', 'id', { ascending: false }]);
    expect(called('limit', 200)).toBe(true);
  });

  test('selects only full_name from profiles and nothing sensitive', async () => {
    await get('/admin/deliveries');
    const selected = callsOf('select')[0][1];
    expect(selected).toContain('profiles(full_name)');
    for (const secret of ['email', 'tax_id', 'card', 'payments']) {
      expect(selected).not.toContain(secret);
    }
  });

  test('sends a short customer ID (Madde 12) but never the full user id, email, tax_id or card data', async () => {
    mockState.result = {
      data: [row({
        user_id: 'u-1',
        orders: {
          status: 'delivered',
          delivery_address: 'Tuzla',
          created_at: '2026-12-01T10:00:00Z',
          user_id: '0f3c9a12-aaaa-bbbb-cccc-1234567890ab',
          profiles: { full_name: 'Ada Yilmaz', email: 'ada@example.test', tax_id: '123456', card_last4: '4242' },
        },
      })],
      error: null,
    };
    const res = await get('/admin/deliveries');
    expect(Object.keys(res.body[0]).sort()).toEqual(
      ['address', 'createdAt', 'customer', 'customerId', 'id', 'orderId', 'product', 'quantity', 'status', 'total'],
    );
    expect(res.body[0].customerId).toBe('0f3c9a12');
    expect(JSON.stringify(res.body)).not.toMatch(/1234567890ab|ada@example|123456|4242/);
  });

  test('handles a missing name, a missing product and list-shaped embeds', async () => {
    mockState.result = {
      data: [
        row({ orders: { ...row().orders, profiles: null } }),
        row({ id: 42, orders: { ...row().orders, profiles: { full_name: '  ' } } }),
        row({ id: 43, products: null }),
        row({ id: 44, products: [{ id: 3, name: 'Serum' }], orders: [{ ...row().orders, profiles: [{ full_name: 'Mert K' }] }] }),
      ],
      error: null,
    };
    const res = await get('/admin/deliveries');
    expect(res.body.map((r) => r.customer)).toEqual(['Unknown customer', 'Unknown customer', 'Ada Yilmaz', 'Mert K']);
    expect(res.body[2].product).toBeNull();
    expect(res.body[3].product).toEqual({ id: 3, name: 'Serum' });
  });

  test('returns an empty list when there are no deliveries', async () => {
    const res = await get('/admin/deliveries');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  test('a database error returns a generic 500 and is logged', async () => {
    mockState.result = { data: null, error: { message: 'secret-db-detail' } };
    const res = await get('/admin/deliveries');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(JSON.stringify(res.body)).not.toContain('secret-db-detail');
    expect(console.error).toHaveBeenCalled();
  });
});
