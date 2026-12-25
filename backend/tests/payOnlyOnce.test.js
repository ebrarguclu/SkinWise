// Pay only once (R18): two payments for the same customer at the same time
// must never both be charged. Covers POST /payments and the lock in lib/paymentLock.js.
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn(), rpc: jest.fn() }));

const supabase = require('../src/config/supabaseClient');
const { pay } = require('../src/controllers/paymentController');
const { claimPayment, releasePayment, LOCK_TTL_MS } = require('../src/lib/paymentLock');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

const serum = { id: 3, name: 'Vitamin C 15% Serum', final_price: 22.99, stock: 20 };

// Fake tables. payment_locks behaves like the real table: user_id is unique.
// lockTable: 'ok' (works), 'missing' (migration not run) or a function (user_id) => error
function mockDb({ lockTable = 'ok' } = {}) {
  const written = { orders: [], payments: [], locks: [], lockDeletes: [] };
  supabase.from.mockImplementation((table) => {
    if (table === 'payment_locks') {
      if (lockTable === 'missing') {
        const missing = { error: { code: 'PGRST205', message: 'table payment_locks not found' } };
        return {
          insert: () => Promise.resolve(missing),
          delete: () => ({ eq: () => ({ lt: () => Promise.resolve(missing), then: (ok) => ok(missing) }) }),
        };
      }
      return {
        insert: (row) => {
          const err = typeof lockTable === 'function' ? lockTable(row.user_id) : null;
          if (err) return Promise.resolve({ error: err });
          if (written.locks.includes(row.user_id)) {
            return Promise.resolve({ error: { code: '23505', message: 'duplicate key value' } });
          }
          written.locks.push(row.user_id);
          return Promise.resolve({ error: null });
        },
        delete: () => ({
          eq: (col, userId) => {
            const removeLock = () => {
              written.lockDeletes.push(userId);
              written.locks = written.locks.filter((u) => u !== userId);
              return { error: null };
            };
            return {
              // stale-lock clean-up: delete().eq().lt()
              lt: (c, before) => { written.staleBefore = before; return Promise.resolve({ error: null }); },
              // release: await delete().eq()
              then: (ok) => ok(removeLock()),
            };
          },
        }),
      };
    }
    if (table === 'cart_items') {
      return {
        select: () => ({ eq: () => Promise.resolve({ data: [{ product_id: 3, quantity: 1 }], error: null }) }),
        delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
    }
    if (table === 'product_catalog') {
      return { select: () => ({ in: () => Promise.resolve({ data: [serum], error: null }) }) };
    }
    if (table === 'profiles') {
      return {
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { address: 'Tuzla, Istanbul', email: 'e@x.com' }, error: null }) }) }),
        update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
    }
    if (table === 'orders') {
      return {
        insert: (row) => {
          written.orders.push(row);
          const id = 40 + written.orders.length;
          return { select: () => ({ single: () => Promise.resolve({
            data: { id, status: 'processing', total_amount: row.total_amount, delivery_address: row.delivery_address, created_at: '2026-12-25T12:00:00Z' },
            error: null,
          }) }) };
        },
        delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
    }
    if (table === 'order_items') return { insert: () => Promise.resolve({ error: null }) };
    if (table === 'payments') return { insert: (row) => { written.payments.push(row); return Promise.resolve({ error: null }); } };
    if (table === 'invoices') return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) };
    throw new Error(`unexpected table ${table}`);
  });
  return written;
}

const card = (number = '4242 4242 4242 4242') => ({ name: 'Ebrar Guclu', number, expiry: '12/30', cvc: '123' });
const request = (userId = 'user-1', number) => ({ user: { id: userId }, body: { taxId: '12345678901', card: card(number) } });

