// Refunds back to the card through the mock bank, and the refund email (Jira DP-82).
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/config/supabaseFactory', () => require('./helpers/fakeSupabase').factory);
jest.mock('../src/lib/mailer', () => ({ sendMail: jest.fn(async () => ({})) }));

const fake = require('./helpers/fakeSupabase');
const { sendMail } = require('../src/lib/mailer');
const bank = require('../src/lib/mockBank');
const { refundToCard, payToCard } = require('../src/lib/cardRefund');
const { refundEmail } = require('../src/lib/notify');

const payment = (over = {}) => ({
  id: 900, order_id: 50, amount: 40, refunded_amount: 0, card_last4: '4242', card_hash: 'h', status: 'approved', ...over,
});
const saved = () => fake.db.payments.find((p) => p.id === 900);
const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  sendMail.mockClear();
  fake.reset({ payments: [payment()], profiles: [{ id: 'u-ayse', full_name: 'Ayse Yilmaz' }] });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test', name: 'Ayse Yilmaz' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('mockBank.refund (the bank answer)', () => {
  test('gives back up to what was paid', () => {
    expect(bank.refund({ paid: 40, alreadyRefunded: 0, amount: 40 })).toEqual({ approved: true, remaining: 0 });
    expect(bank.refund({ paid: 40, alreadyRefunded: 0, amount: 15.5 })).toEqual({ approved: true, remaining: 24.5 });
  });

  test('counts earlier refunds of the same payment', () => {
    expect(bank.refund({ paid: 40, alreadyRefunded: 30, amount: 10 })).toEqual({ approved: true, remaining: 0 });
    expect(bank.refund({ paid: 40, alreadyRefunded: 30, amount: 10.01 }))
      .toEqual({ approved: false, reason: 'The refund is more than what is left of the payment.' });
  });

  test('never more than the payment, never zero or negative', () => {
    expect(bank.refund({ paid: 40, amount: 41 }).approved).toBe(false);
    expect(bank.refund({ paid: 40, amount: 0 }).reason).toBe('The refund amount must be more than zero.');
    expect(bank.refund({ paid: 40, amount: -5 }).approved).toBe(false);
    expect(bank.refund({ paid: 0, amount: 5 }).reason).toBe('There is no payment to refund.');
  });

  test('works in cents: 0.1 + 0.2 of 0.3 paid is allowed', () => {
    expect(bank.refund({ paid: 0.3, alreadyRefunded: 0.1, amount: 0.2 })).toEqual({ approved: true, remaining: 0 });
  });
});

describe('payToCard (saves the refund on the payment)', () => {
  test('a full refund marks the payment as refunded', async () => {
    await expect(payToCard(50, 40)).resolves.toEqual({ refunded: true, amount: 40, cardLast4: '4242', totalRefunded: 40 });
    expect(saved()).toMatchObject({ refunded_amount: 40, status: 'refunded' });
  });

  test('two partial refunds add up, a third one over the payment is refused', async () => {
    await payToCard(50, 15);
    expect(saved()).toMatchObject({ refunded_amount: 15, status: 'partially_refunded' });
    await payToCard(50, 25);
    expect(saved()).toMatchObject({ refunded_amount: 40, status: 'refunded' });
    const third = await payToCard(50, 1);
    expect(third).toMatchObject({ refunded: false, reason: 'The refund is more than what is left of the payment.' });
    expect(saved().refunded_amount).toBe(40);
  });

  test('an order without a card payment is not refunded', async () => {
    await expect(payToCard(77, 10)).resolves.toEqual({ refunded: false, reason: 'No card payment was found for this order.' });
  });

  test('a refund that changed the payment in between is not counted twice', async () => {
    // Simulate another refund saving 10 right after this one read the payment
    const realFrom = fake.client.from;
    let reads = 0;
    jest.spyOn(fake.client, 'from').mockImplementation((table) => {
      const q = realFrom(table);
      if (table === 'payments') {
        const realMaybe = q.maybeSingle;
        q.maybeSingle = async () => {
          const result = await realMaybe();
          reads += 1;
          if (reads === 1) saved().refunded_amount = 10; // the other refund wins first
          return result;
        };
      }
      return q;
    });
    const result = await payToCard(50, 30);
    expect(reads).toBe(2); // the first update matched no row, so it read again
    expect(result).toMatchObject({ refunded: true, totalRefunded: 40 });
    expect(saved()).toMatchObject({ refunded_amount: 40, status: 'refunded' });
  });
});

describe('refundToCard (refund + email)', () => {
  test('a cancelled order: money back to the card and an email naming the card', async () => {
    const result = await refundToCard({ orderId: 50, userId: 'u-ayse', amount: 40, kind: 'cancel' });
    expect(result).toEqual({ refunded: true, amount: 40, cardLast4: '4242' });
    await flush();
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail).toMatchObject({ to: 'ayse@example.test', subject: 'Your SkinWise order #50 was cancelled: $40.00 refunded' });
    expect(mail.text).toContain('Hi Ayse Yilmaz,');
    expect(mail.text).toContain('sent back to the card ending in 4242');
  });

  test('an approved return: the email names the product and the amount', async () => {
    await refundToCard({ orderId: 50, userId: 'u-ayse', amount: 20, kind: 'return', name: 'Ayse', product: 'Vitamin C Serum', quantity: 2 });
    await flush();
    const mail = sendMail.mock.calls[0][0];
    expect(mail.subject).toBe('Your SkinWise refund of $20.00 was approved');
    expect(mail.text).toContain('2 x "Vitamin C Serum" you returned from order #50');
    expect(mail.text).toContain('card ending in 4242');
  });

  test('if the bank refuses, the reason is returned and the email does not promise a card number', async () => {
    const result = await refundToCard({ orderId: 50, userId: 'u-ayse', amount: 99, kind: 'cancel' });
    expect(result).toEqual({ refunded: false, reason: 'The refund is more than what is left of the payment.' });
    expect(saved().refunded_amount).toBe(0);
    await flush();
    expect(sendMail.mock.calls[0][0].text).toContain('the card you paid with');
  });

  test('a failed email never undoes the refund', async () => {
    sendMail.mockRejectedValueOnce(new Error('SMTP down'));
    const result = await refundToCard({ orderId: 50, userId: 'u-ayse', amount: 40, kind: 'cancel' });
    await flush();
    expect(result.refunded).toBe(true);
    expect(saved().status).toBe('refunded');
  });
});

describe('refundEmail text', () => {
  test('escapes product names in the HTML version', () => {
    const mail = refundEmail({ name: 'A', product: '<b>X</b>', quantity: 1, amount: 5, orderId: 3, cardLast4: '1111' });
    expect(mail.html).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>X</b>');
  });
});
