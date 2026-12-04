// Sends live chat events to the browsers that joined a chat (Jira DP-77).
// The Socket.IO server is set at start-up (server.js). In the unit tests there is
// none, so every function here does nothing.
let io = null;

const roomOf = (conversationId) => `chat:${conversationId}`;
const AGENTS_ROOM = 'chat:agents';

function setIo(server) {
  io = server;
}

// A new message: to everyone in that chat.
function publishMessage(message) {
  if (io) io.to(roomOf(message.conversationId)).emit('chat:message', message);
}

// A chat was claimed or closed, or got its first message: to the chat and to all agents,
// so the queue screen can refresh.
function publishConversation(conversation) {
  if (!io) return;
  io.to(roomOf(conversation.id)).emit('chat:conversation', conversation);
  io.to(AGENTS_ROOM).emit('chat:queue-changed', { conversationId: conversation.id });
}

module.exports = { setIo, publishMessage, publishConversation, roomOf, AGENTS_ROOM };
