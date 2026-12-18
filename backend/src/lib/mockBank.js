// Mock bank (Jira: mock bank story, epic DP-14).
// There is no real bank in this project. This module plays the bank:
// it checks the card details and approves or declines a payment.
//
// Test cards (any name, any future expiry date, any 3-digit CVV):
//   4242 4242 4242 4242  -> approved
//   4000 0000 0000 0002  -> declined: card declined
//   4000 0000 0000 9995  -> declined: insufficient funds
//   any other number that passes the Luhn check -> approved
//   a number that fails the Luhn check          -> declined: invalid card number
const crypto = require('crypto');

const DECLINED_CARDS = {
  4000000000000002: 'Your card was declined by the bank.',
  4000000000009995: 'Insufficient funds on this card.',
};

const digitsOnly = (value) => String(value ?? '').replace(/[\s-]/g, '');

// Luhn check: the last digit of every real card number is a checksum of the others.
// It catches most typing mistakes (one wrong digit, two digits swapped).
function passesLuhn(number) {
  let sum = 0;
  for (let i = 0; i < number.length; i += 1) {
    let digit = Number(number[number.length - 1 - i]);
    if (i % 2 === 1) { // every second digit from the right is doubled
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

// Checks the format of the card details before anything else happens.
// now is a parameter so the tests can fix the date.
// Returns {} when everything is fine, otherwise { field: 'message' }.
function validateCard(card, now = new Date()) {
  const errors = {};
  if (!card || typeof card !== 'object') return { card: 'Card details are required' };

  const name = typeof card.name === 'string' ? card.name.trim() : '';
  if (name.length < 2) errors.name = 'Enter the name on the card';

  if (!/^\d{16}$/.test(digitsOnly(card.number))) errors.number = 'Card number must have 16 digits';

  // Expiry "MM/YY": the card works until the end of that month
  const match = /^(\d{2})\/(\d{2})$/.exec(String(card.expiry ?? '').trim());
  const month = match ? Number(match[1]) : 0;
  if (!match || month < 1 || month > 12) {
    errors.expiry = 'Expiry date must be MM/YY';
  } else {
    const year = 2000 + Number(match[2]);
    const thisMonth = now.getFullYear() * 12 + now.getMonth(); // months since year 0
    if (year * 12 + (month - 1) < thisMonth) errors.expiry = 'This card has expired';
  }

  if (!/^\d{3}$/.test(String(card.cvc ?? '').trim())) errors.cvc = 'CVV must have 3 digits';
  return errors;
}

// The bank's answer for a card whose format is already valid.
// Returns { approved: true } or { approved: false, reason }.
function charge({ number, amount }) {
  const digits = digitsOnly(number);
  if (!passesLuhn(digits)) return { approved: false, reason: 'Invalid card number.' };
  if (DECLINED_CARDS[digits]) return { approved: false, reason: DECLINED_CARDS[digits] };
  if (!(Number(amount) > 0)) return { approved: false, reason: 'The amount must be more than zero.' };
  return { approved: true };
}

// What we keep about a card: only the last 4 digits and a hash.
// The full number and the CVV are never saved or logged (requirement 17).
// HMAC with a server secret, so the hash cannot be turned back into the number
// by trying all card numbers without the secret.
function cardFingerprint(number) {
  const digits = digitsOnly(number);
  const secret = process.env.CARD_HASH_SECRET || 'skinwise-local-development-only';
  return {
    last4: digits.slice(-4),
    hash: crypto.createHmac('sha256', secret).update(digits).digest('hex'),
  };
}

// Refund back to the card (Jira DP-82, requirement 16 and cancelling in 14).
// The bank only gives back money that was really paid with this card:
// paid = amount of the original payment, alreadyRefunded = what was given back before.
// Works in cents so 0.1 + 0.2 problems cannot happen.
// Returns { approved: true, remaining } or { approved: false, reason }.
const toCents = (value) => Math.round(Number(value) * 100);

function refund({ paid, alreadyRefunded = 0, amount }) {
  const paidCents = toCents(paid);
  const doneCents = toCents(alreadyRefunded);
  const askCents = toCents(amount);
  if (!(askCents > 0)) return { approved: false, reason: 'The refund amount must be more than zero.' };
  if (!(paidCents > 0)) return { approved: false, reason: 'There is no payment to refund.' };
  if (askCents > paidCents - doneCents) {
    return { approved: false, reason: 'The refund is more than what is left of the payment.' };
  }
  return { approved: true, remaining: (paidCents - doneCents - askCents) / 100 };
}

module.exports = { validateCard, charge, refund, cardFingerprint, passesLuhn, digitsOnly };
