// Profile rules (Madde 14): a customer has a name, tax ID, email, home address and password.
// Sign-up only asks for name, email and password (DP-13); the tax ID and home address
// are filled in on the profile page. Pure functions, so they are easy to test.

const MAX_NAME_LENGTH = 100;
const MAX_ADDRESS_LENGTH = 500;
// Turkish tax number (VKN, 10 digits) or national ID number (TCKN, 11 digits)
const TAX_ID_FORMAT = /^[0-9]{10,11}$/;

// Checks PATCH /auth/me. Every field is optional, but at least one must be sent.
// Returns { values } with the database column names, or { error } with a message.
function cleanProfileUpdate(body) {
  const input = body && typeof body === 'object' ? body : {};
  const values = {};

  if (input.name !== undefined) {
    if (typeof input.name !== 'string' || input.name.trim() === '') return { error: 'Name cannot be empty' };
    if (input.name.trim().length > MAX_NAME_LENGTH) return { error: `Name must be at most ${MAX_NAME_LENGTH} characters` };
    values.full_name = input.name.trim();
  }

  if (input.taxId !== undefined) {
    if (typeof input.taxId !== 'string') return { error: 'Tax ID must be text' };
    const taxId = input.taxId.replace(/\s+/g, '');
    if (taxId !== '' && !TAX_ID_FORMAT.test(taxId)) return { error: 'Tax ID must be 10 or 11 digits' };
    values.tax_id = taxId;
  }

  if (input.address !== undefined) {
    if (typeof input.address !== 'string') return { error: 'Address must be text' };
    if (input.address.trim().length > MAX_ADDRESS_LENGTH) return { error: `Address must be at most ${MAX_ADDRESS_LENGTH} characters` };
    values.address = input.address.trim();
  }

  if (Object.keys(values).length === 0) return { error: 'Nothing to update' };
  return { values };
}

module.exports = { cleanProfileUpdate, MAX_NAME_LENGTH, MAX_ADDRESS_LENGTH, TAX_ID_FORMAT };
