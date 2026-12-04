// Uses the shared client (secret key) like the other order code: orders, order_items
// and invoices have no RLS policies for users. Ownership is checked in the query instead.
const supabase = require('../config/supabaseClient');
const { formatInvoiceNumber, buildInvoice } = require('../lib/invoiceData');
const { createInvoicePdf, invoiceFileName } = require('../lib/invoicePdf');

class InvoiceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Returns the invoices row of an order, creating it the first time.
// order_id is unique in the table, so two requests at the same time cannot create two invoices:
// the second insert fails with 23505 and we read the row the first one created.
async function ensureInvoiceRow(order) {
  const { data: existing, error: readError } = await supabase
    .from('invoices')
    .select('id, invoice_number, total, pdf_url, emailed_at, created_at')
    .eq('order_id', order.id)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) return existing;

  const { data: created, error: insertError } = await supabase
    .from('invoices')
    .insert({
      order_id: order.id,
      invoice_number: formatInvoiceNumber(order.id, order.created_at),
      total: order.total_amount,
    })
    .select('id, invoice_number, total, pdf_url, emailed_at, created_at')
    .single();
  if (!insertError) return created;
  if (insertError.code !== '23505') throw insertError;

  const { data: again, error: againError } = await supabase
    .from('invoices')
    .select('id, invoice_number, total, pdf_url, emailed_at, created_at')
    .eq('order_id', order.id)
    .single();
  if (againError) throw againError;
  return again;
}

// Loads everything an invoice needs for one order of one user.
// Also used by the PDF (DP-56) and email (DP-57) code.
async function loadInvoice(user, orderIdParam) {
  const orderId = Number(orderIdParam);
  // A wrong id gets the same 404 as someone else's order, so ids cannot be probed
  if (!Number.isInteger(orderId) || orderId <= 0) throw new InvoiceError(404, 'Order not found');

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('id, user_id, status, total_amount, delivery_address, created_at, '
      + 'order_items(product_id, quantity, unit_price, products(name, model))')
    .eq('id', orderId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (orderError) throw orderError;
  if (!order) throw new InvoiceError(404, 'Order not found');

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('full_name, tax_id')
    .eq('id', user.id)
    .maybeSingle();
  if (profileError) throw profileError;

  const invoiceRow = await ensureInvoiceRow(order);
  return buildInvoice({ order, profile, email: user.email, invoiceRow });
}

// GET /orders/:id/invoice -> the invoice of the logged-in user's order
async function getInvoice(req, res) {
  try {
    const invoice = await loadInvoice(req.user, req.params.id);
    return res.status(200).json(invoice);
  } catch (error) {
    if (error instanceof InvoiceError) return res.status(error.status).json({ error: error.message });
    console.error('Invoice error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

// GET /orders/:id/invoice/pdf -> the same invoice as a PDF file to download (Jira DP-56)
async function getInvoicePdf(req, res) {
  try {
    const invoice = await loadInvoice(req.user, req.params.id);
    const pdf = await createInvoicePdf(invoice);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${invoiceFileName(invoice)}"`,
      'Content-Length': pdf.length,
    });
    return res.status(200).send(pdf);
  } catch (error) {
    if (error instanceof InvoiceError) return res.status(error.status).json({ error: error.message });
    console.error('Invoice PDF error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

module.exports = { getInvoice, getInvoicePdf, loadInvoice, ensureInvoiceRow, InvoiceError };
