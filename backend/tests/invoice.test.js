// Fake shared client instead of the real database
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn() }));

const supabase = require('../src/config/supabaseClient');
const { formatInvoiceNumber, buildInvoice } = require('../src/lib/invoiceData');
const { getInvoice } = require('../src/controllers/invoiceController');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

const orderRow = (over = {}) => ({
  id: 42,
  user_id: 'user-1',
  status: 'processing',
  total_amount: '62.97',
  delivery_address: 'Orta Mah. 1, Tuzla, Istanbul',
  created_at: '2026-12-03T15:00:00Z',
  order_items: [
    { product_id: 20, quantity: 2, unit_price: '22.99', products: { name: 'Vitamin C 15% Serum', model: '30 ml' } },
    { product_id: 31, quantity: 1, unit_price: '16.99', products: { name: 'Rich Barrier Cream', model: '50 ml' } },
  ],
  ...over,
});

const invoiceRow = (over = {}) => ({
  id: 7, invoice_number: 'INV-2026-000042', total: '62.97', pdf_url: null, emailed_at: null,
  created_at: '2026-12-03T15:01:00Z', ...over,
});

const user = { id: 'user-1', email: 'ayse@example.com' };
const req = (id = '42') => ({ user, params: { id } });

// Fakes every table the invoice code reads or writes. Each argument is one query result.
function mockDb({ order = { data: orderRow(), error: null },
                  profile = { data: { full_name: 'Ayse Yilmaz', tax_id: '1234567890' }, error: null },
                  invoiceReads = [{ data: invoiceRow(), error: null }],
                  invoiceInsert = { data: invoiceRow(), error: null } } = {}) {
  const calls = { orderEq: [], invoiceInsert: jest.fn() };
  const reads = [...invoiceReads];

  supabase.from.mockImplementation((table) => {
    if (table === 'orders') {
      const chain = {
        select: () => chain,
        eq: (...args) => { calls.orderEq.push(args); return chain; },
        maybeSingle: () => Promise.resolve(order),
      };
      return chain;
    }
    if (table === 'profiles') {
      return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(profile) }) }) };
    }
    if (table === 'invoices') {
      const next = () => Promise.resolve(reads.shift() ?? { data: null, error: null });
      return {
        select: () => ({ eq: () => ({ maybeSingle: next, single: next }) }),
        insert: (row) => {
          calls.invoiceInsert(row);
          return { select: () => ({ single: () => Promise.resolve(invoiceInsert) }) };
        },
      };
    }
    throw new Error(`unexpected table ${table}`);
  });
  return calls;
}

