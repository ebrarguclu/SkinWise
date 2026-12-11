// Live chat API (Jira DP-78: start and claim a chat, DP-79: save and load messages).
// Contract: docs/chat-api.md. Uses the shared client (secret key); access is checked
// in code with the rules in lib/chatAccess.js.
const supabase = require('../config/supabaseClient');
const {
  identifyCaller, isAgent, canOpen, cleanMessage, toConversation, toMessage, MAX_MESSAGE_LENGTH,
} = require('../lib/chatAccess');
const { publishMessage, publishConversation } = require('../realtime/chatEvents');
const { BUCKET, checkAttachment, storagePath } = require('../lib/chatFiles');

const CONVERSATION_FIELDS = 'id, status, customer_id, agent_id, guest_token, created_at, claimed_at, closed_at, '
  + 'customer:profiles!chat_conversations_customer_id_fkey(full_name), '
  + 'agent:profiles!chat_conversations_agent_id_fkey(full_name)';
const MESSAGE_FIELDS = 'id, conversation_id, sender_role, body, created_at, '
  + 'attachment_url, attachment_name, attachment_type, attachment_size';
const MAX_MESSAGES_PER_REQUEST = 500;

function serverError(res, error) {
  console.error('Chat error:', error && error.message ? error.message : error);
  return res.status(500).json({ error: 'Internal server error' });
}

// For a chat that does not exist or is not the caller's: 404, so the API does not
// reveal that it exists.
const notFound = (res) => res.status(404).json({ error: 'Chat not found' });

// Middleware: puts the caller (user or guest) on req.chatCaller.
async function chatCaller(req, res, next) {
  const result = await identifyCaller({
    authorization: req.headers.authorization,
    guestToken: req.headers['x-guest-token'],
  });
  if (result.error) return res.status(result.error.status).json(result.error.body);
  req.chatCaller = result.caller;
  return next();
}

// Middleware for agent endpoints: 401 without login, 403 for other roles.
function agentOnly(req, res, next) {
  const caller = req.chatCaller;
  if (caller.kind !== 'user') return res.status(401).json({ error: 'Authentication required' });
  if (!isAgent(caller)) return res.status(403).json({ error: 'You do not have permission to do this' });
  return next();
}

// First customer message of each chat: { [conversationId]: body }
async function firstMessages(conversationIds) {
  if (conversationIds.length === 0) return { firsts: {} };
  const { data, error } = await supabase
    .from('chat_messages')
    .select('conversation_id, body, attachment_name, id')
    .in('conversation_id', conversationIds)
    .eq('sender_role', 'customer')
    .order('id', { ascending: true });
  if (error) return { error };
  const firsts = {};
  for (const row of data) {
    // A chat that starts with a file shows the file name in the queue
    if (!(row.conversation_id in firsts)) firsts[row.conversation_id] = row.body ?? `📎 ${row.attachment_name || 'File'}`;
  }
  return { firsts };
}

async function withFirstMessages(rows) {
  const { firsts, error } = await firstMessages(rows.map((row) => row.id));
  if (error) return { error };
  return { conversations: rows.map((row) => toConversation(row, firsts[row.id] ?? null)) };
}

// Reads one chat and checks that the caller may open it.
async function loadConversation(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid chat id' });
    return null;
  }
  const { data, error } = await supabase.from('chat_conversations').select(CONVERSATION_FIELDS)
    .eq('id', id).maybeSingle();
  if (error) {
    serverError(res, error);
    return null;
  }
  if (!canOpen(data, req.chatCaller)) {
    notFound(res);
    return null;
  }
  return data;
}

async function answerConversation(res, status, row) {
  const { conversations, error } = await withFirstMessages([row]);
  if (error) return serverError(res, error);
  return res.status(status).json(conversations[0]);
}

// POST /chat/conversations -> 201 new chat, or 200 the caller's open (waiting/active) chat
async function startConversation(req, res) {
  const caller = req.chatCaller;
  if (isAgent(caller)) return res.status(403).json({ error: 'Support agents cannot start a chat' });

  let query = supabase.from('chat_conversations').select(CONVERSATION_FIELDS)
    .in('status', ['waiting', 'active'])
    .order('id', { ascending: false })
    .limit(1);
  query = caller.kind === 'user'
    ? query.eq('customer_id', caller.id)
    : query.is('customer_id', null).eq('guest_token', caller.guestToken);
  const { data: open, error: openError } = await query;
  if (openError) return serverError(res, openError);
  if (open.length > 0) return answerConversation(res, 200, open[0]);

  const { data: created, error } = await supabase
    .from('chat_conversations')
    .insert(caller.kind === 'user' ? { customer_id: caller.id } : { guest_token: caller.guestToken })
    .select(CONVERSATION_FIELDS)
    .single();
  if (error) return serverError(res, error);
  return answerConversation(res, 201, created);
}

// GET /chat/conversations/:id
async function getConversation(req, res) {
  const row = await loadConversation(req, res);
  if (!row) return undefined;
  return answerConversation(res, 200, row);
}

