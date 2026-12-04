const { InvoiceError } = require('./invoiceController');
const { sendInvoiceEmail } = require('../lib/invoiceEmail');

// POST /orders/:id/invoice/email -> emails the PDF invoice of the user's own order (Jira DP-57).
// Used by the "Email me the invoice" button; checkout uses sendInvoiceEmailSafely after payment.
async function emailInvoice(req, res) {
  try {
    const { to, emailedAt } = await sendInvoiceEmail(req.user, req.params.id);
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

module.exports = { emailInvoice };