beforeEach(() => {
  supabase.from.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('formatInvoiceNumber', () => {
  test('uses the year of the order and the order id', () => {
    expect(formatInvoiceNumber(42, '2026-12-03T15:00:00Z')).toBe('INV-2026-000042');
  });

  test('uses the year in Istanbul time: just after midnight on 1 January is already the new year', () => {
    // 31 Dec 2026, 21:30 UTC = 1 Jan 2027, 00:30 in Istanbul
    expect(formatInvoiceNumber(7, '2026-12-31T21:30:00Z')).toBe('INV-2027-000007');
  });

  test('keeps the old year until midnight in Istanbul', () => {
    // 31 Dec 2026, 20:59 UTC = 31 Dec 2026, 23:59 in Istanbul
    expect(formatInvoiceNumber(7, '2026-12-31T20:59:00Z')).toBe('INV-2026-000007');
  });

  test('still gives a number when the order date is missing', () => {
    expect(formatInvoiceNumber(7, undefined)).toMatch(/^INV-\d{4}-000007$/);
  });

  test('gives different orders different numbers', () => {
    expect(formatInvoiceNumber(1, '2026-12-03')).not.toBe(formatInvoiceNumber(2, '2026-12-03'));
  });
});

describe('buildInvoice', () => {
  const invoice = buildInvoice({
    order: orderRow(),
    profile: { full_name: 'Ayse Yilmaz', tax_id: '1234567890' },
    email: 'ayse@example.com',
    invoiceRow: invoiceRow(),
  });

  test('has the customer name, tax ID, email and address', () => {
    expect(invoice.customer).toEqual({
      name: 'Ayse Yilmaz', taxId: '1234567890', email: 'ayse@example.com', address: 'Orta Mah. 1, Tuzla, Istanbul',
    });
  });

  test('lists every item with quantity, price paid and line total', () => {
    expect(invoice.items).toEqual([
      { productId: 20, name: 'Vitamin C 15% Serum', model: '30 ml', quantity: 2, unitPrice: 22.99, lineTotal: 45.98 },
      { productId: 31, name: 'Rich Barrier Cream', model: '50 ml', quantity: 1, unitPrice: 16.99, lineTotal: 16.99 },
    ]);
  });

  test('has the total, the dates and the invoice number', () => {
    expect(invoice.total).toBe(62.97);
    expect(invoice.invoiceNumber).toBe('INV-2026-000042');
    expect(invoice.issuedAt).toBe('2026-12-03T15:01:00Z');
    expect(invoice.order.createdAt).toBe('2026-12-03T15:00:00Z');
  });

  test('calculates line totals without rounding errors', () => {
    const cheap = buildInvoice({
      order: orderRow({ order_items: [{ product_id: 1, quantity: 3, unit_price: '0.10', products: { name: 'X' } }] }),
      profile: null, email: '', invoiceRow: invoiceRow(),
    });
    expect(cheap.items[0].lineTotal).toBe(0.3);
  });

  test('still shows an item whose product was removed, and empty fields for a missing profile', () => {
    const old = buildInvoice({
      order: orderRow({ order_items: [{ product_id: 9, quantity: 1, unit_price: '5.00', products: null }] }),
      profile: null, email: undefined, invoiceRow: invoiceRow(),
    });
    expect(old.items[0].name).toBe('Product no longer available');
    expect(old.customer).toMatchObject({ name: '', taxId: '', email: '' });
  });
});

describe('GET /orders/:id/invoice', () => {
  test('returns the invoice of the user\'s own order (200)', async () => {
    mockDb();
    const res = mockRes();
    await getInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    const body = res.json.mock.calls[0][0];
    expect(body.invoiceNumber).toBe('INV-2026-000042');
    expect(body.customer.name).toBe('Ayse Yilmaz');
    expect(body.items).toHaveLength(2);
    expect(body.total).toBe(62.97);
  });

  test('only looks for the order among the logged-in user\'s orders', async () => {
    const calls = mockDb();
    await getInvoice(req(), mockRes());

    expect(calls.orderEq).toContainEqual(['id', 42]);
    expect(calls.orderEq).toContainEqual(['user_id', 'user-1']);
  });

  test('returns 404 for someone else\'s or a missing order', async () => {
    mockDb({ order: { data: null, error: null } });
    const res = mockRes();
    await getInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Order not found' });
  });

  test('returns 404 for an id that is not a positive whole number, without querying', async () => {
    for (const id of ['abc', '0', '-3', '1.5']) {
      const res = mockRes();
      await getInvoice(req(id), res);
      expect(res.status).toHaveBeenCalledWith(404);
    }
    expect(supabase.from).not.toHaveBeenCalled();
  });

  test('creates the invoice the first time it is opened', async () => {
    const calls = mockDb({ invoiceReads: [{ data: null, error: null }] });
    const res = mockRes();
    await getInvoice(req(), res);

    expect(calls.invoiceInsert).toHaveBeenCalledWith({ order_id: 42, invoice_number: 'INV-2026-000042', total: '62.97' });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('opens the same invoice again from order history without creating a new one', async () => {
    const calls = mockDb();
    await getInvoice(req(), mockRes());

    expect(calls.invoiceInsert).not.toHaveBeenCalled();
  });

  test('uses the existing invoice if another request created it at the same time', async () => {
    mockDb({
      invoiceReads: [{ data: null, error: null }, { data: invoiceRow(), error: null }],
      invoiceInsert: { data: null, error: { code: '23505', message: 'duplicate key' } },
    });
    const res = mockRes();
    await getInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].invoiceNumber).toBe('INV-2026-000042');
  });

  test('returns 500 when the database fails', async () => {
    mockDb({ order: { data: null, error: { message: 'DB down' } } });
    const res = mockRes();
    await getInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Internal server error' });
  });
});
