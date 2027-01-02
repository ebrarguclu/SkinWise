// Customer emails that are not invoices: discount on a wishlist product (Madde 11),
// refund approval (Madde 16) and a cancelled order (Madde 14). A failed email never undoes the change that caused it:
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

function refundEmail({ name, product, quantity, amount, orderId }) {
  const subject = `Your SkinWise refund of ${money(amount)} was approved`;
  const hi = name ? `Hi ${name},` : 'Hi,';
  const text = [
    hi, '',
    `We received the ${quantity} x "${product}" you returned from order #${orderId}.`,
    `Your refund of ${money(amount)} was approved and sent back to the card you paid with.`, '',
    'SkinWise',
  ].join('\n');
  const html = `<p>${escapeHtml(hi)}</p><p>We received the ${quantity} x <strong>${escapeHtml(product)}</strong> `
    + `you returned from order #${orderId}.</p><p>Your refund of <strong>${money(amount)}</strong> was approved `
    + 'and sent back to the card you paid with.</p><p>SkinWise</p>';
  return { subject, text, html };
}

// Sent when the customer cancels a processing order: the order number and the amount
// returned to the card (Sprint 5, DP-15).
function cancelEmail({ name, orderId, amount }) {
  const subject = `Your SkinWise order #${orderId} was cancelled`;
  const hi = name ? `Hi ${name},` : 'Hi,';
  const text = [
    hi, '',
    `Your order #${orderId} was cancelled as you asked.`,
    `The full amount of ${money(amount)} was refunded to the card you paid with.`, '',
    'SkinWise',
  ].join('\n');
  const html = `<p>${escapeHtml(hi)}</p><p>Your order <strong>#${orderId}</strong> was cancelled as you asked.</p>`
    + `<p>The full amount of <strong>${money(amount)}</strong> was refunded to the card you paid with.</p><p>SkinWise</p>`;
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

// email is taken from the login when the caller has it, so no extra lookup is needed
async function notifyCancel({ userId, email, name, ...details }) {
  let to = email;
  if (!to) to = (await emailsOf([userId]))[userId];
  if (!to) return false;
  let hiName = name;
  if (!hiName) {
    // The name is on the profile; without it the email just says "Hi,"
    const { data } = await supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle();
    hiName = data && data.full_name ? data.full_name : null;
  }
  return sendSafely({ to, ...cancelEmail({ ...details, name: hiName }) });
}

module.exports = { emailsOf, discountEmail, refundEmail, cancelEmail, notifyDiscount, notifyRefund, notifyCancel };
