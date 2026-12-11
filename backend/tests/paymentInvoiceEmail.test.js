// Checkout + invoice email (Jira DP-57): after an approved payment the PDF invoice is emailed.
// The database and the email sender are fakes; no real email is sent.
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn(), rpc: jest.fn() }));
jest.mock('../src/lib/invoiceEmail', () => ({ sendInvoiceEmailSafely: jest.fn() }));

const supabase = require('../src/config/supabaseClient');
const { sendInvoiceEmailSafely } = require('../src/lib/invoiceEmail');
const { pay } = require('../src/controllers/paymentController');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

// Same small fake tables as paymentController.test.js
function mockDb({ cart = [{ product_id: 3, quantity: 1 }], stock = 20 } = {}) {
  supabase.from.mockImplementation((table) => {
    if (table === 'cart_items') {
      return {
        select: () => ({ eq: () => Promise.resolve({ data: cart, error: null }) }),
        delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
    }
    if (table === 'product_catalog') {
      return { select: () => ({ in: () => Promise.resolve({ data: [{ id: 3, name: 'Serum', final_price: 22.99, stock }], error: null }) }) };
    }
    if (table === 'profiles') {
      return {
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { address: 'Tuzla' }, error: null }) }) }),
        update: () => ({ eq: () => Promise.resolve({ error: null }) }), // checkout saves the tax ID
      };
    }
    if (table === 'orders') {
      return {
        insert: (row) => ({ select: () => ({ single: () => Promise.resolve({
          data: { id: 42, status: 'processing', total_amount: row.total_amount, delivery_address: row.delivery_address, created_at: '2026-12-03T17:00:00Z' },
          error: null,
        }) }) }),
        delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
    }
    if (table === 'order_items') return { insert: () => Promise.resolve({ error: null }) };
    if (table === 'payments') return { insert: () => Promise.resolve({ error: null }) };
    throw new Error(`unexpected table ${table}`);
  });
}

const card = (over = {}) => ({ name: 'Ayse Yilmaz', number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', ...over });
const user = { id: 'user-1', email: 'ayse@example.com' };

beforeEach(() => {
  jest.clearAllMocks();
  supabase.rpc.mockResolvedValue({ error: null }); // reserve_stock / release_stock (DP-41)
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('POST /payments emails the invoice', () => {
  test('after an approved payment, the invoice of the new order is emailed to the customer', async () => {
    mockDb();
    sendInvoiceEmailSafely.mockResolvedValue({ sent: true });
    const res = mockRes();
    await pay({ user, body: { card: card(), taxId: '12345678901' } }, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(sendInvoiceEmailSafely).toHaveBeenCalledTimes(1);
    expect(sendInvoiceEmailSafely).toHaveBeenCalledWith(user, 42);
  });

  test('a failed email does not cancel the paid order (still 201)', async () => {
    mockDb();
    sendInvoiceEmailSafely.mockResolvedValue({ sent: false, reason: 'SEND_FAILED' });
    const res = mockRes();
    await pay({ user, body: { card: card(), taxId: '12345678901' } }, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].order).toMatchObject({ id: 42 });
  });

  test('no email when the bank declines the payment', async () => {
    mockDb();
    const res = mockRes();
    await pay({ user, body: { card: card({ number: '4000 0000 0000 9995' }), taxId: '12345678901' } }, res);

    expect(res.status).toHaveBeenCalledWith(402);
    expect(sendInvoiceEmailSafely).not.toHaveBeenCalled();
  });

  test('no email when the order cannot be placed (not enough stock)', async () => {
    mockDb({ cart: [{ product_id: 3, quantity: 5 }], stock: 2 });
    const res = mockRes();
    await pay({ user, body: { card: card(), taxId: '12345678901' } }, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(sendInvoiceEmailSafely).not.toHaveBeenCalled();
  });
});
