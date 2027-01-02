// Sprint 5 (DP-15): the customer gets an email when she cancels a processing order,
// with the order number and the amount refunded. The email never blocks the cancel.
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);
jest.mock('../src/lib/mailer', () => ({ sendMail: jest.fn(async () => ({})) }));

const fake = require('./helpers/fakeSupabase');
const { sendMail } = require('../src/lib/mailer');
const { cancelEmail, notifyCancel } = require('../src/lib/notify');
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
  sendMail.mockReset();
  sendMail.mockResolvedValue({});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  fake.reset({
    products: [{ id: 7, name: 'Vitamin C Serum', price: 10, stock: 2, is_active: true }],
    orders: [
      { id: 50, user_id: 'u-ayse', status: 'processing', total_amount: 29.98, created_at: '2026-12-20T10:00:00Z' },
      { id: 53, user_id: 'u-ayse', status: 'in_transit', total_amount: 10, created_at: '2026-12-20T10:00:00Z' },
    ],
    order_items: [
      { id: 500, order_id: 50, product_id: 7, quantity: 2, unit_price: 14.99 },
      { id: 530, order_id: 53, product_id: 7, quantity: 1, unit_price: 10 },
    ],
  });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test', name: 'Ayse Yilmaz' });
});
afterEach(() => jest.restoreAllMocks());

const cancel = (id) => fetch(`${baseUrl}/orders/${id}/cancel`, { method: 'POST', headers: { Authorization: 'Bearer t-ayse' } });
// the email is sent in the background, right after the answer
const emailsSettled = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('cancel email', () => {
  test('cancelling sends one email with the order number and the refunded amount', async () => {
    const res = await cancel(50);
    expect(res.status).toBe(200);
    await emailsSettled();

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('ayse@example.test');
    expect(mail.subject).toBe('Your SkinWise order #50 was cancelled');
    expect(mail.text).toContain('Hi Ayse Yilmaz,');
    expect(mail.text).toContain('$29.98');
    expect(mail.html).toContain('<strong>$29.98</strong>');
  });

  test('no email when the order cannot be cancelled', async () => {
    expect((await cancel(53)).status).toBe(409);
    expect((await cancel(999)).status).toBe(404);
    await emailsSettled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('cancelling twice sends only one email', async () => {
    await cancel(50);
    await cancel(50);
    await emailsSettled();
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  test('a failing mail server does not undo or delay the cancel', async () => {
    sendMail.mockRejectedValue(new Error('Connection timeout'));
    const res = await cancel(50);
    expect(res.status).toBe(200);
    await emailsSettled();
    expect(fake.db.orders.find((o) => o.id === 50).status).toBe('cancelled');
    expect(fake.db.products[0].stock).toBe(4);
  });
});

describe('cancelEmail text', () => {
  test('says "Hi," without a name and escapes HTML in the name', () => {
    expect(cancelEmail({ orderId: 7, amount: 5 }).text.startsWith('Hi,')).toBe(true);
    expect(cancelEmail({ name: '<b>Ayse</b>', orderId: 7, amount: 5 }).html).toContain('&lt;b&gt;Ayse&lt;/b&gt;');
  });

  test('notifyCancel looks the address up when it is not given, and gives up without one', async () => {
    fake.db.profiles.push({ id: 'u-ghost', full_name: 'Ghost' });
    expect(await notifyCancel({ userId: 'u-ghost', orderId: 7, amount: 5 })).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
