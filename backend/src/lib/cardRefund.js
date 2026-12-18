// Refund to the customer's card through the mock bank, then email the customer
// (Jira DP-82). Used when a processing order is cancelled (requirement 14) and when the
// sales manager approves a returned product (requirement 16).
//
// 1) find the card payment of the order (payments: amount, refunded_amount, card_last4)
// 2) ask the mock bank: it refuses to give back more than what is left of the payment
// 3) save the new refunded_amount. The UPDATE only matches if refunded_amount is still the
//    value we read, so two refunds at the same moment cannot both be paid out
// 4) email the customer: the amount and the card it went back to
//
// It never throws: a problem is logged and returned as { refunded: false, reason },
// because the cancel or the approved return is already saved.
const supabase = require('../config/supabaseClient');
const bank = require('./mockBank');
const { notifyCardRefund } = require('./notify');

const round = (value) => Math.round(Number(value) * 100) / 100;

async function payToCard(orderId, amount) {
  // Two tries: if another refund of the same order changed the row in between, read again.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: payment, error } = await supabase
      .from('payments')
      .select('id, amount, refunded_amount, card_last4, status')
      .eq('order_id', orderId)
      .maybeSingle();
    if (error) return { refunded: false, reason: `Payment could not be read: ${error.message}` };
    if (!payment) return { refunded: false, reason: 'No card payment was found for this order.' };

    const already = Number(payment.refunded_amount || 0);
    const answer = bank.refund({ paid: payment.amount, alreadyRefunded: already, amount });
    if (!answer.approved) return { refunded: false, reason: answer.reason, cardLast4: payment.card_last4 };

    const total = round(already + Number(amount));
    const { data: saved, error: saveError } = await supabase
      .from('payments')
      .update({ refunded_amount: total, status: answer.remaining === 0 ? 'refunded' : 'partially_refunded' })
      .eq('id', payment.id)
      .eq('refunded_amount', payment.refunded_amount)
      .select('id');
    if (saveError) return { refunded: false, reason: `Refund could not be saved: ${saveError.message}` };
    if (saved && saved.length === 1) {
      return { refunded: true, amount: round(amount), cardLast4: payment.card_last4, totalRefunded: total };
    }
  }
  return { refunded: false, reason: 'The payment was changed by another refund at the same time. Please try again.' };
}

// kind: 'cancel' | 'return'. details (for the email): name, product, quantity.
async function refundToCard({ orderId, userId, amount, kind, ...details }) {
  let result;
  try {
    result = await payToCard(orderId, amount);
  } catch (error) {
    result = { refunded: false, reason: error.message };
  }
  if (!result.refunded) console.error(`Card refund for order ${orderId} failed:`, result.reason);

  // The email goes out in the background; a failed email is only logged (see notify.js).
  notifyCardRefund({
    userId, kind, orderId, amount: round(amount), cardLast4: result.refunded ? result.cardLast4 : null, ...details,
  }).catch((error) => console.error('Refund email failed:', error.message));

  return result.refunded
    ? { refunded: true, amount: result.amount, cardLast4: result.cardLast4 }
    : { refunded: false, reason: result.reason };
}

module.exports = { refundToCard, payToCard };
