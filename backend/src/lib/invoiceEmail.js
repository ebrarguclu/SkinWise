// Emails the PDF invoice to the customer (Jira DP-57).
//
// For checkout (DP-51): after an approved payment call
//   await sendInvoiceEmailSafely(req.user, orderId)
// It never throws: a failed email is logged and does not cancel the order.
const supabase = require('../config/supabaseClient');
const { sendMail } = require('./mailer');
const { createInvoicePdf, invoiceFileName } = require('./invoicePdf');
const { loadInvoice } = require('../controllers/invoiceController');

const money = (value) => `$${Number(value).toFixed(2)}`;
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

// Subject, plain text and HTML of the email
function invoiceEmailContent(invoice) {
  const name = invoice.customer.name || 'there';
  const subject = `Your SkinWise invoice ${invoice.invoiceNumber}`;
  const text = [
    `Hi ${name},`,
    '',
    `Thank you for your order #${invoice.order.id}. Your invoice ${invoice.invoiceNumber} is attached as a PDF.`,
    `Total: ${money(invoice.total)}`,
    '',
    'SkinWise',
  ].join('\n');
  const html = `<p>Hi ${escapeHtml(name)},</p>`
    + `<p>Thank you for your order <strong>#${invoice.order.id}</strong>. `
    + `Your invoice <strong>${escapeHtml(invoice.invoiceNumber)}</strong> is attached as a PDF.</p>`
    + `<p>Total: <strong>${money(invoice.total)}</strong></p>`
    + '<p>SkinWise</p>';
  return { subject, text, html };
}

// Loads the invoice, creates the PDF, sends it to the customer's email and
// saves the time in invoices.emailed_at. Throws on any problem.
async function sendInvoiceEmail(user, orderId) {
  const invoice = await loadInvoice(user, orderId);
  const to = invoice.customer.email;
  if (!to) {
    const error = new Error('The customer has no email address');
    error.code = 'NO_EMAIL_ADDRESS';
    throw error;
  }

  const pdf = await createInvoicePdf(invoice);
  await sendMail({
    to,
    ...invoiceEmailContent(invoice),
    attachments: [{ filename: invoiceFileName(invoice), content: pdf, contentType: 'application/pdf' }],
  });

  const emailedAt = new Date().toISOString();
  const { error } = await supabase
    .from('invoices')
    .update({ emailed_at: emailedAt })
    .eq('invoice_number', invoice.invoiceNumber);
  // The email has already gone out, so a failed update is only logged
  if (error) console.error('Invoice emailed but emailed_at could not be saved:', error);

  return { to, invoiceNumber: invoice.invoiceNumber, emailedAt };
}

// Same as sendInvoiceEmail but never throws. Use it right after payment.
async function sendInvoiceEmailSafely(user, orderId) {
  try {
    const result = await sendInvoiceEmail(user, orderId);
    return { sent: true, ...result };
  } catch (error) {
    console.error(`Invoice email for order ${orderId} failed:`, error.message);
    return { sent: false, reason: error.code || 'SEND_FAILED' };
  }
}

module.exports = { invoiceEmailContent, sendInvoiceEmail, sendInvoiceEmailSafely };
