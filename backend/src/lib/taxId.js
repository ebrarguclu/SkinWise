// Tax ID asked at checkout and printed on the invoice (requirement 14).
// In Turkey a company has a 10-digit tax number (VKN) and a person uses the
// 11-digit T.C. identity number (TCKN), so 10 or 11 digits are accepted.
const normalizeTaxId = (value) => String(value ?? '').replace(/\s/g, '');

// Returns an error message, or null when the tax ID is fine.
function validateTaxId(value) {
  const taxId = normalizeTaxId(value);
  if (!taxId) return 'Enter your tax ID';
  if (!/^\d{10,11}$/.test(taxId)) return 'Tax ID must be 10 or 11 digits';
  return null;
}

module.exports = { normalizeTaxId, validateTaxId };
