// Customer emails that are not invoices: discount on a wishlist product (Madde 11)
// and refund approval (Madde 16). A failed email never undoes the change that caused it:
// it is only logged, because the price or the refund is already saved.
const supabase = require('../config/supabaseClient');
const { sendMail } = require('./mailer');

const money = (value) => `$${Number(value).toFixed(2)}`;
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

// Email addresses live in Supabase Auth, not in profiles. Needs the secret key.
async function emailsOf(userIds) {
  const emails = {};
  for (const id of [...new Set(userIds)]) {
    try {
      const { data, error } = await supabase.auth.admin.getUserById(id);
      if (!error && data && data.user && data.user.email) emails[id] = data.user.email;
    } catch (error) {
      console.error('Could not read the email of a user:', error.message);
    }
  }
  return emails;
}

async function sendSafely(message) {
  try {
    await sendMail(message);
    return true;
  } catch (error) {
    console.error(`Email "${message.subject}" was not sent:`, error.message);
    return false;
  }
}

function discountEmail({ name, product, rate, oldPrice, newPrice }) {
  const subject = `${product} is now ${rate}% off at SkinWise`;
  const hi = name ? `Hi ${name},` : 'Hi,';
  const text = [
    hi, '',
    `Good news: "${product}" from your wishlist is now ${rate}% off.`,
    `New price: ${money(newPrice)} (was ${money(oldPrice)}).`, '',
    'SkinWise',
  ].join('\n');
  const html = `<p>${escapeHtml(hi)}</p><p>Good news: <strong>${escapeHtml(product)}</strong> from your wishlist is now `
    + `<strong>${rate}% off</strong>.</p><p>New price: <strong>${money(newPrice)}</strong> (was <s>${money(oldPrice)}</s>).</p><p>SkinWise</p>`;
  return { subject, text, html };
}

// Refund email (requirement 16 and cancelling in 14). kind 'return' = an approved return,
// kind 'cancel' = a cancelled order. cardLast4 is set when the mock bank paid the money back.
function refundEmail({ name, product, quantity, amount, orderId, kind = 'return', cardLast4 = null }) {
  const subject = kind === 'cancel'
    ? `Your SkinWise order #${orderId} was cancelled: ${money(amount)} refunded`
    : `Your SkinWise refund of ${money(amount)} was approved`;
  const hi = name ? `Hi ${name},` : 'Hi,';
  const where = cardLast4 ? `the card ending in ${cardLast4}` : 'the card you paid with';
  const first = kind === 'cancel'
    ? `Your order #${orderId} was cancelled.`
    : `We received the ${quantity} x "${product}" you returned from order #${orderId}.`;
  const firstHtml = kind === 'cancel'
    ? `Your order #${orderId} was cancelled.`
    : `We received the ${quantity} x <strong>${escapeHtml(product)}</strong> you returned from order #${orderId}.`;
  const text = [
    hi, '',
    first,
    `Your refund of ${money(amount)} was approved and sent back to ${where}.`, '',
    'SkinWise',
  ].join('\n');
  const html = `<p>${escapeHtml(hi)}</p><p>${firstHtml}</p><p>Your refund of <strong>${money(amount)}</strong> was approved `
    + `and sent back to ${escapeHtml(where)}.</p><p>SkinWise</p>`;
  return { subject, text, html };
}

// recipients: [{ userId, name }]. Returns how many emails went out.
async function notifyDiscount(recipients, details) {
  if (recipients.length === 0) return 0;
  const emails = await emailsOf(recipients.map((r) => r.userId));
  let sent = 0;
  for (const r of recipients) {
    if (!emails[r.userId]) continue;
    if (await sendSafely({ to: emails[r.userId], ...discountEmail({ ...details, name: r.name }) })) sent += 1;
  }
  return sent;
}

async function notifyRefund({ userId, name, ...details }) {
  const emails = await emailsOf([userId]);
  if (!emails[userId]) return false;
  return sendSafely({ to: emails[userId], ...refundEmail({ ...details, name }) });
}

// Sent by the mock bank refund (lib/cardRefund.js). Reads the customer's name if it
// was not given, so the cancel email can greet them too.
async function notifyCardRefund({ userId, name, ...details }) {
  let customerName = name;
  if (!customerName) {
    const { data } = await supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle();
    customerName = data && data.full_name ? data.full_name : null;
  }
  return notifyRefund({ userId, name: customerName, ...details });
}

module.exports = { emailsOf, discountEmail, refundEmail, notifyDiscount, notifyRefund, notifyCardRefund };
