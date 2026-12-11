// Live chat rules (Jira DP-78, DP-79). The full API is in docs/chat-api.md.
// The chat tables are read with the secret key, so every access rule is checked here.
const supabase = require('../config/supabaseClient');
const { createAuthClient } = require('../config/supabaseFactory');

const MAX_MESSAGE_LENGTH = 1000;
// The browser makes the guest id (e.g. crypto.randomUUID()); we only accept a safe format.
const GUEST_TOKEN_FORMAT = /^[A-Za-z0-9_-]{16,128}$/;

// Who is calling: a logged-in user (token) or a guest (X-Guest-Token).
// Returns { caller } or { error: { status, body } }.
async function identifyCaller({ authorization, guestToken }) {
  const fail = (status, error) => ({ error: { status, body: { error } } });

  const [scheme, token] = String(authorization || '').split(' ');
  if (scheme === 'Bearer' && token) {
    const { data, error } = await createAuthClient().auth.getUser(token);
    if (error || !data.user) return fail(401, 'Invalid or expired session');

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, full_name')
      .eq('id', data.user.id)
      .maybeSingle();
    if (profileError) {
      console.error('Chat error:', profileError.message);
      return fail(500, 'Internal server error');
    }
    return {
      caller: {
        kind: 'user',
        id: data.user.id,
        role: (profile && profile.role) || 'customer',
        name: (profile && profile.full_name) || null,
      },
    };
  }

  if (guestToken !== undefined) {
    if (!GUEST_TOKEN_FORMAT.test(String(guestToken))) return fail(400, 'Invalid guest token');
    return { caller: { kind: 'guest', guestToken: String(guestToken) } };
  }

  return fail(401, 'Authentication required');
}

const isAgent = (caller) => caller.kind === 'user' && caller.role === 'support_agent';

// A guest only opens the chat of her token, a customer only her own chats,
// and an agent only the chats she claimed.
function canOpen(conversation, caller) {
  if (!conversation) return false;
  if (isAgent(caller)) return conversation.agent_id === caller.id;
  if (caller.kind === 'user') return conversation.customer_id === caller.id;
  return conversation.customer_id === null && conversation.guest_token === caller.guestToken;
}

// Returns the trimmed text, or null when it is empty, too long or not text.
function cleanMessage(body) {
  if (typeof body !== 'string') return null;
  const text = body.trim();
  return text.length >= 1 && text.length <= MAX_MESSAGE_LENGTH ? text : null;
}

// The API never sends guest_token, customer_id or agent_id back.
function toConversation(row, firstMessage = null) {
  return {
    id: row.id,
    status: row.status,
    customerName: row.customer ? row.customer.full_name || null : null,
    agentName: row.agent ? row.agent.full_name || null : null,
    firstMessage,
    createdAt: row.created_at,
    claimedAt: row.claimed_at,
    closedAt: row.closed_at,
  };
}

// The storage path (attachment_url) is never sent: the file is downloaded through
// GET /chat/conversations/:id/messages/:messageId/attachment, which checks access.
function toMessage(row) {
  const message = {
    id: row.id,
    conversationId: row.conversation_id,
    senderRole: row.sender_role,
    body: row.body,
    createdAt: row.created_at,
  };
  if (row.attachment_url) {
    const type = row.attachment_type || 'application/octet-stream';
    message.attachment = {
      name: row.attachment_name || 'attachment',
      type,
      size: row.attachment_size || null,
      kind: type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : 'file',
    };
  }
  return message;
}

module.exports = {
  MAX_MESSAGE_LENGTH,
  identifyCaller,
  isAgent,
  canOpen,
  cleanMessage,
  toConversation,
  toMessage,
};
