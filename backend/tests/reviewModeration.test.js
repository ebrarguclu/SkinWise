// Comment moderation (DP-61): real Express app over HTTP, Supabase faked.
// The role check (requireRole) and the controller are tested together.

const mockUsers = {
  'token-customer': { id: 'customer-id', role: 'customer' },
  'token-sales': { id: 'sales-id', role: 'sales_manager' },
  'token-agent': { id: 'agent-id', role: 'support_agent' },
  'token-manager': { id: 'manager-id', role: 'product_manager' },
};

// Result of each shared-client query, set per test.
const mockState = { list: null, update: null, lookup: null };
const mockCalls = { list: [], update: [], lookup: [], tables: [] };

function mockReviewsQuery() {
  const calls = [];
  let kind = 'lookup';
  const chain = new Proxy({}, {
    get(_t, method) {
      if (method === 'then') {
        return (resolve, reject) => Promise.resolve(mockState.list).then(resolve, reject);
      }
      return (...args) => {
        calls.push([method, ...args]);
        if (method === 'update') kind = 'update';
        if (method === 'select' && kind === 'lookup' && typeof args[0] === 'string' && args[0].includes('profiles')) kind = 'list';
        if (method === 'maybeSingle') {
          mockCalls[kind].push(calls);
          return Promise.resolve(kind === 'update' ? mockState.update : mockState.lookup);
        }
        if (method === 'limit') mockCalls.list.push(calls);
        return chain;
      };
    },
  });
  return chain;
}

