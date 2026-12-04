// TEMPORARY stand-in for the chat backend (DP-78, DP-79) so the chat screens can be built and
// demoed before the backend is merged. Delete this file once VITE_CHAT_MOCK=false works.
//
// It follows the same rules the backend must follow (docs/chat-api.md), and fails the same way
// (errors with .status 400 / 401 / 403 / 404 / 409), so the screens do not change later.
// Data is kept in localStorage, so two tabs of the same browser share it: open the store in one
// tab as a guest and the agent screen in another.
import { MAX_MESSAGE_LENGTH } from '../lib/chat.js'

const KEY = 'sw_chat_mock_v1'

function fail(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

export function createChatMock({ storage, now = () => new Date() }) {
  const load = () => {
    try {
      return JSON.parse(storage.getItem(KEY)) || { nextId: 1, conversations: [], messages: [] }
    } catch {
      return { nextId: 1, conversations: [], messages: [] }
    }
  }
  const save = (db) => storage.setItem(KEY, JSON.stringify(db))

  // Every call reads the latest data, works on it and answers asynchronously like fetch.
  const run = (work) => new Promise((resolve, reject) => {
    try {
      const db = load()
      const result = work(db)
      save(db)
      resolve(result === undefined ? result : JSON.parse(JSON.stringify(result))) // a copy, like JSON from fetch
    } catch (error) {
      reject(error)
    }
  })

  const stamp = () => now().toISOString()
  const isAgent = (who) => who?.user?.role === 'support_agent'

  function requireAgent(who) {
    if (!who?.user) throw fail(401, 'Authentication required')
    if (!isAgent(who)) throw fail(403, 'You do not have permission to do this')
  }

  function find(db, id) {
    const conversation = db.conversations.find((c) => c.id === Number(id))
    if (!conversation) throw fail(404, 'Chat not found')
    return conversation
  }

  // Customer: only her own chat. Guest: only the chat of her token. Agent: only chats she claimed.
  function canOpen(conversation, who) {
    if (isAgent(who)) return conversation.agentId === who.user.id
    if (who?.user) return conversation.customerId === who.user.id
    return Boolean(who?.guestToken) && conversation.guestToken === who.guestToken
  }

  function findOwn(db, id, who) {
    const conversation = find(db, id)
    if (!canOpen(conversation, who)) throw fail(404, 'Chat not found') // do not reveal other chats
    return conversation
  }

  // What the API returns: no ids of people, no guest token.
  function view(db, c) {
    const first = db.messages.find((m) => m.conversationId === c.id && m.senderRole === 'customer')
    return {
      id: c.id,
      status: c.status,
      customerName: c.customerName,
      agentName: c.agentName,
      firstMessage: first ? first.body : null,
      createdAt: c.createdAt,
      claimedAt: c.claimedAt,
      closedAt: c.closedAt,
    }
  }

  return {
    // A customer or guest has at most one open chat; starting again returns it.
    startChat: (who) => run((db) => {
      if (isAgent(who)) throw fail(403, 'Support agents cannot start a chat')
      if (!who?.user && !who?.guestToken) throw fail(400, 'A guest token is required')
      const open = db.conversations.find((c) => c.status !== 'closed' && canOpen(c, who))
      if (open) return view(db, open)

      const conversation = {
        id: db.nextId++,
        status: 'waiting',
        customerId: who.user ? who.user.id : null,
        customerName: who.user ? who.user.name || 'Customer' : null,
        guestToken: who.user ? null : who.guestToken,
        agentId: null,
        agentName: null,
        createdAt: stamp(),
        claimedAt: null,
        closedAt: null,
      }
      db.conversations.push(conversation)
      return view(db, conversation)
    }),

    getConversation: (id, who) => run((db) => view(db, findOwn(db, id, who))),

    // Messages oldest first; "after" returns only newer ones (used for polling).
    getMessages: (id, who, after = 0) => run((db) => {
      const conversation = findOwn(db, id, who)
      return db.messages.filter((m) => m.conversationId === conversation.id && m.id > Number(after))
    }),

    sendMessage: (id, body, who) => run((db) => {
      const text = typeof body === 'string' ? body.trim() : ''
      if (!text) throw fail(400, 'Message cannot be empty')
      if (text.length > MAX_MESSAGE_LENGTH) throw fail(400, `Message is longer than ${MAX_MESSAGE_LENGTH} characters`)
      const conversation = findOwn(db, id, who)
      if (conversation.status === 'closed') throw fail(409, 'This chat has ended')

      const message = {
        id: db.nextId++,
        conversationId: conversation.id,
        senderRole: isAgent(who) ? 'agent' : 'customer',
        body: text,
        createdAt: stamp(),
      }
      db.messages.push(message)
      return message
    }),

    // Waiting chats, oldest first, that have at least one message.
    getQueue: (who) => run((db) => {
      requireAgent(who)
      return db.conversations
        .filter((c) => c.status === 'waiting')
        .map((c) => view(db, c))
        .filter((c) => c.firstMessage)
    }),

    // The agent's own chats (active and closed), newest first.
    getMyChats: (who) => run((db) => {
      requireAgent(who)
      return db.conversations
        .filter((c) => c.agentId === who.user.id)
        .map((c) => view(db, c))
        .reverse()
    }),

    // Only a waiting chat can be claimed, so two agents can never both get it.
    claimChat: (id, who) => run((db) => {
      requireAgent(who)
      const conversation = find(db, id)
      if (conversation.status !== 'waiting') throw fail(409, 'Another agent has already taken this chat')
      Object.assign(conversation, {
        status: 'active', agentId: who.user.id, agentName: who.user.name || 'Support agent', claimedAt: stamp(),
      })
      return view(db, conversation)
    }),

    closeChat: (id, who) => run((db) => {
      requireAgent(who)
      const conversation = findOwn(db, id, who)
      if (conversation.status !== 'closed') Object.assign(conversation, { status: 'closed', closedAt: stamp() })
      return view(db, conversation)
    }),
  }
}