// GET /chat/conversations/:id/messages?after=<messageId> -> oldest first
async function getMessages(req, res) {
  const after = req.query.after === undefined || req.query.after === '' ? 0 : Number(req.query.after);
  if (!Number.isInteger(after) || after < 0) {
    return res.status(400).json({ error: 'after must be a message id' });
  }
  const row = await loadConversation(req, res);
  if (!row) return undefined;

  const { data, error } = await supabase.from('chat_messages').select(MESSAGE_FIELDS)
    .eq('conversation_id', row.id)
    .gt('id', after)
    .order('id', { ascending: true })
    .limit(MAX_MESSAGES_PER_REQUEST);
  if (error) return serverError(res, error);
  return res.json(data.map(toMessage));
}

// POST /chat/conversations/:id/messages { body } -> 201 Message
async function sendMessage(req, res) {
  const text = cleanMessage(req.body && req.body.body);
  if (text === null) {
    return res.status(400).json({ error: `A message must be 1 to ${MAX_MESSAGE_LENGTH} characters` });
  }
  const row = await loadConversation(req, res);
  if (!row) return undefined;
  if (row.status === 'closed') return res.status(409).json({ error: 'This chat is closed' });

  const caller = req.chatCaller;
  const { data, error } = await supabase.from('chat_messages')
    .insert({
      conversation_id: row.id,
      sender_id: caller.kind === 'user' ? caller.id : null,
      sender_role: isAgent(caller) ? 'agent' : 'customer',
      body: text,
    })
    .select(MESSAGE_FIELDS)
    .single();
  if (error) return serverError(res, error);

  const message = toMessage(data);
  publishMessage(message);
  // The first message of a waiting chat puts it in the agents' queue.
  if (row.status === 'waiting') publishConversation(toConversation(row, text));
  return res.status(201).json(message);
}

// GET /chat/queue -> waiting chats with at least one message, oldest first
async function getQueue(req, res) {
  const { data, error } = await supabase.from('chat_conversations').select(CONVERSATION_FIELDS)
    .eq('status', 'waiting')
    .order('created_at', { ascending: true });
  if (error) return serverError(res, error);
  const result = await withFirstMessages(data);
  if (result.error) return serverError(res, result.error);
  return res.json(result.conversations.filter((chat) => chat.firstMessage !== null));
}

// GET /chat/conversations?scope=mine -> chats this agent claimed, newest first
async function getMyChats(req, res) {
  if (req.query.scope !== 'mine') return res.status(400).json({ error: 'Use scope=mine' });
  const { data, error } = await supabase.from('chat_conversations').select(CONVERSATION_FIELDS)
    .eq('agent_id', req.chatCaller.id)
    .order('claimed_at', { ascending: false });
  if (error) return serverError(res, error);
  const result = await withFirstMessages(data);
  if (result.error) return serverError(res, result.error);
  return res.json(result.conversations);
}

// POST /chat/conversations/:id/claim -> 200 active chat, 409 if it is no longer waiting.
// The "status = 'waiting'" condition in the same update makes sure only one agent gets it.
async function claimConversation(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid chat id' });

  const { data, error } = await supabase.from('chat_conversations')
    .update({ status: 'active', agent_id: req.chatCaller.id, claimed_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'waiting')
    .select(CONVERSATION_FIELDS);
  if (error) return serverError(res, error);
  if (data.length === 0) return res.status(409).json({ error: 'This chat is no longer waiting' });

  const result = await withFirstMessages(data);
  if (result.error) return serverError(res, result.error);
  publishConversation(result.conversations[0]);
  return res.json(result.conversations[0]);
}

// POST /chat/conversations/:id/close -> 200 closed chat (only the agent who claimed it)
async function closeConversation(req, res) {
  const row = await loadConversation(req, res);
  if (!row) return undefined;
  if (row.status === 'closed') return answerConversation(res, 200, row);

  const { data, error } = await supabase.from('chat_conversations')
    .update({ status: 'closed', closed_at: new Date().toISOString() })
    .eq('id', row.id)
    .select(CONVERSATION_FIELDS)
    .single();
  if (error) return serverError(res, error);

  const result = await withFirstMessages([data]);
  if (result.error) return serverError(res, result.error);
  publishConversation(result.conversations[0]);
  return res.json(result.conversations[0]);
}

// POST /chat/conversations/:id/attachments?name=report.pdf  (body: the file itself,
// Content-Type: its type, optional text in ?body=) -> 201 Message with an attachment (Madde 13)
// Customers, guests and agents can all send files, with the same access rules as text.
async function uploadAttachment(req, res) {
  const checked = checkAttachment({
    buffer: req.body,
    contentType: req.headers['content-type'],
    name: req.query.name,
  });
  if (checked.error) return res.status(checked.error.status).json({ error: checked.error.message });

  const caption = req.query.body === undefined || req.query.body === '' ? null : cleanMessage(req.query.body);
  if (req.query.body !== undefined && req.query.body !== '' && caption === null) {
    return res.status(400).json({ error: `A message must be 1 to ${MAX_MESSAGE_LENGTH} characters` });
  }

  const row = await loadConversation(req, res);
  if (!row) return undefined;
  if (row.status === 'closed') return res.status(409).json({ error: 'This chat is closed' });

  const path = storagePath(row.id, checked.type);
  const { error: uploadError } = await supabase.storage.from(BUCKET)
    .upload(path, req.body, { contentType: checked.type, upsert: false });
  if (uploadError) return serverError(res, uploadError);

  const caller = req.chatCaller;
  const { data, error } = await supabase.from('chat_messages')
    .insert({
      conversation_id: row.id,
      sender_id: caller.kind === 'user' ? caller.id : null,
      sender_role: isAgent(caller) ? 'agent' : 'customer',
      body: caption,
      attachment_url: path,
      attachment_name: checked.name,
      attachment_type: checked.type,
      attachment_size: checked.size,
    })
    .select(MESSAGE_FIELDS)
    .single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]); // no message, so no file left behind
    return serverError(res, error);
  }

  const message = toMessage(data);
  publishMessage(message);
  if (row.status === 'waiting') publishConversation(toConversation(row, caption ?? `📎 ${checked.name}`));
  return res.status(201).json(message);
}

