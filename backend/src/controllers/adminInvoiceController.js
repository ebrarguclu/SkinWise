// Invoices for managers (Madde 11: the sales manager views invoices in a date range,
// prints them or saves them as PDF; Madde 12: the product manager views invoices).
// Shared client (secret key); the role check is done in routes/adminInvoiceRoutes.js.
const supabase = require('../config/supabaseClient');
const { buildInvoice } = require('../lib/invoiceData');
const { createInvoicePdf, invoiceFileName } = require('../lib/invoicePdf');
const { ensureInvoiceRow } = require('./invoiceController');
const { parseRange } = require('../lib/revenue');
const { emailsOf } = require('../lib/notify');

const MAX_INVOICES = 500;

function serverError(res, error) {
  console.error('Admin invoice error:', error && error.message ? error.message : error);
  return res.status(500).json({ error: 'Internal server error' });
}

const one = (value) => (Array.isArray(value) ? value[0] : value);

// GET /admin/invoices?from=2026-12-01&to=2026-12-31
// -> [{ orderId, invoiceNumber, issuedAt, orderDate, customer, total, status }] newest first.
// Every paid order has an invoice; the invoices row is made the first time it is needed,
// so an order whose invoice was never opened still gets its number here.
async function listInvoices(req, res) {
  const range = parseRange(req.query.from, req.query.to);
  if (range.error) return res.status(400).json({ error: range.error });

  const { data: orders, error } = await supabase.from('orders')
    .select('id, status, total_amount, created_at, profiles(full_name), invoices(invoice_number, created_at)')
    .gte('created_at', range.start.toISOString())
    .lt('created_at', range.end.toISOString())
    .order('created_at', { ascending: false })
    .limit(MAX_INVOICES);
  if (error) return serverError(res, error);

  try {
    const rows = [];
    for (const order of orders || []) {
      let invoice = one(order.invoices);
      if (!invoice) invoice = await ensureInvoiceRow(order);
      rows.push({
        orderId: order.id,
        invoiceNumber: invoice.invoice_number,
        issuedAt: invoice.created_at,
        orderDate: order.created_at,
        customer: (one(order.profiles) || {}).full_name || 'Unknown customer',
        total: Number(order.total_amount),
        status: order.status,
      });
    }
    return res.status(200).json(rows);
  } catch (rowError) {
    return serverError(res, rowError);
  }
}

// Same invoice the customer sees, for any order (managers only)
async function loadAnyInvoice(orderIdParam) {
  const orderId = Number(orderIdParam);
  if (!Number.isInteger(orderId) || orderId <= 0) return null;

  const { data: order, error } = await supabase.from('orders')
    .select('id, user_id, status, total_amount, delivery_address, created_at, '
      + 'order_items(product_id, quantity, unit_price, products(name, model))')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw error;
  if (!order) return null;

  const { data: profile, error: profileError } = await supabase.from('profiles')
    .select('full_name, tax_id').eq('id', order.user_id).maybeSingle();
  if (profileError) throw profileError;

  const emails = await emailsOf([order.user_id]);
  const invoiceRow = await ensureInvoiceRow(order);
  return buildInvoice({ order, profile, email: emails[order.user_id] || '', invoiceRow });
}

// GET /admin/invoices/:orderId -> the invoice as JSON
async function getAnyInvoice(req, res) {
  try {
    const invoice = await loadAnyInvoice(req.params.orderId);
    if (!invoice) return res.status(404).json({ error: 'Order not found' });
    return res.status(200).json(invoice);
  } catch (error) {
    return serverError(res, error);
  }
}

// GET /admin/invoices/:orderId/pdf -> the PDF, to print or save
async function getAnyInvoicePdf(req, res) {
  try {
    const invoice = await loadAnyInvoice(req.params.orderId);
    if (!invoice) return res.status(404).json({ error: 'Order not found' });
    const pdf = await createInvoicePdf(invoice);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${invoiceFileName(invoice)}"`,
      'Content-Length': pdf.length,
    });
    return res.status(200).send(pdf);
  } catch (error) {
    return serverError(res, error);
  }
}

module.exports = { listInvoices, getAnyInvoice, getAnyInvoicePdf, loadAnyInvoice };
