// DP-44: card details are never stored or logged, and bad input gets a clear 400.
jest.mock('../src/config/supabaseFactory', () => ({
  createAuthClient: jest.fn(),
  createUserClient: jest.fn(),
  db: { from: jest.fn() },
}));
jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn() }));

const { maskCardNumbers } = require('../src/lib/redact');
const { cardFingerprint } = require('../src/lib/mockBank');
const { createAuthClient } = require('../src/config/supabaseFactory');
const { register } = require('../src/controllers/authController');
const { prepareOrder } = require('../src/controllers/orderController');
const app = require('../src/app');

function mockRes() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

describe('card details', () => {
  test('only the last 4 digits and a hash are kept, never the number', () => {
    const { last4, hash } = cardFingerprint('4242 4242 4242 4242');
    expect(last4).toBe('4242');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain('4242424242424242');
  });

  test('card numbers are masked before logging', () => {
    expect(maskCardNumbers('card 4242 4242 4242 4242 failed')).toBe('card **** 4242 failed');
    expect(maskCardNumbers('card 4000-0000-0000-0002')).toBe('card **** 0002');
    expect(maskCardNumbers('order 1234 total 59.90')).toBe('order 1234 total 59.90');
  });
});

describe('sign-up input', () => {
  beforeEach(() => createAuthClient.mockReturnValue({ auth: { signUp: jest.fn(), admin: { createUser: jest.fn() } } }));
  // taxId and address are optional at sign-up (Madde 14)
  const body = { name: 'Ada', taxId: '1234567890', address: 'Istanbul', email: 'ada@example.test', password: 'test-pass-1' };

  test.each([
    ['a bad email', { email: 'not-an-email' }, /valid email/],
    ['a very long name', { name: 'a'.repeat(101) }, /Name must be at most/],
    ['a very long password', { password: 'p'.repeat(73) }, /Password must be at most/],
    ['a tax ID with letters', { taxId: '12345abcde' }, /Tax ID must be 10 or 11 digits/],
  ])('returns 400 for %s', async (_label, change, message) => {
    const res = mockRes();
    await register({ body: { ...body, ...change } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].error).toMatch(message);
  });
});

describe('order input', () => {
  test('returns 400 for a delivery address over 500 characters', async () => {
    const result = await prepareOrder('user-1', 'x'.repeat(501));
    expect(result.error.status).toBe(400);
    expect(result.error.body.error).toMatch(/at most 500/);
  });
});

describe('request body', () => {
  let server;
  let baseUrl;
  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  test('broken JSON gets a 400 JSON answer without echoing the body', async () => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"card":"4242424242424242",',
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'Request body is not valid JSON' });
    expect(text).not.toContain('4242');
  });

  test('a body over 100kb gets 413', async () => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a'.repeat(120 * 1024) }),
    });
    expect(res.status).toBe(413);
  });
});
