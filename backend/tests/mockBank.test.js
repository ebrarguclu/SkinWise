// Unit tests for the mock bank (card checks and approve/decline).
const { validateCard, charge, cardFingerprint, passesLuhn } = require('../src/lib/mockBank');

const NOW = new Date('2026-12-03T12:00:00Z');
const card = (over = {}) => ({ name: 'Ebrar Guclu', number: '4242 4242 4242 4242', expiry: '12/28', cvc: '123', ...over });

describe('validateCard', () => {
  test('a correct card has no errors', () => {
    expect(validateCard(card(), NOW)).toEqual({});
  });

  test('missing card details', () => {
    expect(validateCard(undefined, NOW)).toEqual({ card: 'Card details are required' });
  });

  test('card number must have 16 digits (spaces are allowed)', () => {
    expect(validateCard(card({ number: '4242 4242 4242' }), NOW).number).toBe('Card number must have 16 digits');
    expect(validateCard(card({ number: '4242abcd42424242' }), NOW).number).toBeDefined();
    expect(validateCard(card({ number: '4242424242424242' }), NOW)).toEqual({});
  });

  test('expiry must be MM/YY with a real month', () => {
    expect(validateCard(card({ expiry: '1228' }), NOW).expiry).toBe('Expiry date must be MM/YY');
    expect(validateCard(card({ expiry: '13/28' }), NOW).expiry).toBe('Expiry date must be MM/YY');
    expect(validateCard(card({ expiry: '00/28' }), NOW).expiry).toBe('Expiry date must be MM/YY');
  });

  test('an expired card is refused; the card still works in its last month', () => {
    expect(validateCard(card({ expiry: '11/26' }), NOW).expiry).toBe('This card has expired');
    expect(validateCard(card({ expiry: '12/26' }), NOW)).toEqual({});
  });

  test('CVV must have 3 digits', () => {
    expect(validateCard(card({ cvc: '12' }), NOW).cvc).toBe('CVV must have 3 digits');
    expect(validateCard(card({ cvc: '12a' }), NOW).cvc).toBe('CVV must have 3 digits');
  });

  test('name on the card is required', () => {
    expect(validateCard(card({ name: ' ' }), NOW).name).toBe('Enter the name on the card');
  });

  test('reports every wrong field at once', () => {
    expect(Object.keys(validateCard({ name: '', number: '1', expiry: 'x', cvc: '' }, NOW)).sort())
      .toEqual(['cvc', 'expiry', 'name', 'number']);
  });
});

describe('passesLuhn', () => {
  test('known test cards pass, a changed digit fails', () => {
    expect(passesLuhn('4242424242424242')).toBe(true);
    expect(passesLuhn('4000000000000002')).toBe(true);
    expect(passesLuhn('4242424242424241')).toBe(false);
  });
});

describe('charge (the bank answer)', () => {
  test('approves the success test card', () => {
    expect(charge({ number: '4242 4242 4242 4242', amount: 50 })).toEqual({ approved: true });
  });

  test('declines the "declined" test card with a reason', () => {
    expect(charge({ number: '4000000000000002', amount: 50 }))
      .toEqual({ approved: false, reason: 'Your card was declined by the bank.' });
  });

  test('declines the "insufficient funds" test card with a reason', () => {
    expect(charge({ number: '4000000000009995', amount: 50 }))
      .toEqual({ approved: false, reason: 'Insufficient funds on this card.' });
  });

  test('declines a number that fails the Luhn check', () => {
    expect(charge({ number: '4242424242424241', amount: 50 }))
      .toEqual({ approved: false, reason: 'Invalid card number.' });
  });

  test('declines a zero amount', () => {
    expect(charge({ number: '4242424242424242', amount: 0 }).approved).toBe(false);
  });
});

describe('cardFingerprint', () => {
  test('keeps only the last 4 digits and a hash, never the number', () => {
    const fp = cardFingerprint('4242 4242 4242 4242');
    expect(fp.last4).toBe('4242');
    expect(fp.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(fp)).not.toContain('4242424242424242');
  });

  test('the same card gives the same hash, another card a different one', () => {
    expect(cardFingerprint('4242424242424242').hash).toBe(cardFingerprint('4242 4242 4242 4242').hash);
    expect(cardFingerprint('4000000000000002').hash).not.toBe(cardFingerprint('4242424242424242').hash);
  });
});
