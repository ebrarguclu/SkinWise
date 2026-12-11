// Live chat API (Jira DP-71 customer window, DP-72 support agent screen; backend DP-77/78/79).
// The full contract is in docs/chat-api.md.
//
// Until the chat backend is merged, the calls go to an in-browser mock (api/chatMock.js) that
// keeps the chats in localStorage, so a customer tab and an agent tab can talk to each other.
// To use the real backend set VITE_CHAT_MOCK=false in frontend/.env. Nothing else changes.
//
// "who" says who is calling: { user, guestToken }
//   user        the logged-in user from AuthContext (null for a guest)
//   guestToken  random id kept in this browser; a guest can only open the chat of her token
import { request } from './client.js'
import { createChatMock } from './chatMock.js'

export const USE_CHAT_MOCK = import.meta.env.VITE_CHAT_MOCK !== 'false'

// Conversation: { id, status: 'waiting' | 'active' | 'closed', customerName (null = guest),
//                 agentName, firstMessage, createdAt, claimedAt, closedAt }
// Message:      { id, conversationId, senderRole: 'customer' | 'agent', body, createdAt }

// Logged-in users send their token; guests send X-Guest-Token instead.
const as = (who) => (who.user ? { auth: true } : { headers: { 'X-Guest-Token': who.guestToken } })

const backend = {
  // Customer or guest
  startChat: (who) => request('/chat/conversations', { method: 'POST', body: {}, ...as(who) }),
  getConversation: (id, who) => request(`/chat/conversations/${id}`, as(who)),
  getMessages: (id, who, after = 0) => request(`/chat/conversations/${id}/messages?after=${after}`, as(who)),
  sendMessage: (id, body, who) =>
    request(`/chat/conversations/${id}/messages`, { method: 'POST', body: { body }, ...as(who) }),

  // Files (Madde 13): the file itself is the request body; an optional text goes with it
  sendAttachment: (id, file, who, body = '') =>
    request(`/chat/conversations/${id}/attachments?name=${encodeURIComponent(file.name || 'file')}${body ? `&body=${encodeURIComponent(body)}` : ''}`,
      { method: 'POST', file, ...as(who) }),
  getAttachment: (id, messageId, who) =>
    request(`/chat/conversations/${id}/messages/${messageId}/attachment`, { as: 'blob', ...as(who) }),

  // Support agent (role support_agent)
  getCustomer: (id) => request(`/chat/conversations/${id}/customer`, { auth: true }),
  getQueue: () => request('/chat/queue', { auth: true }),
  getMyChats: () => request('/chat/conversations?scope=mine', { auth: true }),
  claimChat: (id) => request(`/chat/conversations/${id}/claim`, { method: 'POST', auth: true }),
  closeChat: (id) => request(`/chat/conversations/${id}/close`, { method: 'POST', auth: true }),
}

let mock = null
function getMock() {
  if (!mock) mock = createChatMock({ storage: window.localStorage })
  return mock
}

// Agent calls also get "who" so the mock knows which agent is asking; the backend reads the token.
export const startChat = (who) => (USE_CHAT_MOCK ? getMock().startChat(who) : backend.startChat(who))
export const getConversation = (id, who) =>
  (USE_CHAT_MOCK ? getMock().getConversation(id, who) : backend.getConversation(id, who))
export const getMessages = (id, who, after = 0) =>
  (USE_CHAT_MOCK ? getMock().getMessages(id, who, after) : backend.getMessages(id, who, after))
export const sendMessage = (id, body, who) =>
  (USE_CHAT_MOCK ? getMock().sendMessage(id, body, who) : backend.sendMessage(id, body, who))
export const getQueue = (who) => (USE_CHAT_MOCK ? getMock().getQueue(who) : backend.getQueue())
export const getMyChats = (who) => (USE_CHAT_MOCK ? getMock().getMyChats(who) : backend.getMyChats())
export const claimChat = (id, who) => (USE_CHAT_MOCK ? getMock().claimChat(id, who) : backend.claimChat(id))
export const closeChat = (id, who) => (USE_CHAT_MOCK ? getMock().closeChat(id, who) : backend.closeChat(id))

// Files and customer details only work with the real backend (the mock has no file storage).
const noMock = () => Promise.reject(Object.assign(new Error('Files need the real chat backend (VITE_CHAT_MOCK=false)'), { status: 501 }))
export const sendAttachment = (id, file, who, body) => (USE_CHAT_MOCK ? noMock() : backend.sendAttachment(id, file, who, body))
export const getAttachment = (id, messageId, who) => (USE_CHAT_MOCK ? noMock() : backend.getAttachment(id, messageId, who))
export const getCustomer = (id) => (USE_CHAT_MOCK ? Promise.resolve({ guest: true }) : backend.getCustomer(id))
