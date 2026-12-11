// Gercek Supabase'e gitmemek icin client'lari sahtesiyle degistiriyoruz
jest.mock('../src/config/supabaseFactory', () => ({
  createAuthClient: jest.fn(),
  createUserClient: jest.fn(),
}));

const { createAuthClient } = require('../src/config/supabaseFactory');
const { register, login, refresh, logout, getMe } = require('../src/controllers/authController');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.end = jest.fn().mockReturnValue(res);
  return res;
}

function mockAuth(methods) {
  createAuthClient.mockReturnValue({ auth: methods });
  return methods;
}

const validBody = {
  name: ' Ada ',
  email: 'ada@example.test',
  password: 'test-pass-1',
};
const session = { access_token: 'access', refresh_token: 'refresh' };

// Sign-up makes a confirmed user with the secret key (no confirmation email), then logs in.
const created = () => ({ data: { user: { id: 'new-id' } }, error: null });
const loggedIn = () => ({ data: { session }, error: null });
function mockSignUpFlow({ createUser = created(), signIn = loggedIn(), signUp } = {}) {
  return mockAuth({
    admin: { createUser: jest.fn().mockResolvedValue(createUser) },
    signInWithPassword: jest.fn().mockResolvedValue(signIn),
    signUp: signUp || jest.fn(),
  });
}

