// Live chat API (DP-78, DP-79) against an in-memory fake of the Supabase tables.
// Calls the real Express app over HTTP, so routes, middleware and rules are all tested.

const mockDb = { chat_conversations: [], chat_messages: [], profiles: [] };
let mockNextId = 1;

const USERS = {
  'token-ayse': { id: 'u-ayse' },
  'token-mert': { id: 'u-mert' },
  'token-agent1': { id: 'u-agent1' },
  'token-agent2': { id: 'u-agent2' },
};

// Minimal chainable query builder: enough for the chat controller.
function mockQuery(table) {
  const state = { filters: [], order: null, limit: null, op: 'select', values: null, single: null };
  const withRelations = (row) => {
    if (table !== 'chat_conversations') return { ...row };
    const name = (id) => {
      const p = mockDb.profiles.find((x) => x.id === id);
      return p ? { full_name: p.full_name } : null;
    };
    return { ...row, customer: name(row.customer_id), agent: name(row.agent_id) };
  };
  const run = () => {
    let rows;
    if (state.op === 'insert') {
      const row = { id: mockNextId++, created_at: new Date().toISOString(), ...state.values };
      if (table === 'chat_conversations') Object.assign(row, { status: 'waiting', agent_id: null, claimed_at: null, closed_at: null, customer_id: null, guest_token: null, ...state.values });
      mockDb[table].push(row);
      rows = [row];
    } else {
      rows = mockDb[table].filter((row) => state.filters.every((f) => f(row)));
      if (state.op === 'update') rows.forEach((row) => Object.assign(row, state.values));
    }
    rows = rows.map(withRelations);
    if (state.order) {
      const [col, asc] = state.order;
      rows.sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
    }
    if (state.limit !== null) rows = rows.slice(0, state.limit);
    if (state.single === 'maybe') return { data: rows[0] || null, error: null };
    if (state.single === 'one') return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: 'not one row' } };
    return { data: rows, error: null };
  };
  const q = {
    select: () => q,
    insert: (values) => { state.op = 'insert'; state.values = values; return q; },
    update: (values) => { state.op = 'update'; state.values = values; return q; },
    eq: (col, v) => { state.filters.push((r) => r[col] === v); return q; },
    is: (col, v) => { state.filters.push((r) => r[col] === v); return q; },
    in: (col, list) => { state.filters.push((r) => list.includes(r[col])); return q; },
    gt: (col, v) => { state.filters.push((r) => r[col] > v); return q; },
    order: (col, { ascending }) => { state.order = [col, ascending]; return q; },
    limit: (n) => { state.limit = n; return q; },
    maybeSingle: () => { state.single = 'maybe'; return Promise.resolve(run()); },
    single: () => { state.single = 'one'; return Promise.resolve(run()); },
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return q;
}

jest.mock('../src/config/supabaseClient', () => ({ from: (table) => mockQuery(table) }));
jest.mock('../src/config/supabaseFactory', () => ({
  createAuthClient: () => ({
    auth: {
      getUser: async (token) => (USERS[token]
        ? { data: { user: USERS[token] }, error: null }
        : { data: { user: null }, error: { message: 'invalid token' } }),
    },
  }),
  createUserClient: jest.fn(),
}));

const http = require('http');
const { io: connect } = require('socket.io-client');
const app = require('../src/app');
const { attachChatSocket } = require('../src/realtime/chatSocket');
const { setIo } = require('../src/realtime/chatEvents');

