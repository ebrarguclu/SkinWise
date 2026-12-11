// Pure rules behind the remaining requirements (Madde 11, 12, 13, 14, 16).
jest.mock('../src/config/supabaseClient', () => ({}));
jest.mock('../src/config/supabaseFactory', () => ({ createAuthClient: jest.fn(), createUserClient: jest.fn() }));
const {
  canCancel, canMoveTo, withinRefundWindow, returnableQuantity, refundAmount, checkRefundRequest,
} = require('../src/lib/orderRules');
const {
  cleanProduct, cleanStockChange, cleanCategory, cleanPrice, cleanDiscount, discountedPrice, slugify,
} = require('../src/lib/productRules');
const { parseRange, revenueReport, unitCostCents, istanbulDay } = require('../src/lib/revenue');
const { checkAttachment, cleanFileName, storagePath } = require('../src/lib/chatFiles');
const { cleanProfileUpdate } = require('../src/lib/profileRules');
const { toMessage } = require('../src/lib/chatAccess');

describe('cancel and order status (Madde 12, 14)', () => {
  test('only a processing order can be cancelled', () => {
    expect(canCancel({ status: 'processing' })).toBe(true);
    for (const status of ['in_transit', 'delivered', 'cancelled']) expect(canCancel({ status })).toBe(false);
    expect(canCancel(null)).toBe(false);
  });

  test('the status moves forward one step at a time and never back', () => {
    expect(canMoveTo('processing', 'in_transit')).toBe(true);
    expect(canMoveTo('in_transit', 'delivered')).toBe(true);
    expect(canMoveTo('processing', 'delivered')).toBe(false);
    expect(canMoveTo('delivered', 'in_transit')).toBe(false);
    expect(canMoveTo('cancelled', 'in_transit')).toBe(false);
  });
});

describe('refund requests (Madde 16)', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const order = { status: 'delivered', created_at: '2026-11-20T10:00:00Z' };
  const item = { quantity: 3, unit_price: '18.00' };

  test('the 30 days start on the purchase date', () => {
    expect(withinRefundWindow('2026-11-11T12:00:00Z', now)).toBe(true);
    expect(withinRefundWindow('2026-11-11T11:59:00Z', now)).toBe(false);
    expect(withinRefundWindow('not a date', now)).toBe(false);
  });

  test('rejected requests give the pieces back; requested and approved ones do not', () => {
    const refunds = [{ status: 'approved', quantity: 1 }, { status: 'rejected', quantity: 2 }, { status: 'requested', quantity: 1 }];
    expect(returnableQuantity(item, refunds)).toBe(1);
  });

  test('the refund is the discounted price that was paid, in cents', () => {
    expect(refundAmount('14.39', 3)).toBe(43.17);
    expect(refundAmount(0.1, 3)).toBe(0.3);
  });

  test('a valid request uses all pieces when no quantity is sent', () => {
    expect(checkRefundRequest({ order, item, refunds: [], body: { reason: ' Too oily ' }, now }))
      .toEqual({ quantity: 3, amount: 54, reason: 'Too oily' });
  });

  test.each([
    [{ ...order, status: 'in_transit' }, {}, 409],
    [{ ...order, created_at: '2026-10-01T00:00:00Z' }, {}, 409],
    [order, { quantity: 0 }, 400],
    [order, { quantity: 1.5 }, 400],
    [order, { quantity: 4 }, 400],
    [order, { reason: 42 }, 400],
    [order, { reason: 'x'.repeat(501) }, 400],
  ])('refuses %o with %o (%i)', (o, body, status) => {
    expect(checkRefundRequest({ order: o, item, refunds: [], body, now }).error.status).toBe(status);
  });

  test('refuses a line that was already fully requested, and a missing order', () => {
    expect(checkRefundRequest({ order, item, refunds: [{ status: 'requested', quantity: 3 }], body: {}, now }).error.status).toBe(409);
    expect(checkRefundRequest({ order: null, item, refunds: [], body: {}, now }).error.status).toBe(404);
  });
});