beforeEach(() => {
  jest.clearAllMocks();
  supabase.rpc.mockResolvedValue({ error: null }); // reserve_stock / release_stock
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('POST /payments: pay only once', () => {
  test('two payments sent together (two tabs): only one is approved and charged', async () => {
    const written = mockDb();
    const first = mockRes();
    const second = mockRes();

    await Promise.all([pay(request(), first), pay(request(), second)]);

    const statuses = [first.status.mock.calls[0][0], second.status.mock.calls[0][0]].sort();
    expect(statuses).toEqual([201, 409]);
    expect(written.orders).toHaveLength(1);
    expect(written.payments).toHaveLength(1);
  });

  test('the refused payment says why and touches nothing', async () => {
    const written = mockDb();
    const first = mockRes();
    const second = mockRes();
    await Promise.all([pay(request(), first), pay(request(), second)]);

    const refused = first.status.mock.calls[0][0] === 409 ? first : second;
    expect(refused.json.mock.calls[0][0]).toMatchObject({ reason: 'payment_in_progress' });
    expect(refused.json.mock.calls[0][0].error).toMatch(/already being processed/);
    // stock was reserved once only (reserve_stock is the first rpc of a payment)
    expect(supabase.rpc.mock.calls.filter(([name]) => name === 'reserve_stock')).toHaveLength(1);
    expect(written.orders).toHaveLength(1);
  });

  test('after the first payment finishes, the next one is allowed again', async () => {
    const written = mockDb();
    await pay(request(), mockRes());
    const res = mockRes();
    await pay(request(), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(written.orders).toHaveLength(2);
    expect(written.locks).toEqual([]); // the database lock was cleared each time
  });

  test('a declined card gives the slot back, so the customer can try another card', async () => {
    mockDb();
    const declined = mockRes();
    await pay(request('user-1', '4000 0000 0000 0002'), declined);
    expect(declined.status).toHaveBeenCalledWith(402);

    const retry = mockRes();
    await pay(request('user-1'), retry);
    expect(retry.status).toHaveBeenCalledWith(201);
  });

  test('an unexpected error still gives the slot back', async () => {
    mockDb();
    const working = supabase.from.getMockImplementation();
    supabase.from.mockImplementation((table) => {
      if (table === 'cart_items') throw new Error('database is down');
      return working(table);
    });
    await expect(pay(request(), mockRes())).rejects.toThrow('database is down');

    supabase.from.mockImplementation(working);
    const res = mockRes();
    await pay(request(), res);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test('two different customers paying at the same time are not blocked', async () => {
    const written = mockDb();
    const a = mockRes();
    const b = mockRes();
    await Promise.all([pay(request('user-1'), a), pay(request('user-2'), b)]);

    expect(a.status).toHaveBeenCalledWith(201);
    expect(b.status).toHaveBeenCalledWith(201);
    expect(written.orders).toHaveLength(2);
  });

  test('invalid card details are answered before any lock is taken', async () => {
    const written = mockDb();
    const res = mockRes();
    await pay({ user: { id: 'user-1' }, body: { taxId: '12345678901', card: card('1234') } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(written.locks).toEqual([]);
    expect(written.lockDeletes).toEqual([]);
  });
});

describe('paymentLock (database layer)', () => {
  test('refuses when another server already holds the lock in the database', async () => {
    mockDb({ lockTable: () => ({ code: '23505', message: 'duplicate key value' }) });

    expect(await claimPayment('user-9')).toEqual({ claimed: false });
  });

  test('a refused database claim frees the memory slot again', async () => {
    let busy = true;
    mockDb({ lockTable: () => (busy ? { code: '23505', message: 'duplicate key value' } : null) });
    expect((await claimPayment('user-9')).claimed).toBe(false);

    busy = false;
    const claim = await claimPayment('user-9');
    expect(claim).toEqual({ claimed: true, inDatabase: true });
    await releasePayment('user-9', claim);
  });

  test('clears a lock left behind by a crash (older than the time limit) before claiming', async () => {
    const written = mockDb();
    const before = Date.now();
    const claim = await claimPayment('user-7');

    const staleBefore = new Date(written.staleBefore).getTime();
    expect(staleBefore).toBeGreaterThanOrEqual(before - LOCK_TTL_MS - 1000);
    expect(staleBefore).toBeLessThanOrEqual(Date.now() - LOCK_TTL_MS + 1000);
    await releasePayment('user-7', claim);
  });

  test('without the payment_locks table the memory lock still blocks a second payment', async () => {
    mockDb({ lockTable: 'missing' });
    const claim = await claimPayment('user-5');
    expect(claim).toEqual({ claimed: true, inDatabase: false });
    expect(await claimPayment('user-5')).toEqual({ claimed: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/Payment lock could not be saved/), expect.any(String));

    await releasePayment('user-5', claim);
    expect((await claimPayment('user-5')).claimed).toBe(true);
    await releasePayment('user-5', { claimed: true, inDatabase: false });
  });

  test('release frees the slot even when the database delete fails', async () => {
    mockDb();
    const claim = await claimPayment('user-3');
    supabase.from.mockImplementation(() => { throw new Error('connection lost'); });
    await releasePayment('user-3', claim);

    mockDb();
    expect((await claimPayment('user-3')).claimed).toBe(true);
  });
});
