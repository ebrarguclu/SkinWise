// Limits the "Email me the invoice" button (bug fix): without it the button could be
// clicked again and again and use up the Gmail sending limit (about 500 emails a day).
//   - the same invoice: at most once a minute
//   - one user: at most 10 invoice emails an hour
// Kept in memory, so it starts empty when the server restarts. That is enough here:
// it only has to stop repeated clicks and simple scripts.

const PER_ORDER_WAIT_MS = 60 * 1000;
const PER_USER_WINDOW_MS = 60 * 60 * 1000;
const PER_USER_MAX = 10;

function createEmailLimiter({ now = () => Date.now() } = {}) {
  const lastByOrder = new Map(); // "userId:orderId" -> time of the last email
  const sentByUser = new Map();  // userId -> times of the emails in the last hour

  function recentSends(userId, time) {
    const recent = (sentByUser.get(userId) || []).filter((t) => time - t < PER_USER_WINDOW_MS);
    if (recent.length) sentByUser.set(userId, recent);
    else sentByUser.delete(userId);
    return recent;
  }

  // { allowed: true } or { allowed: false, retryAfterSeconds }
  function check(userId, orderId) {
    const time = now();
    const last = lastByOrder.get(`${userId}:${orderId}`);
    if (last !== undefined && time - last < PER_ORDER_WAIT_MS) {
      return { allowed: false, retryAfterSeconds: Math.ceil((PER_ORDER_WAIT_MS - (time - last)) / 1000) };
    }
    const recent = recentSends(userId, time);
    if (recent.length >= PER_USER_MAX) {
      return { allowed: false, retryAfterSeconds: Math.ceil((PER_USER_WINDOW_MS - (time - recent[0])) / 1000) };
    }
    return { allowed: true };
  }

  // Call only after an email was really sent, so a failed send does not count
  function record(userId, orderId) {
    const time = now();
    lastByOrder.set(`${userId}:${orderId}`, time);
    sentByUser.set(userId, [...recentSends(userId, time), time]);
    // Forget old entries so the map does not grow forever
    for (const [key, t] of lastByOrder) if (time - t >= PER_ORDER_WAIT_MS) lastByOrder.delete(key);
  }

  return { check, record };
}

module.exports = { createEmailLimiter, PER_ORDER_WAIT_MS, PER_USER_WINDOW_MS, PER_USER_MAX };
