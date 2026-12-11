const { createAuthClient } = require('../config/supabaseFactory');
const { TAX_ID_FORMAT, MAX_ADDRESS_LENGTH } = require('../lib/profileRules');

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72; // Supabase (bcrypt) ignores anything longer
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isText = (value) => typeof value === 'string' && value.trim() !== '';

function sessionResponse(session) {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
  };
}

// Supabase returns 429 for two different limits:
// - over_email_send_rate_limit: the whole project has sent too many emails this hour.
//   With email confirmation on, every sign-up sends one, so a brand-new user can hit
//   it on their first try because of sign-ups by other people.
// - any other 429 (e.g. over_request_rate_limit): too many requests from this person.
function tooManyRequests(res, error) {
  console.error('Supabase rate limit:', error.code || 'unknown', '-', error.message);
  if (error.code === 'over_email_send_rate_limit') {
    return res.status(429).json({
      error: 'We could not send the confirmation email because too many emails were sent recently. Please try again in a little while',
      reason: 'email_limit',
    });
  }
  return res.status(429).json({ error: 'Too many attempts. Please try again later', reason: 'too_many_requests' });
}

// Optional at sign-up (Madde 14): tax ID and home address. They can also be added
// later on the profile page. Returns { values } or { error }.
function cleanOptionalProfile({ taxId, address }) {
  const values = { tax_id: '', address: '' };
  if (taxId !== undefined && taxId !== null && taxId !== '') {
    if (typeof taxId !== 'string') return { error: 'Tax ID must be text' };
    const digits = taxId.replace(/\s+/g, '');
    if (!TAX_ID_FORMAT.test(digits)) return { error: 'Tax ID must be 10 or 11 digits' };
    values.tax_id = digits;
  }
  if (address !== undefined && address !== null && address !== '') {
    if (typeof address !== 'string') return { error: 'Address must be text' };
    if (address.trim().length > MAX_ADDRESS_LENGTH) return { error: `Address must be at most ${MAX_ADDRESS_LENGTH} characters` };
    values.address = address.trim();
  }
  return { values };
}

const alreadyRegistered = (error) => ['user_already_exists', 'email_exists'].includes(error.code)
  || /already (been )?registered|already exists/i.test(error.message || '');

// The secret key may create users; the publishable key may not (401/403).
const notAllowedToCreate = (error) => error.status === 401 || error.status === 403 || error.code === 'not_admin';

// Old way, only used when the backend runs with the publishable key: Supabase signs
// the user up itself and, if email confirmation is on, sends a confirmation email.
async function registerWithSignUp(res, { email, password, metadata }) {
  const { data, error } = await createAuthClient().auth.signUp({ email, password, options: { data: metadata } });

  if (error) {
    if (alreadyRegistered(error)) return res.status(409).json({ error: 'This email is already registered' });
    if (error.status === 429) return tooManyRequests(res, error);
    if (error.status && error.status < 500) return res.status(400).json({ error: error.message });
    return res.status(500).json({ error: error.message });
  }
  // With email confirmation on, Supabase returns empty identities instead of an error
  if (data.user && data.user.identities && data.user.identities.length === 0) {
    return res.status(409).json({ error: 'This email is already registered' });
  }
  return res.status(201).json({ session: data.session ? sessionResponse(data.session) : null });
}

// POST /auth/register  body: { name, email, password, taxId?, address? }
// Madde 14: a customer has a name, tax ID, email, home address and password.
// Madde 17: the password is hashed by Supabase Auth (bcrypt); we never store it.
//
// The account is made with the secret key as an already confirmed user, so Supabase
// sends no confirmation email. Email confirmation is not a requirement, and Supabase's
// built-in mailer only allows a few emails an hour, which blocked sign-ups.
// Then the user is logged in at once and gets a session.
async function register(req, res) {
  const { name, email, password, taxId, address } = req.body || {};

  if (![name, email].every(isText) || typeof password !== 'string') {
    return res.status(400).json({ error: 'All fields are required' });
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters` });
  }
  if (name.trim().length > MAX_NAME_LENGTH) {
    return res.status(400).json({ error: `Name must be at most ${MAX_NAME_LENGTH} characters` });
  }
  if (email.trim().length > MAX_EMAIL_LENGTH || !EMAIL_FORMAT.test(email.trim())) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  const optional = cleanOptionalProfile({ taxId, address });
  if (optional.error) return res.status(400).json({ error: optional.error });

  const cleanEmail = email.trim();
  // The profile row is made by the database trigger from these values. The role is
  // never sent: everybody starts as a customer.
  const metadata = { full_name: name.trim(), tax_id: optional.values.tax_id, address: optional.values.address };

  const { error } = await createAuthClient().auth.admin.createUser({
    email: cleanEmail,
    password,
    email_confirm: true,
    user_metadata: metadata,
  });

  if (error) {
    if (alreadyRegistered(error)) return res.status(409).json({ error: 'This email is already registered' });
    if (notAllowedToCreate(error)) return registerWithSignUp(res, { email: cleanEmail, password, metadata });
    if (error.status === 429) return tooManyRequests(res, error);
    if (error.status && error.status < 500) return res.status(400).json({ error: error.message });
    return res.status(500).json({ error: error.message });
  }

  // Log the new user in. If this fails the account still exists, so the user can log in herself.
  const { data: login, error: loginError } = await createAuthClient().auth.signInWithPassword({ email: cleanEmail, password });
  if (loginError || !login || !login.session) {
    console.error('Account created but automatic login failed:', loginError ? loginError.message : 'no session');
    return res.status(201).json({ session: null });
  }
  return res.status(201).json({ session: sessionResponse(login.session) });
}

async function login(req, res) {
  const { email, password } = req.body || {};

  if (!isText(email) || !isText(password)) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const { data, error } = await createAuthClient().auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) {
    if (error.code === 'email_not_confirmed') {
      return res.status(403).json({ error: 'Please confirm your email before logging in' });
    }
    if (error.status === 429) {
      return tooManyRequests(res, error);
    }
    if (error.status && error.status < 500) {
      return res.status(401).json({ error: 'Incorrect email or password' });
    }
    return res.status(500).json({ error: error.message });
  }

  return res.status(200).json({ session: sessionResponse(data.session) });
}

async function refresh(req, res) {
  const { refreshToken } = req.body || {};

  if (!isText(refreshToken)) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }

  const { data, error } = await createAuthClient().auth.refreshSession({ refresh_token: refreshToken });

  if (error || !data.session) {
    if (error && (!error.status || error.status >= 500)) {
      return res.status(500).json({ error: error.message });
    }
    return res.status(401).json({ error: 'Invalid or expired session' });
  }

  return res.status(200).json({ session: sessionResponse(data.session) });
}

async function logout(req, res) {
  const { error } = await createAuthClient().auth.admin.signOut(req.token, 'local');

  if (error) {
    return res.status(500).json({ error: error.message });
  }
  return res.status(204).end();
}

async function getMe(req, res) {
  const { data, error } = await req.supabase
    .from('profiles')
    .select('full_name, tax_id, address, role')
    .eq('id', req.user.id)
    .maybeSingle();

  if (error) {
    return res.status(500).json({ error: error.message });
  }
  if (!data) {
    return res.status(404).json({ error: 'Profile not found' });
  }

  return res.status(200).json({
    id: req.user.id,
    email: req.user.email,
    name: data.full_name,
    taxId: data.tax_id,
    address: data.address,
    role: data.role,
  });
}

module.exports = { register, login, refresh, logout, getMe };
