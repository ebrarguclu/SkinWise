// Bug fix: "Email me the invoice" must not send unlimited emails.
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn() }));
jest.mock('../src/lib/invoiceEmail', () => ({ sendInvoiceEmail: jest.fn() }));

const { sendInvoiceEmail } = require('../src/lib/invoiceEmail');
const { createEmailLimiter, PER_USER_MAX } = require('../src/lib/emailLimiter');
const { emailInvoice, resetEmailLimiter } = require('../src/controllers/invoiceEmailController');

// A clock the tests can move forward
function fakeClock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms) => { time += ms; } };
}

describe('createEmailLimiter', () => {
  test('allows the first email of an invoice', () => {
    const limiter = createEmailLimiter({ now: fakeClock().now });
    expect(limiter.check('user-1', '42')).toEqual({ allowed: true });
  });

  test('blocks the same invoice again within a minute and says how long to wait', () => {
    const clock = fakeClock();
    const limiter = createEmailLimiter({ now: clock.now });
    limiter.record('user-1', '42');
    clock.advance(20 * 1000);

    expect(limiter.check('user-1', '42')).toEqual({ allowed: false, retryAfterSeconds: 40 });
  });

  test('allows the same invoice again after a minute', () => {
    const clock = fakeClock();
    const limiter = createEmailLimiter({ now: clock.now });
    limiter.record('user-1', '42');
    clock.advance(60 * 1000);

    expect(limiter.check('user-1', '42')).toEqual({ allowed: true });
  });

  test('allows another invoice of the same user right away', () => {
    const limiter = createEmailLimiter({ now: fakeClock().now });
    limiter.record('user-1', '42');

    expect(limiter.check('user-1', '43')).toEqual({ allowed: true });
  });

  test('one user\'s emails do not block another user', () => {
    const limiter = createEmailLimiter({ now: fakeClock().now });
    limiter.record('user-1', '42');

    expect(limiter.check('user-2', '42')).toEqual({ allowed: true });
  });

  test(`stops a user after ${PER_USER_MAX} emails in an hour, and allows again after the hour`, () => {
    const clock = fakeClock();
    const limiter = createEmailLimiter({ now: clock.now });
    for (let i = 1; i <= PER_USER_MAX; i += 1) {
      expect(limiter.check('user-1', String(i)).allowed).toBe(true);
      limiter.record('user-1', String(i));
      clock.advance(1000);
    }

    expect(limiter.check('user-1', '99').allowed).toBe(false);
    clock.advance(60 * 60 * 1000);
    expect(limiter.check('user-1', '99')).toEqual({ allowed: true });
  });
});

describe('POST /orders/:id/invoice/email is limited', () => {
  function mockRes() {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    res.set = jest.fn().mockReturnValue(res);
    return res;
  }
  const req = (id = '42', userId = 'user-1') => ({ user: { id: userId, email: 'ayse@example.com' }, params: { id } });

  beforeEach(() => {
    jest.clearAllMocks();
    resetEmailLimiter();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('a second click within a minute gets 429 with Retry-After and sends no email', async () => {
    sendInvoiceEmail.mockResolvedValue({ to: 'ayse@example.com', emailedAt: '2026-12-10T16:00:00Z' });
    await emailInvoice(req(), mockRes());

    const res = mockRes();
    await emailInvoice(req(), res);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.set).toHaveBeenCalledWith('Retry-After', expect.any(String));
    expect(res.json.mock.calls[0][0]).toMatchObject({ error: 'Please wait before sending the invoice again' });
    expect(sendInvoiceEmail).toHaveBeenCalledTimes(1);
  });

  test('a failed email does not count, so the user can try again at once', async () => {
    sendInvoiceEmail.mockRejectedValueOnce(new Error('Connection timeout'));
    sendInvoiceEmail.mockResolvedValueOnce({ to: 'ayse@example.com', emailedAt: '2026-12-10T16:00:00Z' });
    const failed = mockRes();
    await emailInvoice(req(), failed);
    expect(failed.status).toHaveBeenCalledWith(502);

    const retry = mockRes();
    await emailInvoice(req(), retry);
    expect(retry.status).toHaveBeenCalledWith(200);
  });

  test('another invoice can be emailed right after', async () => {
    sendInvoiceEmail.mockResolvedValue({ to: 'ayse@example.com', emailedAt: '2026-12-10T16:00:00Z' });
    await emailInvoice(req('42'), mockRes());

    const res = mockRes();
    await emailInvoice(req('43'), res);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
