// Fake database and fake mail server: no real email is sent by the tests
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn() }));
jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const nodemailer = require('nodemailer');
const supabase = require('../src/config/supabaseClient');
const { isEmailConfigured, smtpOptions, fromAddress, resetTransport } = require('../src/lib/mailer');
const { invoiceEmailContent, sendInvoiceEmail, sendInvoiceEmailSafely } = require('../src/lib/invoiceEmail');
const { emailInvoice, resetEmailLimiter } = require('../src/controllers/invoiceEmailController');

const SMTP_ENV = {
  SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: '465', SMTP_USER: 'skinwise.team@gmail.com',
  SMTP_PASS: 'abcd efgh ijkl mnop', MAIL_FROM: 'SkinWise <skinwise.team@gmail.com>',
};
const savedEnv = { ...process.env };

const orderRow = (over = {}) => ({
  id: 42, user_id: 'user-1', status: 'processing', total_amount: '62.97', delivery_address: 'Tuzla, İstanbul',
  created_at: '2026-12-03T15:00:00Z',
  order_items: [
    { product_id: 20, quantity: 2, unit_price: '22.99', products: { name: 'Vitamin C 15% Serum', model: '30 ml' } },
    { product_id: 31, quantity: 1, unit_price: '16.99', products: { name: 'Rich Barrier Cream', model: '50 ml' } },
  ],
  ...over,
});
const user = { id: 'user-1', email: 'ayse@example.com' };

// Fakes orders / profiles / invoices. Returns what was written to invoices.
function mockDb({ order = { data: orderRow(), error: null }, updateError = null } = {}) {
  const calls = { update: jest.fn(), updateEq: jest.fn() };
  supabase.from.mockImplementation((table) => {
    if (table === 'orders') {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve(order) };
      return chain;
    }
    if (table === 'profiles') {
      return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { full_name: 'Ayşe Yılmaz', tax_id: '1234567890' }, error: null }) }) }) };
    }
    if (table === 'invoices') {
      return {
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { invoice_number: 'INV-2026-000042', created_at: '2026-12-03T15:01:00Z' }, error: null }) }) }),
        update: (row) => { calls.update(row); return { eq: (...args) => { calls.updateEq(...args); return Promise.resolve({ error: updateError }); } }; },
      };
    }
    throw new Error(`unexpected table ${table}`);
  });
  return calls;
}

// Fake mail server; sendMail resolves (sent) or rejects (server refused)
function mockMailServer(result = Promise.resolve({ messageId: '<1@test>' })) {
  const sendMail = jest.fn(() => result);
  nodemailer.createTransport.mockReturnValue({ sendMail });
  return sendMail;
}

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.set = jest.fn().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  process.env = { ...savedEnv, ...SMTP_ENV };
  supabase.from.mockReset();
  nodemailer.createTransport.mockReset();
  resetTransport();
  resetEmailLimiter();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  process.env = { ...savedEnv };
  jest.restoreAllMocks();
});

describe('mailer settings (.env)', () => {
  test('email is configured only when host, user and password are filled in', () => {
    expect(isEmailConfigured(SMTP_ENV)).toBe(true);
    expect(isEmailConfigured({ ...SMTP_ENV, SMTP_PASS: '' })).toBe(false);
    expect(isEmailConfigured({ SMTP_HOST: 'smtp.gmail.com' })).toBe(false);
  });

  test('port 465 uses SSL, port 587 uses STARTTLS', () => {
    expect(smtpOptions(SMTP_ENV)).toMatchObject({ host: 'smtp.gmail.com', port: 465, secure: true });
    expect(smtpOptions({ ...SMTP_ENV, SMTP_PORT: '587' })).toMatchObject({ port: 587, secure: false });
  });

  test('the sender falls back to the SMTP user when MAIL_FROM is empty', () => {
    expect(fromAddress(SMTP_ENV)).toBe('SkinWise <skinwise.team@gmail.com>');
    expect(fromAddress({ ...SMTP_ENV, MAIL_FROM: '' })).toBe('SkinWise <skinwise.team@gmail.com>');
  });

  test('the password is read from .env, not written in the code', () => {
    mockDb();
    mockMailServer();
    return sendInvoiceEmail(user, '42').then(() => {
      expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({
        auth: { user: SMTP_ENV.SMTP_USER, pass: 'abcdefghijklmnop' },
      }));
    });
  });
});

