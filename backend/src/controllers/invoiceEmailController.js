const { InvoiceError } = require('./invoiceController');
const { sendInvoiceEmail } = require('../lib/invoiceEmail');
const { createEmailLimiter } = require('../lib/emailLimiter');

const limiter = createEmailLimiter();

// POST /orders/:id/invoice/email -> emails the PDF invoice of the user's own order (Jira DP-57).
// Used by the "Email me the invoice" button; checkout uses sendInvoiceEmailSafely after payment.
// Limited (bug fix): the same invoice once a minute, at most 10 emails an hour per user -> 429.
async function emailInvoice(req, res) {
  const userId = req.user.id;
  const orderId = String(req.params.id);
  const limit = limiter.check(userId, orderId);
  if (!limit.allowed) {
    res.set('Retry-After', String(limit.retryAfterSeconds));
    return res.status(429).json({
      error: 'Please wait before sending the invoice again',
      retryAfterSeconds: limit.retryAfterSeconds,
    });
  }

  try {
    const { to, emailedAt } = await sendInvoiceEmail(req.user, req.params.id);
    limiter.record(userId, orderId);
    return res.status(200).json({ sent: true, to, emailedAt });
  } catch (error) {
    if (error instanceof InvoiceError) return res.status(error.status).json({ error: error.message });
    if (error.code === 'EMAIL_NOT_CONFIGURED') {
      console.error(error.message);
      return res.status(503).json({ error: 'Email is not available right now' });
    }
    if (error.code === 'NO_EMAIL_ADDRESS') {
      return res.status(400).json({ error: 'Your account has no email address' });
    }
    console.error('Invoice email error:', error.message);
    return res.status(502).json({ error: 'The invoice email could not be sent. Please try again later.' });
  }
}

// Only for tests: start with an empty limiter
function resetEmailLimiter(options) {
  Object.assign(limiter, createEmailLimiter(options));
}

module.exports = { emailInvoice, resetEmailLimiter };
