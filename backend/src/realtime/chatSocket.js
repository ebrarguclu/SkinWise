// Real-time chat with Socket.IO (Jira DP-77).
// The browser connects with { auth: { token } } when logged in, or { auth: { guestToken } } as a guest,
// then sends "chat:join" with a chat id. It only joins chats it may open (same rules as the API).
// After that, new messages arrive as "chat:message" and claim/close as "chat:conversation".
// Agents are also put in a room that gets "chat:queue-changed" when the queue changes.
const { Server } = require('socket.io');
const supabase = require('../config/supabaseClient');
const { identifyCaller, isAgent, canOpen } = require('../lib/chatAccess');
const { setIo, roomOf, AGENTS_ROOM } = require('./chatEvents');

function attachChatSocket(httpServer) {
  const io = new Server(httpServer, { cors: { origin: '*' } });

  io.use(async (socket, next) => {
    const { token, guestToken } = socket.handshake.auth || {};
    const result = await identifyCaller({
      authorization: token ? `Bearer ${token}` : undefined,
      guestToken,
    });
    if (result.error) return next(new Error(result.error.body.error));
    socket.data.caller = result.caller;
    return next();
  });

  io.on('connection', (socket) => {
    if (isAgent(socket.data.caller)) socket.join(AGENTS_ROOM);

    socket.on('chat:join', async (conversationId, reply = () => {}) => {
      const id = Number(conversationId);
      if (!Number.isInteger(id) || id <= 0) return reply({ ok: false, error: 'Invalid chat id' });
      const { data, error } = await supabase.from('chat_conversations')
        .select('id, customer_id, agent_id, guest_token').eq('id', id).maybeSingle();
      if (error || !canOpen(data, socket.data.caller)) return reply({ ok: false, error: 'Chat not found' });
      socket.join(roomOf(id));
      return reply({ ok: true });
    });

    socket.on('chat:leave', (conversationId) => socket.leave(roomOf(Number(conversationId))));
  });

  setIo(io);
  return io;
}

module.exports = { attachChatSocket };
