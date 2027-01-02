// Edge cases for revenue and profit/loss between two dates (Madde 11), the numbers behind
// the sales manager's chart. First the calculation on its own, then the endpoint over HTTP.
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);
jest.mock('../src/lib/mailer', () => ({ sendMail: jest.fn(async () => ({})) }));

const fake = require('./helpers/fakeSupabase');
const { revenueReport, parseRange, unitCostCents } = require('../src/lib/revenue');
const app = require('../src/app');

const order = (createdAt, items, status = 'delivered') => ({ status, created_at: createdAt, order_items: items });
const item = (quantity, unitPrice, cost = null) => ({ quantity, unit_price: unitPrice, products: { cost } });

describe('revenueReport: the calculation', () => {
  test('every day of the range has a row, also the days without sales', () => {
    const { days } = parseRange('2026-12-01', '2026-12-03');
    const report = revenueReport({ days, orders: [order('2026-12-02T09:00:00Z', [item(1, 10, 4)])] });
    expect(report.days.map((d) => [d.date, d.revenue])).toEqual([['2026-12-01', 0], ['2026-12-02', 10], ['2026-12-03', 0]]);
  });

  test('an order at 00:30 Istanbul time counts on that Istanbul day, not the UTC day', () => {
    const report = revenueReport({ days: ['2026-12-01', '2026-12-02'], orders: [order('2026-12-01T21:30:00Z', [item(1, 10)])] });
    expect(report.days[0].revenue).toBe(0);
    expect(report.days[1].revenue).toBe(10);
  });

  test('orders outside the range are left out', () => {
    const report = revenueReport({ days: ['2026-12-05'], orders: [order('2026-12-04T20:59:00Z', [item(1, 10)]), order('2026-12-05T21:00:00Z', [item(1, 10)])] });
    expect(report.totals).toMatchObject({ revenue: 0, orders: 0 });
  });

  test('money is added in cents, so 3 x 19.99 is exactly 59.97', () => {
    const report = revenueReport({ days: ['2026-12-01'], orders: [order('2026-12-01T09:00:00Z', [item(3, '19.99'), item(1, '0.10'), item(2, '0.20')])] });
    expect(report.totals.revenue).toBe(60.47);
  });

  test('a cost of 0 is a real cost of 0, not the 50% default', () => {
    expect(unitCostCents('10.00', 0)).toBe(0);
    expect(unitCostCents('10.00', '0')).toBe(0);
    expect(unitCostCents('10.00', '')).toBe(500);
    expect(unitCostCents('10.00', undefined)).toBe(500);
  });

  test('a product without a product row (removed) still counts, with the 50% cost', () => {
    const report = revenueReport({ days: ['2026-12-01'], orders: [order('2026-12-01T09:00:00Z', [{ quantity: 2, unit_price: 10, products: null }])] });
    expect(report.totals).toMatchObject({ revenue: 20, cost: 10, profit: 10 });
  });

  test('a day with only refunds shows a loss', () => {
    const report = revenueReport({
      days: ['2026-12-10'],
      refunds: [{ decided_at: '2026-12-10T09:00:00Z', quantity: 1, refund_amount: 18, order_items: { unit_price: 18, products: { cost: 5 } } }],
    });
    expect(report.days[0]).toEqual({ date: '2026-12-10', revenue: -18, cost: -5, profit: -13 });
    expect(report.totals.refunds).toBe(1);
  });

  test('the totals are the sum of the days', () => {
    const { days } = parseRange('2026-12-01', '2026-12-31');
    const orders = days.map((d, i) => order(`${d}T09:00:00Z`, [item(i % 3 + 1, '12.34', i % 2 ? '5.00' : null)]));
    const report = revenueReport({ days, orders });
    const sum = (key) => Math.round(report.days.reduce((s, d) => s + d[key] * 100, 0)) / 100;
    expect(report.totals.revenue).toBe(sum('revenue'));
    expect(report.totals.cost).toBe(sum('cost'));
    expect(report.totals.profit).toBe(sum('profit'));
    expect(report.totals.orders).toBe(31);
  });
});

describe('GET /admin/sales/revenue', () => {
  let server;
  let baseUrl;
  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    fake.reset({
      products: [{ id: 3, name: 'Niacinamide Serum', price: 20, cost: 8, stock: 5, is_active: true }],
      orders: [
        { id: 50, user_id: 'u-ayse', status: 'delivered', total_amount: 40, created_at: '2026-12-10T09:00:00Z' },
        { id: 51, user_id: 'u-ayse', status: 'cancelled', total_amount: 20, created_at: '2026-12-10T10:00:00Z' },
      ],
      order_items: [
        { id: 500, order_id: 50, product_id: 3, quantity: 2, unit_price: 20 },
        { id: 510, order_id: 51, product_id: 3, quantity: 1, unit_price: 20 },
      ],
      refund_requests: [
        { id: 1, order_item_id: 500, user_id: 'u-ayse', quantity: 1, refund_amount: 20, status: 'approved', decided_at: '2026-12-11T09:00:00Z' },
        { id: 2, order_item_id: 500, user_id: 'u-ayse', quantity: 1, refund_amount: 20, status: 'requested', decided_at: null },
        { id: 3, order_item_id: 500, user_id: 'u-ayse', quantity: 1, refund_amount: 20, status: 'rejected', decided_at: '2026-12-11T10:00:00Z' },
      ],
    });
    fake.addUser('t-sm', { id: 'u-sm', email: 'sm@example.test', role: 'sales_manager' });
    fake.addUser('t-pm', { id: 'u-pm', email: 'pm@example.test', role: 'product_manager' });
    fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test' });
  });

  const get = async (query, token = 't-sm') => {
    const res = await fetch(`${baseUrl}/admin/sales/revenue?${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    return { status: res.status, body: await res.json() };
  };

  test('only approved refunds are taken off, on the day they were approved', async () => {
    const res = await get('from=2026-12-10&to=2026-12-11');
    expect(res.status).toBe(200);
    expect(res.body.days).toEqual([
      { date: '2026-12-10', revenue: 40, cost: 16, profit: 24 },
      { date: '2026-12-11', revenue: -20, cost: -8, profit: -12 },
    ]);
    expect(res.body.totals).toEqual({ revenue: 20, cost: 8, profit: 12, orders: 1, refunds: 1 });
  });

  test('a range with no sales gives zeros for every day, not an error', async () => {
    const res = await get('from=2026-11-01&to=2026-11-03');
    expect(res.status).toBe(200);
    expect(res.body.days).toHaveLength(3);
    expect(res.body.totals).toEqual({ revenue: 0, cost: 0, profit: 0, orders: 0, refunds: 0 });
  });

  test('wrong dates get 400', async () => {
    expect((await get('from=2026-12-10')).status).toBe(400);
    expect((await get('from=2026-13-01&to=2026-13-02')).status).toBe(400);
    expect((await get('from=2026-12-11&to=2026-12-10')).status).toBe(400);
  });

  test('only the sales manager sees revenue', async () => {
    expect((await get('from=2026-12-10&to=2026-12-11', 't-pm')).status).toBe(403);
    expect((await get('from=2026-12-10&to=2026-12-11', 't-ayse')).status).toBe(403);
    expect((await get('from=2026-12-10&to=2026-12-11', null)).status).toBe(401);
  });
});
