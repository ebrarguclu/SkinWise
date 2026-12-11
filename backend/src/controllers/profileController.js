// Profile page (Madde 14): the customer sees and edits name, tax ID and home address.
// Uses the shared client because users cannot write profiles directly (RLS): this way
// nobody can change their own role. Only these three columns are ever written,
// and only on the row of the logged-in user (id from the token).
const supabase = require('../config/supabaseClient');
const { cleanProfileUpdate } = require('../lib/profileRules');

// PATCH /auth/me  body: { name?, taxId?, address? } -> the updated profile
async function updateMe(req, res) {
  const { values, error: inputError } = cleanProfileUpdate(req.body);
  if (inputError) return res.status(400).json({ error: inputError });

  const { data, error } = await supabase
    .from('profiles')
    .update(values)
    .eq('id', req.user.id)
    .select('full_name, tax_id, address, role')
    .maybeSingle();

  if (error) {
    console.error('Profile update error:', error.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
  if (!data) return res.status(404).json({ error: 'Profile not found' });

  return res.status(200).json({
    id: req.user.id,
    email: req.user.email,
    name: data.full_name,
    taxId: data.tax_id,
    address: data.address,
    role: data.role,
  });
}

module.exports = { updateMe };
