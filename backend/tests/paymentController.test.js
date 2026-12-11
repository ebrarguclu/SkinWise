// Unit tests for POST /payments (checkout with the mock bank).
// The shared Supabase client is replaced with a small in-memory fake.
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn(), rpc: jest.fn() }));

const supabase = require('../src/config/supabaseClient');
const { pay } = require('../src/controllers/paymentController');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

const serum = { id: 3, name: 'Vitamin C 15% Serum', final_price: 22.99, stock: 20 };
const cream = { id: 7, name: 'Rich Barrier Cream', final_price: 16.99, stock: 5 };

// Fake tables. Returns what was written so the tests can check it.
function mockDb({ cart = [{ product_id: 3, quantity: 2 }, { product_id: 7, quantity: 1 }],
                  products = [serum, cream], address = 'Tuzla, Istanbul', paymentError = null } = {}) {
  const written = { orders: [], orderItems: [], payments: [], profileUpdates: [], cartCleared: false };
  supabase.from.mockImplementation((table) => {
    if (table === 'cart_items') {
      return {
        select: () => ({ eq: () => Promise.resolve({ data: cart, error: null }) }),
        delete: () => ({ eq: () => { written.cartCleared = true; return Promise.resolve({ error: null }); } }),
      };
    }
    if (table === 'product_catalog') {
      return { select: () => ({ in: () => Promise.resolve({ data: products, error: null }) }) };
    }
    if (table === 'profiles') {
      return {
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { address }, error: null }) }) }),
        update: (row) => ({ eq: (col, id) => { written.profileUpdates.push({ ...row, id }); return Promise.resolve({ error: null }); } }),
      };
    }
    if (table === 'orders') {
      return {
        insert: (row) => {
          written.orders.push(row);
          return { select: () => ({ single: () => Promise.resolve({
            data: { id: 42, status: 'processing', total_amount: row.total_amount, delivery_address: row.delivery_address, created_at: '2026-12-03T17:00:00Z' },
            error: null,
          }) }) };
        },
        delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
    }
    if (table === 'order_items') {
      return { insert: (rows) => { written.orderItems.push(...rows); return Promise.resolve({ error: null }); } };
    }
    if (table === 'payments') {
      return { insert: (row) => { written.payments.push(row); return Promise.resolve({ error: paymentError }); } };
    }
    throw new Error(`unexpected table ${table}`);
  });
  return written;
}

