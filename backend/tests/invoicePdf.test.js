// Fake shared client instead of the real database
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn() }));

const supabase = require('../src/config/supabaseClient');
const { createInvoicePdf, invoiceFileName } = require('../src/lib/invoicePdf');
const { getInvoicePdf } = require('../src/controllers/invoiceController');

const invoice = (over = {}) => ({
  invoiceNumber: 'INV-2026-000042',
  issuedAt: '2026-12-03T15:01:00Z',
  seller: { name: 'SkinWise', address: 'Tuzla, Istanbul', email: 'support@skinwise.example' },
  customer: { name: 'Ayşe Yılmaz', taxId: '1234567890', email: 'ayse@example.com', address: 'Tuzla, İstanbul' },
  order: { id: 42, createdAt: '2026-12-03T15:00:00Z', status: 'processing' },
  items: [
    { productId: 20, name: 'Vitamin C 15% Serum', model: '30 ml', quantity: 2, unitPrice: 22.99, lineTotal: 45.98 },
    { productId: 31, name: 'Rich Barrier Cream', model: null, quantity: 1, unitPrice: 16.99, lineTotal: 16.99 },
  ],
  total: 62.97,
  currency: 'USD',
  ...over,
});

const pageCount = (pdf) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;

describe('createInvoicePdf', () => {
  test('creates a valid PDF file for a valid order', async () => {
    const pdf = await createInvoicePdf(invoice());

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);
  });

  test('says that a cancelled order is cancelled (bug fix)', async () => {
    const pdf = await createInvoicePdf(invoice({ order: { id: 42, createdAt: '2026-12-03T15:00:00Z', status: 'cancelled' } }), { compress: false });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toMatch(/INV-2026-000042 \\?\(cancelled/); // PDF strings escape the bracket
  });

  test('a normal order is not marked as cancelled', async () => {
    const pdf = await createInvoicePdf(invoice(), { compress: false });
    expect(pdf.toString('latin1')).not.toMatch(/cancelled/);
  });

  test('has the invoice number in the PDF title', async () => {
    const pdf = await createInvoicePdf(invoice(), { compress: false });
    expect(pdf.toString('latin1')).toContain('INV-2026-000042');
  });

  test('embeds a font that can show Turkish letters (ş, ı, İ)', async () => {
    const pdf = await createInvoicePdf(invoice(), { compress: false });
    expect(pdf.toString('latin1')).toContain('LiberationSans');
  });

  test('fits a normal order on one page and adds pages for a long order', async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      productId: i, name: `Product ${i}`, model: '50 ml', quantity: 1, unitPrice: 5, lineTotal: 5,
    }));
    expect(pageCount(await createInvoicePdf(invoice(), { compress: false }))).toBe(1);
    expect(pageCount(await createInvoicePdf(invoice({ items: many, total: 300 }), { compress: false }))).toBeGreaterThan(1);
  });

  test('still creates a PDF when customer fields are empty', async () => {
    const pdf = await createInvoicePdf(invoice({ customer: { name: '', taxId: '', email: '', address: '' } }));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('names the file after the invoice number', () => {
    expect(invoiceFileName(invoice())).toBe('INV-2026-000042.pdf');
  });
});

describe('GET /orders/:id/invoice/pdf', () => {
  function mockRes() {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    res.set = jest.fn().mockReturnValue(res);
    res.send = jest.fn().mockReturnValue(res);
    return res;
  }

  // orders / profiles / invoices reads, like in invoice.test.js
  function mockDb(order) {
    supabase.from.mockImplementation((table) => {
      if (table === 'orders') {
        const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve(order) };
        return chain;
      }
      if (table === 'profiles') {
        return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { full_name: 'Ayşe Yılmaz', tax_id: '1' }, error: null }) }) }) };
      }
      if (table === 'invoices') {
        return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { invoice_number: 'INV-2026-000042', created_at: '2026-12-03T15:01:00Z' }, error: null }) }) }) };
      }
      throw new Error(`unexpected table ${table}`);
    });
  }

  const orderRow = {
    id: 42, user_id: 'user-1', status: 'processing', total_amount: '22.99', delivery_address: 'Tuzla',
    created_at: '2026-12-03T15:00:00Z',
    order_items: [{ product_id: 20, quantity: 1, unit_price: '22.99', products: { name: 'Serum', model: '30 ml' } }],
  };
  const req = (id = '42') => ({ user: { id: 'user-1', email: 'ayse@example.com' }, params: { id } });

  beforeEach(() => {
    supabase.from.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('sends the PDF as a download named after the invoice number', async () => {
    mockDb({ data: orderRow, error: null });
    const res = mockRes();
    await getInvoicePdf(req(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="INV-2026-000042.pdf"',
    }));
    expect(res.send.mock.calls[0][0].subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('returns 404 and no file for someone else\'s or a missing order', async () => {
    mockDb({ data: null, error: null });
    const res = mockRes();
    await getInvoicePdf(req(), res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).not.toHaveBeenCalled();
  });

  test('returns 500 when the database fails', async () => {
    mockDb({ data: null, error: { message: 'DB down' } });
    const res = mockRes();
    await getInvoicePdf(req(), res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});
