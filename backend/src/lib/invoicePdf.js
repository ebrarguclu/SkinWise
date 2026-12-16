// PDF invoice (Jira DP-56). Turns the invoice built by invoiceData.js into a PDF,
// so the PDF always has the same content as the on-screen invoice (DP-55).
// The email (DP-57) attaches the same PDF.
const path = require('path');
const PDFDocument = require('pdfkit');

// Liberation Sans (SIL Open Font License, see assets/fonts/LICENSE.txt).
// The built-in PDF fonts cannot show Turkish letters such as ş, ğ, ı, İ.
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const FONT = path.join(FONT_DIR, 'LiberationSans-Regular.ttf');
const FONT_BOLD = path.join(FONT_DIR, 'LiberationSans-Bold.ttf');

const GREEN = '#3f6f5a';
const RED = '#b3261e';
const GREY = '#6b6b6b';
const LINE = '#dcd6cc';

const money = (value) => `$${Number(value).toFixed(2)}`;
const orDash = (value) => (value === undefined || value === null || String(value).trim() === '' ? '—' : String(value));

// "3 Dec 2026, 18:01" in Istanbul time, the same style as the website
function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'Europe/Istanbul',
  }).format(date);
}

// "INV-2026-000042.pdf"
const invoiceFileName = (invoice) => `${invoice.invoiceNumber}.pdf`;

// A cancelled order keeps its invoice, but the invoice must say clearly that it is
// cancelled and refunded, so nobody prints it as a valid invoice (bug fix).
const isCancelled = (invoice) => Boolean(invoice.order && invoice.order.status === 'cancelled');

// Returns a Promise<Buffer> with the PDF file.
// compress: false keeps the text readable inside the file (used by the unit tests).
function createInvoicePdf(invoice, { compress = true } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      compress,
      info: {
        Title: `Invoice ${invoice.invoiceNumber}${isCancelled(invoice) ? ' (cancelled)' : ''}`,
        Author: invoice.seller.name,
      },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('regular', FONT);
    doc.registerFont('bold', FONT_BOLD);

    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const width = right - left;

    // Header: "Invoice" + number on the left, seller on the right
    doc.font('bold').fontSize(26).fillColor('#222').text('Invoice', left, 50);
    doc.font('regular').fontSize(11).fillColor(GREY).text(invoice.invoiceNumber, left, 84);
    if (isCancelled(invoice)) doc.font('bold').fontSize(16).fillColor(RED).text('CANCELLED', left + 120, 58);
    doc.font('bold').fontSize(12).fillColor('#222').text(invoice.seller.name, left, 50, { width, align: 'right' });
    doc.font('regular').fontSize(9).fillColor(GREY)
      .text(invoice.seller.address, left, 68, { width, align: 'right' })
      .text(invoice.seller.email, { width, align: 'right' });

    doc.moveTo(left, 115).lineTo(right, 115).strokeColor(LINE).lineWidth(1).stroke();

    // Billed to (left) and dates (right)
    const { customer, order } = invoice;
    doc.font('regular').fontSize(9).fillColor(GREY).text('Billed to', left, 130);
    doc.font('bold').fontSize(12).fillColor('#222').text(orDash(customer.name), left, 144, { width: width / 2 });
    doc.font('regular').fontSize(10).fillColor('#222')
      .text(`Tax ID: ${orDash(customer.taxId)}`, { width: width / 2 })
      .text(orDash(customer.email), { width: width / 2 })
      .text(orDash(customer.address), { width: width / 2 });
    const billedBottom = doc.y;

    doc.font('regular').fontSize(9).fillColor(GREY).text('Invoice date', left, 130, { width, align: 'right' });
    doc.font('regular').fontSize(11).fillColor('#222').text(formatDate(invoice.issuedAt), { width, align: 'right' });
    doc.moveDown(0.4);
    doc.font('regular').fontSize(9).fillColor(GREY).text('Order', { width, align: 'right' });
    doc.font('regular').fontSize(11).fillColor('#222')
      .text(`#${order.id} · ${formatDate(order.createdAt)}`, { width, align: 'right' });

    // Items table
    const cols = [
      { title: 'Product', x: left, w: width * 0.5, align: 'left' },
      { title: 'Qty', x: left + width * 0.5, w: width * 0.12, align: 'right' },
      { title: 'Unit price', x: left + width * 0.62, w: width * 0.19, align: 'right' },
      { title: 'Amount', x: left + width * 0.81, w: width * 0.19, align: 'right' },
    ];
    let y = Math.max(billedBottom, doc.y) + 25;

    doc.font('bold').fontSize(10).fillColor('#222');
    cols.forEach((c) => doc.text(c.title, c.x, y, { width: c.w, align: c.align }));
    y += 18;
    doc.moveTo(left, y).lineTo(right, y).strokeColor(LINE).stroke();
    y += 8;

    for (const item of invoice.items) {
      // Start a new page if the next row would not fit
      if (y > doc.page.height - doc.page.margins.bottom - 80) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      const top = y;
      doc.font('regular').fontSize(10).fillColor('#222').text(item.name, cols[0].x, top, { width: cols[0].w - 10 });
      if (item.model) doc.fontSize(8).fillColor(GREY).text(item.model, { width: cols[0].w - 10 });
      const rowBottom = doc.y;
      doc.fontSize(10).fillColor('#222')
        .text(String(item.quantity), cols[1].x, top, { width: cols[1].w, align: 'right' })
        .text(money(item.unitPrice), cols[2].x, top, { width: cols[2].w, align: 'right' })
        .text(money(item.lineTotal), cols[3].x, top, { width: cols[3].w, align: 'right' });
      y = Math.max(rowBottom, top + 14) + 8;
      doc.moveTo(left, y).lineTo(right, y).strokeColor(LINE).stroke();
      y += 8;
    }

    // Total
    doc.font('bold').fontSize(11).fillColor('#222').text('Total', cols[2].x, y + 4, { width: cols[2].w, align: 'right' });
    doc.font('bold').fontSize(14).fillColor(GREEN).text(money(invoice.total), cols[3].x, y + 2, { width: cols[3].w, align: 'right' });

    if (isCancelled(invoice)) {
      doc.font('bold').fontSize(10).fillColor(RED)
        .text('This order was cancelled. The amount paid was refunded to the payment card.', left, y + 30, { width });
    }
    doc.font('regular').fontSize(9).fillColor(GREY).text('Thank you for shopping with SkinWise.', left, y + 50);

    doc.end();
  });
}

module.exports = { createInvoicePdf, invoiceFileName, isCancelled };
