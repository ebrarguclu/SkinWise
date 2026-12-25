// Checkout payment (Jira: mock bank story and order confirmation story, epic DP-14).
// Uses the shared client like orderController: orders and payments have no RLS
// policies for users, so a user client cannot write them.
const supabase = require('../config/supabaseClient');
const { validateCard, charge, cardFingerprint } = require('../lib/mockBank');
const { prepareOrder, saveOrder } = require('./orderController');
const { sendInvoiceEmailSafely } = require('../lib/invoiceEmail');
const { maskCardNumbers } = require('../lib/redact');
const { reserveStock, releaseStock } = require('../lib/stock');
const { normalizeTaxId, validateTaxId } = require('../lib/taxId');
const { claimPayment, releasePayment } = require('../lib/paymentLock');

// POST /payments
// body: { card: { name, number, expiry: 'MM/YY', cvc }, taxId: string, deliveryAddress?: string }
//
// 1) check the card details and tax ID  -> 400 { error, fields }
//    pay only once: a second payment while this one runs -> 409 { reason: 'payment_in_progress' }
// 2) check the cart, stock and address  -> 400 / 409 (same answers as POST /orders)
// 3) lower the stock (DP-41, DP-42)     -> 409 when someone else just bought the last items
// 4) ask the mock bank                  -> 402 { error, reason } when declined (stock is given back)
// 5) save the order (status processing) and empty the cart
// 6) save the payment: amount, last 4 digits and a hash, never the full number or CVV;
//    save the tax ID to the profile so the invoice shows it
// 7) email the PDF invoice (DP-57); a failed email is only logged
// -> 201 { order, payment: { status, amount, cardLast4 } }
async function pay(req, res) {
  const userId = req.user.id; // only from the token
  const { card, deliveryAddress, taxId } = req.body || {};

  // 1) Card format and tax ID. The frontend checks these too, but the backend never trusts it.
  const fields = validateCard(card);
  const taxIdError = validateTaxId(taxId);
  if (taxIdError) fields.taxId = taxIdError;
  if (Object.keys(fields).length > 0) {
    return res.status(400).json({ error: 'Please check your card details', fields });
  }

  // Pay only once (R18). Two tabs or a resent request must not charge the same cart
  // twice: only one payment per customer can run at a time. The slot is always
  // given back at the end (finally), whatever the result.
  const claim = await claimPayment(userId);
  if (!claim.claimed) {
    return res.status(409).json({
      error: 'Your payment is already being processed. Please wait for it to finish and check My Orders before trying again.',
      reason: 'payment_in_progress',
    });
  }
  try {
    return await chargeCart(req, res, { userId, card, deliveryAddress, taxId });
  } finally {
    await releasePayment(userId, claim);
  }
}

// Steps 2-7: runs only while this customer's payment slot is held.
async function chargeCart(req, res, { userId, card, deliveryAddress, taxId }) {
  // 2) Cart, stock and address, and the total to charge
  const prepared = await prepareOrder(userId, deliveryAddress);
  if (prepared.error) return res.status(prepared.error.status).json(prepared.error.body);

  // 3) Lower the stock before the card is charged (Jira DP-41, DP-42).
  //    The database checks and lowers the stock in one step, so if two customers
  //    want the last item at the same time only one gets it; the other one gets
  //    409 here and is never charged.
  const reserved = await reserveStock(prepared.lines);
  if (reserved.error) return res.status(reserved.error.status).json(reserved.error.body);

  // 4) The bank's answer. When the payment is declined the stock is given back and
  //    nothing is saved, so the customer can fix the card and try again with the same cart.
  const answer = charge({ number: card.number, amount: prepared.total });
  if (!answer.approved) {
    await releaseStock(prepared.lines);
    return res.status(402).json({ error: 'Payment declined', reason: answer.reason });
  }

  // 5) Approved: save the order and empty the cart
  const saved = await saveOrder(userId, prepared);
  if (saved.error) {
    await releaseStock(prepared.lines); // no order, so the items go back on sale
    return res.status(saved.error.status).json(saved.error.body);
  }

  // 6) Save the payment. The order is already paid, so a failure here is only logged.
  const { last4, hash } = cardFingerprint(card.number);
  const { error: paymentError } = await supabase.from('payments').insert({
    order_id: saved.order.id,
    amount: prepared.total,
    card_last4: last4,
    card_hash: hash,
    status: 'approved',
  });
  if (paymentError) console.error('Order paid but the payment could not be saved:', maskCardNumbers(paymentError.message));

  //    The tax ID typed at checkout is saved to the profile, because the invoice
  //    (screen, PDF and email) reads it from there. A failure is only logged.
  const { error: taxIdSaveError } = await supabase
    .from('profiles')
    .update({ tax_id: normalizeTaxId(taxId) })
    .eq('id', userId);
  if (taxIdSaveError) console.error('Order paid but the tax ID could not be saved:', taxIdSaveError.message);

  // 7) Email the PDF invoice (Jira DP-57). Never throws: a failed email is only logged
  //    and does not cancel the paid order.
  await sendInvoiceEmailSafely(req.user, saved.order.id);

  return res.status(201).json({
    order: saved.order,
    payment: { status: 'approved', amount: prepared.total, cardLast4: last4 },
  });
}

module.exports = { pay };
