jest.mock('../src/config/supabaseClient', () => ({ from: jest.fn() }));
jest.mock('../src/config/supabaseFactory', () => ({ createAuthClient: jest.fn() }));

const { canOpen, cleanMessage } = require('../src/lib/chatAccess');

const guestChat = { customer_id: null, agent_id: null, guest_token: 'guest-0123456789abcdef' };
const customerChat = { customer_id: 'u1', agent_id: 'a1', guest_token: null };

describe('canOpen', () => {
  test('a guest opens only the chat of her token', () => {
    expect(canOpen(guestChat, { kind: 'guest', guestToken: 'guest-0123456789abcdef' })).toBe(true);
    expect(canOpen(guestChat, { kind: 'guest', guestToken: 'guest-other-000000000' })).toBe(false);
    expect(canOpen(customerChat, { kind: 'guest', guestToken: 'guest-0123456789abcdef' })).toBe(false);
  });

  test('a customer opens only her own chats', () => {
    expect(canOpen(customerChat, { kind: 'user', id: 'u1', role: 'customer' })).toBe(true);
    expect(canOpen(customerChat, { kind: 'user', id: 'u2', role: 'customer' })).toBe(false);
  });

  test('an agent opens only the chats she claimed', () => {
    expect(canOpen(customerChat, { kind: 'user', id: 'a1', role: 'support_agent' })).toBe(true);
    expect(canOpen(customerChat, { kind: 'user', id: 'a2', role: 'support_agent' })).toBe(false);
    expect(canOpen(guestChat, { kind: 'user', id: 'a1', role: 'support_agent' })).toBe(false);
  });

  test('a missing chat cannot be opened', () => {
    expect(canOpen(null, { kind: 'user', id: 'u1', role: 'customer' })).toBe(false);
  });
});

describe('cleanMessage', () => {
  test('trims and accepts 1-1000 characters', () => {
    expect(cleanMessage('  hi  ')).toBe('hi');
    expect(cleanMessage('x'.repeat(1000))).toHaveLength(1000);
    expect(cleanMessage('   ')).toBeNull();
    expect(cleanMessage('x'.repeat(1001))).toBeNull();
    expect(cleanMessage(42)).toBeNull();
  });
});