describe('product manager input (Madde 9, 12)', () => {
  const valid = {
    name: 'Eye Cream', brand: 'Dermia', model: 'EC-15', serialNumber: 'SW-EY-0001', description: 'Light eye cream.',
    categoryId: 2, price: 24.5, stock: 10, warrantyStatus: 'None', distributor: 'Dermia Inc.',
  };

  test('a full product becomes database columns', () => {
    const { values } = cleanProduct(valid);
    expect(values).toMatchObject({ serial_number: 'SW-EY-0001', category_id: 2, price: 24.5, stock: 10, warranty_status: 'None' });
  });

  test.each([
    ['name', ''], ['serialNumber', undefined], ['price', 0], ['price', 12.999], ['stock', -1], ['stock', 2.5], ['categoryId', 'x'],
  ])('a new product with a bad %s is refused', (key, value) => {
    expect(cleanProduct({ ...valid, [key]: value }).error).toBeTruthy();
  });

  test('an edit cannot change the price or the stock', () => {
    expect(cleanProduct({ price: 10 }, { partial: true }).error).toBe('Prices are set by the sales manager');
    expect(cleanProduct({ stock: 10 }, { partial: true }).error).toMatch(/stock buttons/);
    expect(cleanProduct({}, { partial: true }).error).toBe('Nothing to update');
    expect(cleanProduct({ cost: null }, { partial: true }).values).toEqual({ cost: null });
  });

  test('image URLs must be https', () => {
    expect(cleanProduct({ imageUrl: 'javascript:alert(1)' }, { partial: true }).error).toMatch(/https/);
    expect(cleanProduct({ imageUrl: 'https://cdn.example/p.png' }, { partial: true }).values.image_url).toBe('https://cdn.example/p.png');
  });

  test('stock changes are whole numbers other than 0', () => {
    expect(cleanStockChange({ change: 5 })).toEqual({ change: 5 });
    expect(cleanStockChange({ change: -2 })).toEqual({ change: -2 });
    expect(cleanStockChange({ change: 0 }).error).toBeTruthy();
    expect(cleanStockChange({ change: '3' }).error).toBeTruthy();
  });

  test('a category gets a slug from its name', () => {
    expect(slugify('Sun Care & Après')).toBe('sun-care-apres');
    expect(cleanCategory({ name: ' Eye Care ' }).values).toEqual({ name: 'Eye Care', slug: 'eye-care', icon: '🧴' });
    expect(cleanCategory({ name: '' }).error).toBeTruthy();
    expect(cleanCategory({ name: 'X', slug: 'Bad Slug' }).error).toBeTruthy();
  });
});

describe('sales manager input (Madde 11)', () => {
  test('prices are positive with at most 2 decimals', () => {
    expect(cleanPrice({ price: 19.99 })).toEqual({ price: 19.99 });
    expect(cleanPrice({ price: 0 }).error).toBeTruthy();
    expect(cleanPrice({ price: '19.99' }).error).toBeTruthy();
  });

  test('a discount needs a rate below 100 and some products', () => {
    expect(cleanDiscount({ rate: 20, productIds: [3, 3, 7] })).toEqual({ rate: 20, productIds: [3, 7] });
    expect(cleanDiscount({ rate: 100, productIds: [3] }).error).toBeTruthy();
    expect(cleanDiscount({ rate: -1, productIds: [3] }).error).toBeTruthy();
    expect(cleanDiscount({ rate: 10, productIds: [] }).error).toBeTruthy();
    expect(cleanDiscount({ rate: 10, productIds: ['3'] }).error).toBeTruthy();
  });

  test('the new price is worked out like the catalog view does', () => {
    expect(discountedPrice(17.99, 20)).toBe(14.39);
    expect(discountedPrice('10.00', 0)).toBe(10);
  });
});