describe('POST /auth/register', () => {
  test('returns 400 when a field is missing', async () => {
    const auth = mockSignUpFlow();
    const res = mockRes();
    await register({ body: { ...validBody, name: '  ' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(auth.admin.createUser).not.toHaveBeenCalled();
  });

  test('returns 400 when there is no body', async () => {
    mockSignUpFlow();
    const res = mockRes();
    await register({}, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('makes a confirmed user, so no confirmation email is sent, and logs her in', async () => {
    const auth = mockSignUpFlow();
    const res = mockRes();
    await register({ body: validBody }, res);
    expect(auth.admin.createUser).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'test-pass-1',
      email_confirm: true,
      user_metadata: { full_name: 'Ada', tax_id: '', address: '' },
    });
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'ada@example.test', password: 'test-pass-1' });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ session: { accessToken: 'access', refreshToken: 'refresh' } });
  });

  test('saves the optional tax ID and home address (Madde 14)', async () => {
    const auth = mockSignUpFlow();
    await register({ body: { ...validBody, taxId: '123 456 7890', address: ' Tuzla, Istanbul ' } }, mockRes());
    expect(auth.admin.createUser.mock.calls[0][0].user_metadata).toEqual({
      full_name: 'Ada', tax_id: '1234567890', address: 'Tuzla, Istanbul',
    });
  });

  test.each([
    ['a tax ID that is not 10 or 11 digits', { taxId: '12345' }, /Tax ID/],
    ['an address over 500 characters', { address: 'x'.repeat(501) }, /Address must be at most/],
  ])('returns 400 for %s', async (_label, change, message) => {
    const auth = mockSignUpFlow();
    const res = mockRes();
    await register({ body: { ...validBody, ...change } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].error).toMatch(message);
    expect(auth.admin.createUser).not.toHaveBeenCalled();
  });

  test('returns 400 for a short password', async () => {
    const auth = mockSignUpFlow();
    const res = mockRes();
    await register({ body: { ...validBody, password: 'short' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(auth.admin.createUser).not.toHaveBeenCalled();
  });

  test('ignores a role sent by the client', async () => {
    const auth = mockSignUpFlow();
    const res = mockRes();
    await register({ body: { ...validBody, role: 'sales_manager' } }, res);
    expect(auth.admin.createUser.mock.calls[0][0].user_metadata).not.toHaveProperty('role');
    expect(auth.admin.createUser.mock.calls[0][0]).not.toHaveProperty('role');
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test.each([
    [{ code: 'email_exists', status: 422, message: 'A user with this email address has already been registered' }],
    [{ code: 'user_already_exists', status: 422, message: 'exists' }],
  ])('returns 409 for an existing email (%o)', async (error) => {
    mockSignUpFlow({ createUser: { data: { user: null }, error } });
    const res = mockRes();
    await register({ body: validBody }, res);
    expect(res.status).toHaveBeenCalledWith(409);
  });

  test('the account is kept when the automatic login fails; the user logs in herself', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockSignUpFlow({ signIn: { data: { session: null }, error: { status: 500, message: 'down' } } });
    const res = mockRes();
    await register({ body: validBody }, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ session: null });
    jest.restoreAllMocks();
  });

  describe('with the publishable key (cannot create users): falls back to Supabase sign-up', () => {
    const notAdmin = { data: { user: null }, error: { status: 403, code: 'not_admin', message: 'User not allowed' } };

    test('signs up the old way', async () => {
      const auth = mockSignUpFlow({
        createUser: notAdmin,
        signUp: jest.fn().mockResolvedValue({ data: { user: { identities: [{}] }, session }, error: null }),
      });
      const res = mockRes();
      await register({ body: validBody }, res);
      expect(auth.signUp.mock.calls[0][0].options.data).toEqual({ full_name: 'Ada', tax_id: '', address: '' });
      expect(res.status).toHaveBeenCalledWith(201);
    });

    test('returns a null session when email confirmation is required', async () => {
      mockSignUpFlow({
        createUser: notAdmin,
        signUp: jest.fn().mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null }),
      });
      const res = mockRes();
      await register({ body: validBody }, res);
      expect(res.json).toHaveBeenCalledWith({ session: null });
    });

    test('returns 409 for an existing email when confirmation hides the error', async () => {
      mockSignUpFlow({
        createUser: notAdmin,
        signUp: jest.fn().mockResolvedValue({ data: { user: { identities: [] }, session: null }, error: null }),
      });
      const res = mockRes();
      await register({ body: validBody }, res);
      expect(res.status).toHaveBeenCalledWith(409);
    });

    describe('when Supabase returns 429', () => {
      beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
      afterEach(() => jest.restoreAllMocks());

      const rateLimited = (code) => mockSignUpFlow({
        createUser: notAdmin,
        signUp: jest.fn().mockResolvedValue({
          data: { user: null, session: null },
          error: { status: 429, code, message: 'rate limit exceeded' },
        }),
      });

      test('explains the project email limit instead of blaming the user', async () => {
        rateLimited('over_email_send_rate_limit');
        const res = mockRes();
        await register({ body: validBody }, res);
        expect(res.status).toHaveBeenCalledWith(429);
        const body = res.json.mock.calls[0][0];
        expect(body.reason).toBe('email_limit');
        expect(body.error).toMatch(/confirmation email/);
      });

      test('says "too many attempts" for a request rate limit', async () => {
        rateLimited('over_request_rate_limit');
        const res = mockRes();
        await register({ body: validBody }, res);
        expect(res.json).toHaveBeenCalledWith({
          error: 'Too many attempts. Please try again later',
          reason: 'too_many_requests',
        });
      });

      test('logs the Supabase error code so the cause can be found', async () => {
        rateLimited('over_email_send_rate_limit');
        await register({ body: validBody }, mockRes());
        expect(console.error).toHaveBeenCalledWith(
          'Supabase rate limit:', 'over_email_send_rate_limit', '-', 'rate limit exceeded',
        );
      });
    });
  });
});

describe('POST /auth/login', () => {
  test('returns 429 "too many attempts" when Supabase rate-limits the login', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockAuth({
      signInWithPassword: jest.fn().mockResolvedValue({
        data: { session: null },
        error: { status: 429, code: 'over_request_rate_limit', message: 'rate limit exceeded' },
      }),
    });
    const res = mockRes();
    await login({ body: { email: 'ada@example.test', password: 'test-pass-1' } }, res);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json.mock.calls[0][0].reason).toBe('too_many_requests');
    jest.restoreAllMocks();
  });

  test('returns 200 and the session', async () => {
    mockAuth({ signInWithPassword: jest.fn().mockResolvedValue({ data: { session }, error: null }) });
    const res = mockRes();
    await login({ body: { email: 'ada@example.test', password: 'test-pass-1' } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ session: { accessToken: 'access', refreshToken: 'refresh' } });
  });

  test('returns 401 with a generic message for wrong credentials', async () => {
    mockAuth({
      signInWithPassword: jest.fn().mockResolvedValue({
        data: {},
        error: { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
      }),
    });
    const res = mockRes();
    await login({ body: { email: 'ada@example.test', password: 'wrong-pass' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Incorrect email or password' });
  });

  test('returns 403 when the email is not confirmed', async () => {
    mockAuth({
      signInWithPassword: jest.fn().mockResolvedValue({
        data: {},
        error: { code: 'email_not_confirmed', status: 400, message: 'Email not confirmed' },
      }),
    });
    const res = mockRes();
    await login({ body: { email: 'ada@example.test', password: 'test-pass-1' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  test('returns 400 when the password is missing', async () => {
    mockAuth({ signInWithPassword: jest.fn() });
    const res = mockRes();
    await login({ body: { email: 'ada@example.test' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('POST /auth/refresh', () => {
  test('returns a new session', async () => {
    mockAuth({ refreshSession: jest.fn().mockResolvedValue({ data: { session }, error: null }) });
    const res = mockRes();
    await refresh({ body: { refreshToken: 'old' } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('returns 401 for an invalid refresh token', async () => {
    mockAuth({
      refreshSession: jest.fn().mockResolvedValue({ data: { session: null }, error: { status: 400, message: 'bad' } }),
    });
    const res = mockRes();
    await refresh({ body: { refreshToken: 'bad' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('POST /auth/logout', () => {
  test('revokes the current session', async () => {
    const signOut = jest.fn().mockResolvedValue({ error: null });
    mockAuth({ admin: { signOut } });
    const res = mockRes();
    await logout({ token: 'access' }, res);
    expect(signOut).toHaveBeenCalledWith('access', 'local');
    expect(res.status).toHaveBeenCalledWith(204);
  });
});

describe('GET /auth/me', () => {
  function reqWithProfile(result) {
    const maybeSingle = jest.fn().mockResolvedValue(result);
    const eq = jest.fn().mockReturnValue({ maybeSingle });
    return {
      user: { id: 'user-1', email: 'ada@example.test' },
      supabase: { from: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ eq }) }) },
    };
  }

  test('returns the profile', async () => {
    const req = reqWithProfile({
      data: { full_name: 'Ada', tax_id: '123', address: 'Istanbul', role: 'customer' },
      error: null,
    });
    const res = mockRes();
    await getMe(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      id: 'user-1',
      email: 'ada@example.test',
      name: 'Ada',
      taxId: '123',
      address: 'Istanbul',
      role: 'customer',
    });
  });

  test('returns 404 when there is no profile', async () => {
    const res = mockRes();
    await getMe(reqWithProfile({ data: null, error: null }), res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});