jest.mock('../src/config/supabaseClient', () => ({
  from: (table) => {
    mockCalls.tables.push(table);
    if (table === 'reviews') return mockReviewsQuery();
    throw new Error(`unexpected shared-client table ${table}`);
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
  // The role lookup runs on the user client: profiles of the caller only.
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
  mockState.list = { data: [], error: null };
  mockState.update = { data: null, error: null };
  mockState.lookup = { data: null, error: null };
  Object.values(mockCalls).forEach((list) => { list.length = 0; });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

async function call(method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const row = (over = {}) => ({
  id: 12,
  rating: 4,
  comment: 'Nice <b>serum</b>',
  created_at: '2026-12-01T10:00:00Z',
  profiles: { full_name: 'Ada Yilmaz' },
  products: { id: 3, name: 'Niacinamide 10% Serum' },
  ...over,
});

describe('access control', () => {
  const endpoints = [
    ['GET', '/admin/reviews/pending', undefined],
    ['PATCH', '/admin/reviews/12', { action: 'approve' }],
  ];

  test.each(endpoints)('%s %s without a token gets 401', async (method, path, body) => {
    const res = await call(method, path, { body });
    expect(res.status).toBe(401);
    expect(mockCalls.tables).toHaveLength(0);
  });

  test.each(endpoints)('%s %s with an invalid token gets 401', async (method, path, body) => {
    const res = await call(method, path, { token: 'nope', body });
    expect(res.status).toBe(401);
  });

  test.each(['token-customer', 'token-sales', 'token-agent'])(
    'a non product-manager (%s) gets 403 and nothing is read or changed',
    async (token) => {
      for (const [method, path, body] of endpoints) {
        const res = await call(method, path, { token, body });
        expect(res.status).toBe(403);
      }
      expect(mockCalls.tables).toHaveLength(0);
    },
  );
});

describe('GET /admin/reviews/pending', () => {
  test('returns pending comments with author, product and text', async () => {
    mockState.list = { data: [row()], error: null };
    const res = await call('GET', '/admin/reviews/pending', { token: 'token-manager' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{
      id: 12,
      rating: 4,
      comment: 'Nice <b>serum</b>',
      author: 'Ada Yilmaz',
      product: { id: 3, name: 'Niacinamide 10% Serum' },
      createdAt: '2026-12-01T10:00:00Z',
    }]);
  });

  test('asks only for pending, non-empty comments and selects only full_name from profiles', async () => {
    await call('GET', '/admin/reviews/pending', { token: 'token-manager' });
    const calls = mockCalls.list[0];
    const has = (...c) => calls.some((x) => JSON.stringify(x) === JSON.stringify(c));

    expect(has('eq', 'comment_status', 'pending')).toBe(true);
    expect(has('not', 'comment', 'is', null)).toBe(true);
    expect(has('neq', 'comment', '')).toBe(true);
    const selected = calls.find(([m]) => m === 'select')[1];
    expect(selected).toContain('profiles(full_name)');
    for (const secret of ['user_id', 'email', 'tax_id', 'address']) {
      expect(selected).not.toContain(secret);
    }
  });

  test('never returns user_id, email, tax_id or address', async () => {
    mockState.list = {
      data: [row({
        user_id: 'u-1',
        profiles: { full_name: 'Ada Yilmaz', email: 'ada@example.test', tax_id: '123', address: 'Istanbul' },
      })],
      error: null,
    };
    const res = await call('GET', '/admin/reviews/pending', { token: 'token-manager' });
    expect(Object.keys(res.body[0]).sort()).toEqual(['author', 'comment', 'createdAt', 'id', 'product', 'rating']);
    expect(JSON.stringify(res.body)).not.toMatch(/u-1|ada@example|123"|Istanbul/);
  });

  test('uses "Unknown customer" for a missing or blank name', async () => {
    mockState.list = {
      data: [row({ profiles: null }), row({ id: 13, profiles: { full_name: '   ' } }), row({ id: 14, profiles: [{ full_name: null }] })],
      error: null,
    };
    const res = await call('GET', '/admin/reviews/pending', { token: 'token-manager' });
    expect(res.body.map((r) => r.author)).toEqual(['Unknown customer', 'Unknown customer', 'Unknown customer']);
  });

  test('returns an empty list when nothing is pending', async () => {
    const res = await call('GET', '/admin/reviews/pending', { token: 'token-manager' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  test('returns a generic 500 for a database error and logs the real one', async () => {
    mockState.list = { data: null, error: { message: 'secret-db-detail' } };
    const res = await call('GET', '/admin/reviews/pending', { token: 'token-manager' });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(JSON.stringify(res.body)).not.toContain('secret-db-detail');
    expect(console.error).toHaveBeenCalled();
  });
});

describe('PATCH /admin/reviews/:id', () => {
  const patch = (id, body) => call('PATCH', `/admin/reviews/${id}`, { token: 'token-manager', body });
  const has = (calls, ...c) => calls.some((x) => JSON.stringify(x) === JSON.stringify(c));

  test('approve sets comment_status to approved, guarded by pending', async () => {
    mockState.update = { data: { id: 12, comment_status: 'approved' }, error: null };
    const res = await patch(12, { action: 'approve' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 12, commentStatus: 'approved' });
    const calls = mockCalls.update[0];
    expect(has(calls, 'update', { comment_status: 'approved' })).toBe(true);
    expect(has(calls, 'eq', 'id', 12)).toBe(true);
    expect(has(calls, 'eq', 'comment_status', 'pending')).toBe(true);
  });

  test('reject sets comment_status to rejected', async () => {
    mockState.update = { data: { id: 12, comment_status: 'rejected' }, error: null };
    const res = await patch(12, { action: 'reject' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 12, commentStatus: 'rejected' });
    expect(has(mockCalls.update[0], 'update', { comment_status: 'rejected' })).toBe(true);
  });

  test('returns 400 for a missing or unknown action without touching the database', async () => {
    for (const body of [undefined, {}, { action: 'delete' }, { action: 'approved' }, { action: 5 }, { action: '__proto__' }, { action: 'toString' }]) {
      const res = await patch(12, body);
      expect(res.status).toBe(400);
    }
    expect(mockCalls.tables).toHaveLength(0);
  });

  test('returns 404 for an invalid id without touching the database', async () => {
    for (const id of ['abc', '0', '-1', '1.5']) {
      const res = await patch(id, { action: 'approve' });
      expect(res.status).toBe(404);
    }
    expect(mockCalls.tables).toHaveLength(0);
  });

  test('returns 404 when the review does not exist', async () => {
    const res = await patch(99, { action: 'approve' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Review not found' });
  });

  test('returns 409 when the comment was already moderated', async () => {
    mockState.lookup = { data: { id: 12 }, error: null };
    const res = await patch(12, { action: 'reject' });
    expect(res.status).toBe(409);
  });

  test('ignores other fields in the body (cannot set any status directly)', async () => {
    mockState.update = { data: { id: 12, comment_status: 'approved' }, error: null };
    await patch(12, { action: 'approve', comment_status: 'rejected', user_id: 'x', comment: 'hacked' });
    const updates = mockCalls.update[0].filter(([m]) => m === 'update');
    expect(updates).toEqual([['update', { comment_status: 'approved' }]]);
  });

  test('returns a generic 500 for a database error and logs the real one', async () => {
    const failures = [
      { update: { data: null, error: { message: 'secret-db-detail' } } },
      { lookup: { data: null, error: { message: 'secret-db-detail' } } },
    ];
    for (const failure of failures) {
      Object.assign(mockState, { update: { data: null, error: null }, lookup: { data: null, error: null } }, failure);
      const res = await patch(12, { action: 'approve' });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Internal server error' });
      expect(JSON.stringify(res.body)).not.toContain('secret-db-detail');
    }
    expect(console.error).toHaveBeenCalled();
  });
});