describe('revenue report (Madde 11)', () => {
  test('a range is checked and split into Istanbul days', () => {
    const r = parseRange('2026-12-01', '2026-12-03');
    expect(r.days).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(r.start.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-12-03T21:00:00.000Z');
    expect(parseRange('2026-02-31', '2026-03-01').error).toBeTruthy();
    expect(parseRange('2026-12-05', '2026-12-01').error).toBeTruthy();
    expect(parseRange('2025-01-01', '2026-12-31').error).toMatch(/366/);
  });

  test('an order at 01:00 Istanbul time belongs to that Istanbul day', () => {
    expect(istanbulDay('2026-11-30T22:00:00Z')).toBe('2026-12-01');
  });

  test('cost is the product cost, or 50% of the price paid', () => {
    expect(unitCostCents('20.00', '7.50')).toBe(750);
    expect(unitCostCents('19.99', null)).toBe(1000);
  });

  test('revenue, cost and profit per day, without cancelled orders, minus approved refunds', () => {
    const report = revenueReport({
      days: ['2026-12-01', '2026-12-02'],
      orders: [
        { status: 'delivered', created_at: '2026-12-01T09:00:00Z', order_items: [{ quantity: 2, unit_price: '20.00', products: { cost: '8.00' } }] },
        { status: 'processing', created_at: '2026-12-02T09:00:00Z', order_items: [{ quantity: 1, unit_price: '10.00', products: { cost: null } }] },
        { status: 'cancelled', created_at: '2026-12-02T10:00:00Z', order_items: [{ quantity: 5, unit_price: '99.00', products: null }] },
      ],
      refunds: [{ decided_at: '2026-12-02T12:00:00Z', quantity: 1, refund_amount: '20.00', order_items: { unit_price: '20.00', products: { cost: '8.00' } } }],
    });
    expect(report.days).toEqual([
      { date: '2026-12-01', revenue: 40, cost: 16, profit: 24 },
      { date: '2026-12-02', revenue: -10, cost: -3, profit: -7 },
    ]);
    expect(report.totals).toEqual({ revenue: 30, cost: 13, profit: 17, orders: 2, refunds: 1 });
  });
});

describe('chat files (Madde 13)', () => {
  const pdf = Buffer.from('%PDF-1.7\n...');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const mp4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

  test('PDFs, images and videos are accepted when their bytes match the type', () => {
    expect(checkAttachment({ buffer: pdf, contentType: 'application/pdf', name: 'invoice.pdf' })).toEqual({ type: 'application/pdf', size: pdf.length, name: 'invoice.pdf' });
    expect(checkAttachment({ buffer: png, contentType: 'image/png; charset=binary', name: 'a.png' }).type).toBe('image/png');
    expect(checkAttachment({ buffer: mp4, contentType: 'video/mp4', name: 'clip.mp4' }).type).toBe('video/mp4');
  });

  test('a program renamed to an image is refused', () => {
    expect(checkAttachment({ buffer: Buffer.from('MZ\x90\x00'), contentType: 'image/jpeg', name: 'photo.jpg' }).error.status).toBe(415);
  });

  test('other types, empty and too large files are refused', () => {
    expect(checkAttachment({ buffer: Buffer.from('<script>'), contentType: 'text/html', name: 'x.html' }).error.status).toBe(415);
    expect(checkAttachment({ buffer: Buffer.alloc(0), contentType: 'application/pdf' }).error.status).toBe(400);
    const big = Buffer.concat([pdf, Buffer.alloc(10 * 1024 * 1024)]);
    expect(checkAttachment({ buffer: big, contentType: 'application/pdf' }).error.status).toBe(413);
  });

  test('file names lose folders and odd characters; stored paths are made by the server', () => {
    expect(cleanFileName('../../etc/pass"wd<>.pdf', 'application/pdf')).toBe('passwd.pdf');
    expect(cleanFileName('', 'image/png')).toBe('attachment.png');
    expect(storagePath(12, 'video/webm', 'abc')).toMatch(/^conversations\/12\/\d+-abc\.webm$/);
  });

  test('a message with a file shows its name and kind but never the storage path', () => {
    const message = toMessage({
      id: 1, conversation_id: 2, sender_role: 'customer', body: null, created_at: 'x',
      attachment_url: 'conversations/2/secret.png', attachment_name: 'rash.png', attachment_type: 'image/png', attachment_size: 1234,
    });
    expect(message.attachment).toEqual({ name: 'rash.png', type: 'image/png', size: 1234, kind: 'image' });
    expect(JSON.stringify(message)).not.toContain('secret');
    expect(toMessage({ id: 1, conversation_id: 2, sender_role: 'agent', body: 'Hi', created_at: 'x' })).not.toHaveProperty('attachment');
  });
});

describe('profile (Madde 14)', () => {
  test('name, tax ID and home address can be changed; the role cannot', () => {
    expect(cleanProfileUpdate({ name: ' Ayse ', taxId: '123 456 7890', address: ' Tuzla ', role: 'sales_manager' }))
      .toEqual({ values: { full_name: 'Ayse', tax_id: '1234567890', address: 'Tuzla' } });
  });

  test('bad values are refused', () => {
    expect(cleanProfileUpdate({ taxId: '12345' }).error).toMatch(/10 or 11/);
    expect(cleanProfileUpdate({ name: '' }).error).toBeTruthy();
    expect(cleanProfileUpdate({ address: 'x'.repeat(501) }).error).toBeTruthy();
    expect(cleanProfileUpdate({ role: 'sales_manager' }).error).toBe('Nothing to update');
  });
});