describe('sendInvoiceEmail', () => {
  test('emails the PDF invoice to the customer\'s address', async () => {
    mockDb();
    const sendMail = mockMailServer();
    await sendInvoiceEmail(user, '42');

    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('ayse@example.com');
    expect(mail.from).toBe('SkinWise <skinwise.team@gmail.com>');
    expect(mail.subject).toBe('Your SkinWise invoice INV-2026-000042');
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments[0].filename).toBe('INV-2026-000042.pdf');
    expect(mail.attachments[0].content.subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('saves when the invoice was emailed', async () => {
    const calls = mockDb();
    mockMailServer();
    const result = await sendInvoiceEmail(user, '42');

    expect(calls.update).toHaveBeenCalledWith({ emailed_at: result.emailedAt });
    expect(calls.updateEq).toHaveBeenCalledWith('invoice_number', 'INV-2026-000042');
  });

  test('does not send anything when email is not configured', async () => {
    process.env.SMTP_PASS = '';
    mockDb();
    const sendMail = mockMailServer();

    await expect(sendInvoiceEmail(user, '42')).rejects.toMatchObject({ code: 'EMAIL_NOT_CONFIGURED' });
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('cannot email the invoice of someone else\'s order', async () => {
    mockDb({ order: { data: null, error: null } });
    const sendMail = mockMailServer();

    await expect(sendInvoiceEmail(user, '42')).rejects.toMatchObject({ status: 404 });
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('still counts as sent if only saving emailed_at fails', async () => {
    mockDb({ updateError: { message: 'DB down' } });
    mockMailServer();

    await expect(sendInvoiceEmail(user, '42')).resolves.toMatchObject({ to: 'ayse@example.com' });
  });
});

describe('sendInvoiceEmailSafely (used after payment)', () => {
  test('returns sent: true when the email goes out', async () => {
    mockDb();
    mockMailServer();
    await expect(sendInvoiceEmailSafely(user, '42')).resolves.toMatchObject({ sent: true, to: 'ayse@example.com' });
  });

  test('a failed email is logged and does not throw, so the order is not cancelled', async () => {
    mockDb();
    mockMailServer(Promise.reject(new Error('Invalid login')));

    const result = await sendInvoiceEmailSafely(user, '42');
    expect(result).toEqual({ sent: false, reason: 'SEND_FAILED' });
    expect(console.error).toHaveBeenCalled();
  });

  test('does not write the password into the log', async () => {
    mockDb();
    mockMailServer(Promise.reject(new Error('Invalid login')));
    await sendInvoiceEmailSafely(user, '42');

    const logged = console.error.mock.calls.flat().join(' ');
    expect(logged).not.toContain(SMTP_ENV.SMTP_PASS);
  });
});

describe('invoiceEmailContent', () => {
  const invoice = {
    invoiceNumber: 'INV-2026-000042', customer: { name: 'Ayşe <b>Yılmaz</b>' }, order: { id: 42 }, total: 62.97,
  };

  test('greets the customer and has the order, invoice number and total', () => {
    const { text } = invoiceEmailContent(invoice);
    expect(text).toContain('Hi Ayşe <b>Yılmaz</b>,');
    expect(text).toContain('#42');
    expect(text).toContain('INV-2026-000042');
    expect(text).toContain('$62.97');
  });

  test('escapes HTML in the customer name', () => {
    expect(invoiceEmailContent(invoice).html).toContain('Ayşe &lt;b&gt;Yılmaz&lt;/b&gt;');
  });
});

describe('POST /orders/:id/invoice/email', () => {
  const req = (id = '42') => ({ user, params: { id } });

  test('emails the invoice and returns where it was sent (200)', async () => {
    mockDb();
    mockMailServer();
    const res = mockRes();
    await emailInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ sent: true, to: 'ayse@example.com' });
  });

  test('returns 404 for someone else\'s order', async () => {
    mockDb({ order: { data: null, error: null } });
    mockMailServer();
    const res = mockRes();
    await emailInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('returns 503 when email is not configured', async () => {
    process.env.SMTP_HOST = '';
    mockDb();
    const res = mockRes();
    await emailInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(503);
  });

  test('returns 502 when the mail server refuses the email', async () => {
    mockDb();
    mockMailServer(Promise.reject(new Error('Connection timeout')));
    const res = mockRes();
    await emailInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(502);
  });

  test('returns 400 when the account has no email address', async () => {
    mockDb();
    mockMailServer();
    const res = mockRes();
    await emailInvoice({ user: { id: 'user-1', email: '' }, params: { id: '42' } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});
