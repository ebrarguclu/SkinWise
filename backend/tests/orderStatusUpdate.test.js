// Order status update (DP-63): real Express app over HTTP, Supabase faked.
// PATCH /admin/deliveries/orders/:orderId/status  body: { status }

const mockUsers = {
  'token-customer': { id: 'customer-id', role: 'customer' },
  'token-sales': { id: 'sales-id', role: 'sales_manager' },
  'token-agent': { id: 'agent-id', role: 'support_agent' },
  'token-manager': { id: 'manager-id', role: 'product_manager' },
};

// Result of each shared-client query, set per test.
const mockState = { read: null, update: null };
const mockCalls = { tables: [], read: [], update: [] };

jest.mock('../src/config/supabaseClient', () => ({
  from: (table) => {
    mockCalls.tables.push(table);
    const calls = [];
    let isUpdate = false;
    const chain = new Proxy({}, {
      get(_t, method) {
        // The update query is awaited after .select(); the read ends with .maybeSingle().
        if (method === 'then') {
          mockCalls.update.push(calls);
          return (resolve, reject) => Promise.resolve(mockState.update).then(resolve, reject);
        }
        return (...args) => {
          calls.push([method, ...args]);
          if (method === 'update') isUpdate = true;
          if (method === 'maybeSingle' && !isUpdate) {
            mockCalls.read.push(calls);
            return Promise.resolve(mockState.read);
          }
          return chain;
        };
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
  mockState.read = { data: { id: 12, status: 'processing' }, error: null };
  mockState.update = { data: [{ id: 12, status: 'in_transit', updated_at: '2026-12-11T10:00:00.000Z' }], error: null };
  mockCalls.tables.length = 0;
  mockCalls.read.length = 0;
  mockCalls.update.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

async function patch(path, { token = 'token-manager', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(baseUrl + path, {
    method: 'PATCH',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const move = (status, options = {}) => patch('/admin/deliveries/orders/12/status', { ...options, body: { status } });
const has = (calls, ...c) => calls.some((x) => JSON.stringify(x) === JSON.stringify(c));

describe('access control', () => {
  test('no token or a bad token gets 401 and nothing is read', async () => {
    expect((await move('in_transit', { token: null })).status).toBe(401);
    expect((await move('in_transit', { token: 'nope' })).status).toBe(401);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test.each(['token-customer', 'token-sales', 'token-agent'])(
    '%s gets 403 and no order is read or changed',
    async (token) => {
      expect((await move('in_transit', { token })).status).toBe(403);
      expect((await move('delivered', { token })).status).toBe(403);
      expect(mockCalls.tables).toHaveLength(0);
    },
  );
});

describe('valid steps', () => {
  test('processing -> in_transit returns the new status and updatedAt', async () => {
    const res = await move('in_transit');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 12, status: 'in_transit', updatedAt: '2026-12-11T10:00:00.000Z' });
    expect(mockCalls.tables).toEqual(['orders', 'orders']);
  });

  test('in_transit -> delivered works', async () => {
    mockState.read = { data: { id: 12, status: 'in_transit' }, error: null };
    mockState.update = { data: [{ id: 12, status: 'delivered', updated_at: '2026-12-11T11:00:00.000Z' }], error: null };
    const res = await move('delivered');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('delivered');
  });

  test('the update sets only status and a fresh updated_at', async () => {
    const before = Date.now();
    await move('in_transit');
    const [, values] = mockCalls.update[0].find(([m]) => m === 'update');

    expect(Object.keys(values).sort()).toEqual(['status', 'updated_at']);
    expect(values.status).toBe('in_transit');
    expect(new Date(values.updated_at).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(values.updated_at).getTime()).toBeLessThanOrEqual(Date.now());
  });

  test('the update only matches this order and the status that was read', async () => {
    mockState.read = { data: { id: 12, status: 'in_transit' }, error: null };
    await move('delivered');
    const calls = mockCalls.update[0];

    expect(has(calls, 'eq', 'id', 12)).toBe(true);
    expect(has(calls, 'eq', 'status', 'in_transit')).toBe(true);
  });

  test('other fields in the body are ignored', async () => {
    await patch('/admin/deliveries/orders/12/status', {
      body: { status: 'in_transit', user_id: 'x', total_amount: 0, delivery_address: 'hacked' },
    });
    const [, values] = mockCalls.update[0].find(([m]) => m === 'update');
    expect(Object.keys(values).sort()).toEqual(['status', 'updated_at']);
  });
});

describe('transitions that are not allowed return 409 and change nothing', () => {
  test.each([
    ['processing', 'delivered', 'skipping a step'],
    ['in_transit', 'in_transit', 'the same status'],
    ['delivered', 'in_transit', 'going back'],
    ['delivered', 'delivered', 'the same status'],
    ['cancelled', 'in_transit', 'a cancelled order'],
    ['cancelled', 'delivered', 'a cancelled order'],
  ])('%s -> %s (%s)', async (current, next) => {
    mockState.read = { data: { id: 12, status: current }, error: null };
    const res = await move(next);

    expect(res.status).toBe(409);
    expect(res.body.status).toBe(current);
    expect(mockCalls.update).toHaveLength(0);
  });

  test('going back to processing is refused with 400 before the database is read', async () => {
    mockState.read = { data: { id: 12, status: 'delivered' }, error: null };
    const res = await move('processing');
    expect(res.status).toBe(400);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test('the order changed between read and update (zero rows match) returns 409', async () => {
    mockState.update = { data: [], error: null };
    const res = await move('in_transit');

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/changed by someone else/);
  });

  test('a null update result also counts as no rows matched', async () => {
    mockState.update = { data: null, error: null };
    expect((await move('in_transit')).status).toBe(409);
  });
});

describe('bad input', () => {
  test.each([
    ['cancelled'],
    ['processing'],
    ['bogus'],
    [''],
    [5],
    [null],
    [['in_transit']],
    [{ a: 1 }],
    [undefined],
  ])('status %j returns 400 without touching the database', async (status) => {
    const res = await move(status);
    expect(res.status).toBe(400);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test('a missing body returns 400', async () => {
    const res = await patch('/admin/deliveries/orders/12/status');
    expect(res.status).toBe(400);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test.each(['abc', '0', '-1', '1.5'])('order id %s returns 404 without touching the database', async (id) => {
    const res = await patch(`/admin/deliveries/orders/${id}/status`, { body: { status: 'in_transit' } });
    expect(res.status).toBe(404);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test('an unknown order returns 404 and nothing is updated', async () => {
    mockState.read = { data: null, error: null };
    const res = await move('in_transit');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Order not found' });
    expect(mockCalls.update).toHaveLength(0);
  });
});

describe('database errors', () => {
  test('an error on the read returns a generic 500 and is logged', async () => {
    mockState.read = { data: null, error: { message: 'secret-db-detail' } };
    const res = await move('in_transit');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(JSON.stringify(res.body)).not.toContain('secret-db-detail');
    expect(console.error).toHaveBeenCalled();
    expect(mockCalls.update).toHaveLength(0);
  });

  test('an error on the update returns a generic 500 and is logged', async () => {
    mockState.update = { data: null, error: { message: 'secret-db-detail' } };
    const res = await move('in_transit');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(JSON.stringify(res.body)).not.toContain('secret-db-detail');
    expect(console.error).toHaveBeenCalled();
  });
});