let server;
let socketServer;
let baseUrl;
beforeAll(async () => {
  server = http.createServer(app);
  socketServer = attachChatSocket(server);
  server.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => {
  setIo(null);
  return new Promise((resolve) => socketServer.close(() => resolve()));
});

beforeEach(() => {
  mockDb.chat_conversations = [];
  mockDb.chat_messages = [];
  mockDb.profiles = [
    { id: 'u-ayse', full_name: 'Ayse Yilmaz', role: 'customer' },
    { id: 'u-mert', full_name: 'Mert Kaya', role: 'customer' },
    { id: 'u-agent1', full_name: 'Agent One', role: 'support_agent' },
    { id: 'u-agent2', full_name: 'Agent Two', role: 'support_agent' },
  ];
  mockNextId = 1;
});

const GUEST = 'guest-0123456789abcdef';
const OTHER_GUEST = 'guest-fedcba9876543210';
const as = (who) => (who.startsWith('token-') ? { Authorization: `Bearer ${who}` } : { 'X-Guest-Token': who });

async function call(method, path, who, body) {
  const headers = { ...(who ? as(who) : {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

describe('starting a chat (DP-78)', () => {
  test('a guest starts a waiting chat; secret fields are never sent back', async () => {
    const res = await call('POST', '/chat/conversations', GUEST, {});
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'waiting', customerName: null, agentName: null, firstMessage: null });
    expect(res.body).not.toHaveProperty('guest_token');
    expect(res.body).not.toHaveProperty('guestToken');
    expect(res.body).not.toHaveProperty('customer_id');
  });

  test('a logged-in customer gets her name on the chat, and the same open chat the second time', async () => {
    const first = await call('POST', '/chat/conversations', 'token-ayse', {});
    expect(first.status).toBe(201);
    expect(first.body.customerName).toBe('Ayse Yilmaz');
    const again = await call('POST', '/chat/conversations', 'token-ayse', {});
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
  });

  test('401 without a token or guest id, 400 for a bad guest id', async () => {
    expect((await call('POST', '/chat/conversations', null, {})).status).toBe(401);
    expect((await call('POST', '/chat/conversations', 'bad id!', {})).status).toBe(400);
    expect((await call('POST', '/chat/conversations', 'token-unknown', {})).status).toBe(401);
  });
});

describe('messages (DP-79)', () => {
  test('messages are saved with sender and time and come back oldest first', async () => {
    const chat = (await call('POST', '/chat/conversations', GUEST, {})).body;
    const m1 = await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: '  Is this serum vegan?  ' });
    expect(m1.status).toBe(201);
    expect(m1.body).toMatchObject({ conversationId: chat.id, senderRole: 'customer', body: 'Is this serum vegan?' });
    expect(m1.body.createdAt).toBeTruthy();
    await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: 'Thanks' });

    const all = await call('GET', `/chat/conversations/${chat.id}/messages`, GUEST);
    expect(all.body.map((m) => m.body)).toEqual(['Is this serum vegan?', 'Thanks']);
    const newer = await call('GET', `/chat/conversations/${chat.id}/messages?after=${m1.body.id}`, GUEST);
    expect(newer.body.map((m) => m.body)).toEqual(['Thanks']);
  });

  test('empty or too long messages get 400', async () => {
    const chat = (await call('POST', '/chat/conversations', GUEST, {})).body;
    expect((await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: '   ' })).status).toBe(400);
    expect((await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: 'x'.repeat(1001) })).status).toBe(400);
  });

  test('a guest or customer cannot read someone else\'s chat (404)', async () => {
    const chat = (await call('POST', '/chat/conversations', GUEST, {})).body;
    await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: 'hi' });
    expect((await call('GET', `/chat/conversations/${chat.id}/messages`, OTHER_GUEST)).status).toBe(404);
    expect((await call('GET', `/chat/conversations/${chat.id}`, 'token-mert')).status).toBe(404);

    const ayse = (await call('POST', '/chat/conversations', 'token-ayse', {})).body;
    expect((await call('GET', `/chat/conversations/${ayse.id}`, 'token-mert')).status).toBe(404);
    expect((await call('POST', `/chat/conversations/${ayse.id}/messages`, GUEST, { body: 'x' })).status).toBe(404);
  });
});

