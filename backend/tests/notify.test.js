// notify.js on its own (DP-87): the discount email, the lookup of email addresses and
// the sending loop. Supabase is the in-memory fake, mail sending is mocked (no SMTP).
jest.mock('../src/config/supabaseClient', () => require('./helpers/fakeSupabase').client);
jest.mock('../src/lib/mailer', () => ({ sendMail: jest.fn(async () => ({})) }));

const fake = require('./helpers/fakeSupabase');
const { sendMail } = require('../src/lib/mailer');
const { emailsOf, discountEmail, notifyDiscount } = require('../src/lib/notify');

const details = { product: 'Niacinamide Serum', rate: 25, oldPrice: 20, newPrice: 15 };

beforeEach(() => {
  sendMail.mockReset();
  sendMail.mockResolvedValue({});
  fake.reset({ profiles: [] });
  fake.addUser('t-ayse', { id: 'u-ayse', email: 'ayse@example.test', name: 'Ayse' });
  fake.addUser('t-mert', { id: 'u-mert', email: 'mert@example.test', name: 'Mert' });
});
afterEach(() => jest.restoreAllMocks());

describe('discountEmail', () => {
  test('the subject names the product and the rate', () => {
    expect(discountEmail({ name: 'Ayse', ...details }).subject).toBe('Niacinamide Serum is now 25% off at SkinWise');
  });

  test('the text greets the customer and shows the new and the old price', () => {
    expect(discountEmail({ name: 'Ayse', ...details }).text).toBe([
      'Hi Ayse,',
      '',
      'Good news: "Niacinamide Serum" from your wishlist is now 25% off.',
      'New price: $15.00 (was $20.00).',
      '',
      'SkinWise',
    ].join('\n'));
  });

  test('without a name the greeting is just "Hi,"', () => {
    const { text, html } = discountEmail({ name: '', ...details });
    expect(text.startsWith('Hi,\n')).toBe(true);
    expect(html.startsWith('<p>Hi,</p>')).toBe(true);
  });

  test('prices are shown with two decimals', () => {
    const { text, html } = discountEmail({ ...details, oldPrice: '10', newPrice: 8.5 });
    expect(text).toContain('New price: $8.50 (was $10.00).');
    expect(html).toContain('<strong>$8.50</strong>');
    expect(html).toContain('<s>$10.00</s>');
  });

  test('HTML in the product name is escaped in the html part', () => {
    const product = `<script>alert("x")</script> & 'Co'`;
    const { html } = discountEmail({ name: 'Ayse', ...details, product });

    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;Co&#39;');
    expect(html).not.toContain('<script>');
  });

  test('HTML in the customer name is escaped in the html part', () => {
    const { html } = discountEmail({ name: '<b>Eve</b>', ...details });
    expect(html).toContain('Hi &lt;b&gt;Eve&lt;/b&gt;,');
    expect(html).not.toContain('<b>Eve');
  });

  test('the plain text and the subject keep the product name as it is', () => {
    const { subject, text } = discountEmail({ name: 'Ayse', ...details, product: 'A & B <Serum>' });
    expect(subject).toContain('A & B <Serum>');
    expect(text).toContain('"A & B <Serum>"');
  });
});

describe('emailsOf', () => {
  test('gives the email of each user id', async () => {
    expect(await emailsOf(['u-ayse', 'u-mert'])).toEqual({ 'u-ayse': 'ayse@example.test', 'u-mert': 'mert@example.test' });
  });

  test('looks up each user only once', async () => {
    const lookup = jest.spyOn(fake.client.auth.admin, 'getUserById');
    await emailsOf(['u-ayse', 'u-ayse', 'u-ayse']);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  test('leaves out a user who has no account or an empty email', async () => {
    fake.addUser('t-empty', { id: 'u-empty', email: '' });
    expect(await emailsOf(['u-ghost', 'u-empty', 'u-ayse'])).toEqual({ 'u-ayse': 'ayse@example.test' });
  });

  test('a lookup that throws is logged and the other users are still found', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(fake.client.auth.admin, 'getUserById').mockImplementationOnce(async () => { throw new Error('boom'); });

    expect(await emailsOf(['u-ayse', 'u-mert'])).toEqual({ 'u-mert': 'mert@example.test' });
    expect(logged).toHaveBeenCalledWith('Could not read the email of a user:', 'boom');
  });
});

describe('notifyDiscount', () => {
  test('with nobody to tell it returns 0 and touches neither the lookup nor the mail server', async () => {
    const lookup = jest.spyOn(fake.client.auth.admin, 'getUserById');
    expect(await notifyDiscount([], details)).toBe(0);
    expect(lookup).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('sends each customer an email to the address of their account, with their own name', async () => {
    const sent = await notifyDiscount([{ userId: 'u-ayse', name: 'Ayse' }, { userId: 'u-mert', name: 'Mert' }], details);

    expect(sent).toBe(2);
    expect(sendMail).toHaveBeenNthCalledWith(1, expect.objectContaining({
      to: 'ayse@example.test', subject: 'Niacinamide Serum is now 25% off at SkinWise', text: expect.stringContaining('Hi Ayse,'),
    }));
    expect(sendMail).toHaveBeenNthCalledWith(2, expect.objectContaining({ to: 'mert@example.test', text: expect.stringContaining('Hi Mert,') }));
    expect(sendMail.mock.calls[0][0].html).toContain('<strong>25% off</strong>');
  });

  test('a customer without an email address is skipped and not counted', async () => {
    const sent = await notifyDiscount([{ userId: 'u-ghost', name: 'Ghost' }, { userId: 'u-ayse', name: 'Ayse' }], details);

    expect(sent).toBe(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  test('a failed send is logged and not counted, and the next customers are still emailed', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    sendMail.mockRejectedValueOnce(new Error('smtp down'));

    const sent = await notifyDiscount([{ userId: 'u-ayse', name: 'Ayse' }, { userId: 'u-mert', name: 'Mert' }], details);

    expect(sent).toBe(1);
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('was not sent'), 'smtp down');
  });

  test('an email address is looked up once even if the same customer is listed twice', async () => {
    const lookup = jest.spyOn(fake.client.auth.admin, 'getUserById');
    await notifyDiscount([{ userId: 'u-ayse', name: 'Ayse' }, { userId: 'u-ayse', name: 'Ayse' }], details);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