// GET /chat/conversations/:id/messages/:messageId/attachment -> the file
async function downloadAttachment(req, res) {
  const messageId = Number(req.params.messageId);
  if (!Number.isInteger(messageId) || messageId <= 0) return res.status(404).json({ error: 'File not found' });
  const row = await loadConversation(req, res);
  if (!row) return undefined;

  const { data: message, error } = await supabase.from('chat_messages')
    .select('id, attachment_url, attachment_name, attachment_type')
    .eq('id', messageId)
    .eq('conversation_id', row.id)
    .maybeSingle();
  if (error) return serverError(res, error);
  if (!message || !message.attachment_url) return res.status(404).json({ error: 'File not found' });

  const { data: file, error: downloadError } = await supabase.storage.from(BUCKET).download(message.attachment_url);
  if (downloadError || !file) return serverError(res, downloadError || new Error('empty file'));
  const buffer = Buffer.from(await file.arrayBuffer());

  // Headers may only hold plain ASCII: an ASCII copy of the name, plus the real name encoded (RFC 5987)
  const name = String(message.attachment_name || 'attachment');
  const asciiName = name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'attachment';
  res.set({
    'Content-Type': message.attachment_type || 'application/octet-stream',
    'Content-Length': buffer.length,
    'Content-Disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=300',
  });
  return res.status(200).send(buffer);
}

const one = (value) => (Array.isArray(value) ? value[0] : value);

// GET /chat/conversations/:id/customer (agent of this chat only) -> what the agent needs
// to help a logged-in customer (Madde 13): profile, cart, orders with delivery status,
// and wishlist. A guest chat answers { guest: true }. Tax ID and payment data are never sent.
async function getCustomerContext(req, res) {
  const row = await loadConversation(req, res);
  if (!row) return undefined;
  if (!row.customer_id) return res.json({ guest: true });
  const userId = row.customer_id;

  const [profile, cart, orders, wishlist, account] = await Promise.all([
    supabase.from('profiles').select('full_name, address, created_at').eq('id', userId).maybeSingle(),
    supabase.from('cart_items').select('product_id, quantity, products(name, price, discount_rate)').eq('user_id', userId),
    supabase.from('orders')
      .select('id, status, total_amount, created_at, delivery_address, order_items(quantity, products(name))')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10),
    supabase.from('wishlist_items').select('product_id, created_at, products(name, price, discount_rate, stock)').eq('user_id', userId),
    supabase.auth.admin.getUserById(userId).catch((error) => ({ error })),
  ]);
  const failed = [profile, cart, orders, wishlist].find((r) => r.error);
  if (failed) return serverError(res, failed.error);

  const price = (p) => (p ? Math.round(Number(p.price) * (1 - Number(p.discount_rate || 0) / 100) * 100) / 100 : null);
  const p = profile.data || {};
  return res.json({
    guest: false,
    customer: {
      name: p.full_name || null,
      email: account && account.data && account.data.user ? account.data.user.email : null,
      address: p.address || null,
      memberSince: p.created_at || null,
    },
    cart: (cart.data || []).map((item) => ({
      productId: item.product_id,
      name: (one(item.products) || {}).name || 'Product',
      quantity: item.quantity,
      price: price(one(item.products)),
    })),
    orders: (orders.data || []).map((order) => ({
      id: order.id,
      status: order.status,
      total: Number(order.total_amount),
      createdAt: order.created_at,
      deliveryAddress: order.delivery_address,
      items: (order.order_items || []).map((item) => ({ name: (one(item.products) || {}).name || 'Product', quantity: item.quantity })),
    })),
    wishlist: (wishlist.data || []).map((item) => ({
      productId: item.product_id,
      name: (one(item.products) || {}).name || 'Product',
      price: price(one(item.products)),
      inStock: ((one(item.products) || {}).stock || 0) > 0,
    })),
  });
}

module.exports = {
  uploadAttachment,
  downloadAttachment,
  getCustomerContext,
  chatCaller,
  agentOnly,
  startConversation,
  getConversation,
  getMessages,
  sendMessage,
  getQueue,
  getMyChats,
  claimConversation,
  closeConversation,
};