describe('agents (DP-78)', () => {
  async function waitingChat() {
    const chat = (await call('POST', '/chat/conversations', GUEST, {})).body;
    await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: 'Hello' });
    return chat;
  }

  test('agent endpoints: 401 for guests, 403 for customers', async () => {
    expect((await call('GET', '/chat/queue', GUEST)).status).toBe(401);
    expect((await call('GET', '/chat/queue', 'token-ayse')).status).toBe(403);
  });

  test('the queue shows waiting chats that have a message', async () => {
    await call('POST', '/chat/conversations', 'token-ayse', {}); // no message yet
    const chat = await waitingChat();
    const queue = await call('GET', '/chat/queue', 'token-agent1');
    expect(queue.status).toBe(200);
    expect(queue.body.map((c) => c.id)).toEqual([chat.id]);
    expect(queue.body[0].firstMessage).toBe('Hello');
  });

  test('only one agent can claim a chat; the other gets 409', async () => {
    const chat = await waitingChat();
    const [a, b] = await Promise.all([
      call('POST', `/chat/conversations/${chat.id}/claim`, 'token-agent1'),
      call('POST', `/chat/conversations/${chat.id}/claim`, 'token-agent2'),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const winner = a.status === 200 ? a.body : b.body;
    expect(winner).toMatchObject({ status: 'active', firstMessage: 'Hello' });
    expect(winner.claimedAt).toBeTruthy();
  });

  test('an agent only opens chats she claimed, replies as agent, and closes them', async () => {
    const chat = await waitingChat();
    expect((await call('GET', `/chat/conversations/${chat.id}`, 'token-agent1')).status).toBe(404);
    await call('POST', `/chat/conversations/${chat.id}/claim`, 'token-agent1');
    expect((await call('GET', `/chat/conversations/${chat.id}`, 'token-agent2')).status).toBe(404);

    const reply = await call('POST', `/chat/conversations/${chat.id}/messages`, 'token-agent1', { body: 'Yes, it is vegan.' });
    expect(reply.body.senderRole).toBe('agent');
    const seen = await call('GET', `/chat/conversations/${chat.id}/messages`, GUEST);
    expect(seen.body.map((m) => m.senderRole)).toEqual(['customer', 'agent']);

    const mine = await call('GET', '/chat/conversations?scope=mine', 'token-agent1');
    expect(mine.body.map((c) => c.id)).toEqual([chat.id]);
    expect(mine.body[0].agentName).toBe('Agent One');

    const closed = await call('POST', `/chat/conversations/${chat.id}/close`, 'token-agent1');
    expect(closed.body.status).toBe('closed');
    expect((await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: 'one more' })).status).toBe(409);
    expect((await call('POST', `/chat/conversations/${chat.id}/close`, 'token-agent2')).status).toBe(404);
  });
});

describe('real time with Socket.IO (DP-77)', () => {
  const sockets = [];
  const open = (auth) => new Promise((resolve, reject) => {
    const socket = connect(baseUrl, { auth, transports: ['websocket'], forceNew: true });
    sockets.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
  const join = (socket, id) => new Promise((resolve) => socket.emit('chat:join', id, resolve));
  afterEach(() => sockets.splice(0).forEach((s) => s.disconnect()));

  test('a message sent by the guest reaches the agent without a refresh', async () => {
    const chat = (await call('POST', '/chat/conversations', GUEST, {})).body;
    await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: 'Hello' });
    await call('POST', `/chat/conversations/${chat.id}/claim`, 'token-agent1');

    const agent = await open({ token: 'token-agent1' });
    expect(await join(agent, chat.id)).toEqual({ ok: true });
    const received = new Promise((resolve) => agent.once('chat:message', resolve));

    await call('POST', `/chat/conversations/${chat.id}/messages`, GUEST, { body: 'Are you there?' });
    expect(await received).toMatchObject({ conversationId: chat.id, senderRole: 'customer', body: 'Are you there?' });
  });

  test('a socket cannot join a chat it may not open', async () => {
    const chat = (await call('POST', '/chat/conversations', GUEST, {})).body;
    const stranger = await open({ guestToken: OTHER_GUEST });
    expect(await join(stranger, chat.id)).toEqual({ ok: false, error: 'Chat not found' });
  });

  test('a connection without a login or guest id is refused', async () => {
    await expect(open({})).rejects.toThrow('Authentication required');
  });
});
