// Pay only once (R18): one payment per customer at a time.
//
// The Pay button is disabled while a payment is sent, but that only protects one
// browser tab. Two tabs, or a request sent again after a slow network, could both
// reach POST /payments with the same cart and charge it twice. So before a payment
// starts, the customer's "payment slot" is claimed; a second payment that arrives
// while the first one is still running is refused with 409.
//
// Two layers:
// 1) this server's memory: a Set of customers who are paying right now. Checking and
//    adding happen with no await in between, so two requests on this server can
//    never both pass.
// 2) the database (table payment_locks, user_id is the primary key): protects the
//    case where the app runs on more than one server. The database lets only one
//    insert with the same user_id succeed; the other one gets error 23505.
//    If the table is missing (migration not run yet) the memory layer still works,
//    and the problem is logged.
//
// A lock older than LOCK_TTL_MS is treated as left behind by a crash and cleared,
// so a customer can never be blocked for good.
const supabase = require('../config/supabaseClient');

const LOCK_TTL_MS = 2 * 60 * 1000; // 2 minutes; a payment takes a few seconds
const UNIQUE_VIOLATION = '23505';

const payingNow = new Set();

// true = claimed in the database, false = someone else holds it, null = database unavailable
async function claimInDatabase(userId) {
  try {
    const staleBefore = new Date(Date.now() - LOCK_TTL_MS).toISOString();
    await supabase.from('payment_locks').delete().eq('user_id', userId).lt('created_at', staleBefore);

    const { error } = await supabase.from('payment_locks').insert({ user_id: userId });
    if (!error) return true;
    if (error.code === UNIQUE_VIOLATION) return false;
    console.error('Payment lock could not be saved; only this server\'s lock is used:', error.message);
    return null;
  } catch (err) {
    console.error('Payment lock could not be saved; only this server\'s lock is used:', err.message);
    return null;
  }
}

// -> { claimed: true, inDatabase } when this request may pay, { claimed: false } otherwise
async function claimPayment(userId) {
  if (payingNow.has(userId)) return { claimed: false };
  payingNow.add(userId);

  const inDatabase = await claimInDatabase(userId);
  if (inDatabase === false) {
    payingNow.delete(userId);
    return { claimed: false };
  }
  return { claimed: true, inDatabase: inDatabase === true };
}

// Always called when the payment ends: approved, declined or failed.
async function releasePayment(userId, claim) {
  payingNow.delete(userId);
  if (!claim || !claim.inDatabase) return;
  try {
    const { error } = await supabase.from('payment_locks').delete().eq('user_id', userId);
    if (error) console.error('Payment lock could not be cleared (it expires by itself):', error.message);
  } catch (err) {
    console.error('Payment lock could not be cleared (it expires by itself):', err.message);
  }
}

module.exports = { claimPayment, releasePayment, LOCK_TTL_MS };