const card = (over = {}) => ({ name: 'Ebrar Guclu', number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', ...over });
// Every checkout sends a tax ID; tests that check it pass their own.
const request = (body) => ({ user: { id: 'user-1' }, body: { taxId: '12345678901', ...body } });

beforeEach(() => {
  jest.clearAllMocks();
  supabase.rpc.mockResolvedValue({ error: null }); // reserve_stock / release_stock (DP-41)
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('POST /payments', () => {
  test('approved: saves the order as processing, empties the cart and returns 201', async () => {
    const written = mockDb();
    const res = mockRes();
    await pay(request({ card: card() }), res);

    expect(res.status).toHaveBeenCalledWith(201);
    const body = res.json.mock.calls[0][0];
    expect(body.order).toMatchObject({ id: 42, status: 'processing', totalAmount: 62.97 });
    expect(body.payment).toEqual({ status: 'approved', amount: 62.97, cardLast4: '4242' });
    expect(written.orders).toEqual([{ user_id: 'user-1', total_amount: 62.97, delivery_address: 'Tuzla, Istanbul' }]);
    expect(written.orderItems).toHaveLength(2);
    expect(written.cartCleared).toBe(true);
  });

  test('the payment row keeps only the last 4 digits and a hash, never the number or CVV', async () => {
    const written = mockDb();
    await pay(request({ card: card() }), mockRes());

    const [row] = written.payments;
    expect(row).toMatchObject({ order_id: 42, amount: 62.97, card_last4: '4242', status: 'approved' });
    expect(row.card_hash).toMatch(/^[0-9a-f]{64}$/);
    const saved = JSON.stringify(row);
    expect(saved).not.toContain('4242424242424242');
    expect(saved).not.toContain('123');
  });

  test('declined card: 402 with the reason, and nothing is saved', async () => {
    const written = mockDb();
    const res = mockRes();
    await pay(request({ card: card({ number: '4000 0000 0000 9995' }) }), res);

    expect(res.status).toHaveBeenCalledWith(402);
    expect(res.json).toHaveBeenCalledWith({ error: 'Payment declined', reason: 'Insufficient funds on this card.' });
    expect(written.orders).toEqual([]);
    expect(written.payments).toEqual([]);
    expect(written.cartCleared).toBe(false);
  });

  test('wrong card format: 400 with the wrong fields, the bank is not asked', async () => {
    const written = mockDb();
    const res = mockRes();
    await pay(request({ card: card({ number: '4242', cvc: '1' }) }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(Object.keys(res.json.mock.calls[0][0].fields).sort()).toEqual(['cvc', 'number']);
    expect(supabase.from).not.toHaveBeenCalled();
    expect(written.orders).toEqual([]);
  });

  test('empty cart: 400 before the bank is asked', async () => {
    mockDb({ cart: [] });
    const res = mockRes();
    await pay(request({ card: card() }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Your cart is empty' });
  });

  test('not enough stock: 409 and no payment', async () => {
    const written = mockDb({ cart: [{ product_id: 7, quantity: 9 }] });
    const res = mockRes();
    await pay(request({ card: card() }), res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(written.payments).toEqual([]);
  });

  test('uses the delivery address typed at checkout', async () => {
    const written = mockDb();
    await pay(request({ card: card(), deliveryAddress: '  Kadikoy, Istanbul ' }), mockRes());
    expect(written.orders[0].delivery_address).toBe('Kadikoy, Istanbul');
  });

  test('if saving the payment fails, the paid order is still returned', async () => {
    mockDb({ paymentError: { message: 'boom' } });
    const res = mockRes();
    await pay(request({ card: card() }), res);
    expect(res.status).toHaveBeenCalledWith(201);
  });
});

// ---------- Stock after payment (Sprint 3, DP-41 and DP-42, Safiye) ----------
describe('POST /payments lowers the stock (DP-41, DP-42)', () => {
  const rpcCalls = (name) => supabase.rpc.mock.calls.filter(([fn]) => fn === name).map(([, args]) => args);

  test('approved: lowers the stock of every product once, with the bought quantities', async () => {
    mockDb();
    const res = mockRes();
    await pay(request({ card: card() }), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(rpcCalls('reserve_stock')).toEqual([
      { p_items: [{ product_id: 3, quantity: 2 }, { product_id: 7, quantity: 1 }] },
    ]);
    expect(rpcCalls('release_stock')).toEqual([]);
  });

  test('the stock is lowered before the card is charged', async () => {
    const order = [];
    const written = mockDb();
    supabase.rpc.mockImplementation(async (fn) => { order.push(fn); return { error: null }; });
    const from = supabase.from.getMockImplementation();
    supabase.from.mockImplementation((table) => { if (table === 'orders') order.push('save order'); return from(table); });

    await pay(request({ card: card() }), mockRes());
    expect(order.indexOf('reserve_stock')).toBeLessThan(order.indexOf('save order'));
    expect(written.orders).toHaveLength(1);
  });

  test('declined card: the stock is given back', async () => {
    mockDb();
    const res = mockRes();
    await pay(request({ card: card({ number: '4000 0000 0000 9995' }) }), res);

    expect(res.status).toHaveBeenCalledWith(402);
    expect(rpcCalls('release_stock')).toEqual(rpcCalls('reserve_stock'));
    expect(rpcCalls('release_stock')).toHaveLength(1);
  });

  test('last item bought by someone else at the same moment: 409, no charge, no order', async () => {
    const written = mockDb();
    supabase.rpc.mockImplementation(async (fn) => (fn === 'reserve_stock'
      ? { error: { message: 'OUT_OF_STOCK', details: '{"product_id": 7, "available": 0}', code: 'P0001' } }
      : { error: null }));
    const res = mockRes();
    await pay(request({ card: card() }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: '"Rich Barrier Cream" just sold out', productId: 7, available: 0 });
    expect(written.orders).toEqual([]);
    expect(written.payments).toEqual([]);
    expect(written.cartCleared).toBe(false);
    expect(rpcCalls('release_stock')).toEqual([]);
  });

  test('only some left after someone else bought: 409 says how many are left', async () => {
    mockDb();
    supabase.rpc.mockResolvedValue({ error: { message: 'OUT_OF_STOCK', details: '{"product_id": 3, "available": 1}' } });
    const res = mockRes();
    await pay(request({ card: card() }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: 'Only 1 of "Vitamin C 15% Serum" left in stock', productId: 3, available: 1 });
  });

  test('the order cannot be saved after the bank approved: the stock is given back (500)', async () => {
    mockDb();
    const from = supabase.from.getMockImplementation();
    supabase.from.mockImplementation((table) => (table === 'orders'
      ? { insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: { message: 'db down' } }) }) }) }
      : from(table)));
    const res = mockRes();
    await pay(request({ card: card() }), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(rpcCalls('release_stock')).toHaveLength(1);
  });

  test('a database error while lowering the stock: 500 and the card is not charged', async () => {
    const written = mockDb();
    supabase.rpc.mockResolvedValue({ error: { message: 'connection lost' } });
    const res = mockRes();
    await pay(request({ card: card() }), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(written.orders).toEqual([]);
    expect(written.payments).toEqual([]);
  });

  test('missing or wrong tax ID: 400 with the field, nothing is saved and the bank is not asked', async () => {
    const written = mockDb();
    const res = mockRes();
    await pay(request({ card: card(), taxId: '12ab' }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].fields).toEqual({ taxId: 'Tax ID must be 10 or 11 digits' });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(written.orders).toEqual([]);

    const empty = mockRes();
    await pay(request({ card: card(), taxId: '' }), empty);
    expect(empty.json.mock.calls[0][0].fields).toEqual({ taxId: 'Enter your tax ID' });
  });

  test('approved: the tax ID typed at checkout is saved to the profile for the invoice', async () => {
    const written = mockDb();
    await pay(request({ card: card(), taxId: '123 4567 890' }), mockRes());
    expect(written.profileUpdates).toEqual([{ tax_id: '1234567890', id: 'user-1' }]);
  });

  test('declined: the tax ID is not saved', async () => {
    const written = mockDb();
    await pay(request({ card: card({ number: '4000 0000 0000 0002' }), taxId: '1234567890' }), mockRes());
    expect(written.profileUpdates).toEqual([]);
  });
});
