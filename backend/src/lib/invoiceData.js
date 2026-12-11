// Invoice content (Jira DP-55). Pure functions: the on-screen invoice (DP-55),
// the PDF (DP-56) and the email (DP-57) all use the same data from here.

const SELLER = {
  name: 'SkinWise',
  address: 'Sabanci University, Orta Mahalle, Tuzla 34956 Istanbul',
  email: 'support@skinwise.example',
};

// INV-2026-000042: year of the order + order id, so every order has exactly one number.
// The year is taken in Istanbul time (bug fix): in UTC, an order placed on 1 January
// between 00:00 and 03:00 Istanbul time still counted as the previous year.
const yearInIstanbul = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric' });

function formatInvoiceNumber(orderId, createdAt) {
  const date = new Date(createdAt);
  const year = yearInIstanbul.format(Number.isNaN(date.getTime()) ? new Date() : date);
  return `INV-${year}-${String(orderId).padStart(6, '0')}`;
}

// Money is added up in cents so 0.1 + 0.2 style rounding errors cannot happen.
const toCents = (value) => Math.round(Number(value) * 100);
const fromCents = (cents) => cents / 100;

// Builds the invoice from rows read from the database:
// order (with order_items + products), the customer's profile and email, and the invoices row.
function buildInvoice({ order, profile, email, invoiceRow }) {
  const items = (order.order_items || []).map((item) => {
    const unitCents = toCents(item.unit_price);
    return {
      productId: item.product_id,
      name: item.products ? item.products.name : 'Product no longer available',
      model: item.products ? item.products.model || null : null,
      quantity: item.quantity,
      unitPrice: fromCents(unitCents),
      lineTotal: fromCents(unitCents * item.quantity),
    };
  });

  return {
    invoiceNumber: invoiceRow.invoice_number,
    issuedAt: invoiceRow.created_at,
    seller: SELLER,
    customer: {
      name: (profile && profile.full_name) || '',
      taxId: (profile && profile.tax_id) || '',
      email: email || '',
      address: order.delivery_address,
    },
    order: { id: order.id, createdAt: order.created_at, status: order.status },
    items,
    total: Number(order.total_amount),
    currency: 'USD',
  };
}

module.exports = { SELLER, formatInvoiceNumber, buildInvoice };
