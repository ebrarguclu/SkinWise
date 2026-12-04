// Hides card numbers before text is written to the logs (DP-44, requirement 17).
// Any run of 13-19 digits (spaces or dashes allowed between them) becomes
// "**** <last 4>", so a full card number can never end up in a log file.
const CARD_LIKE = /\b(?:\d[ -]?){12,18}\d\b/g;

function maskCardNumbers(text) {
  return String(text ?? '').replace(CARD_LIKE, (match) => `**** ${match.replace(/\D/g, '').slice(-4)}`);
}

module.exports = { maskCardNumbers };
