// Small helpers for the live chat (pure, so they are easy to unit test).

export const MAX_MESSAGE_LENGTH = 1000
export const POLL_MS = 2500 // how often the chat screens ask for new messages

// The line under the chat title for the customer.
export function chatStatusText(conversation) {
  if (!conversation) return 'We usually answer within a few minutes'
  if (conversation.status === 'waiting') return 'Waiting for an agent…'
  if (conversation.status === 'active') return `${conversation.agentName || 'An agent'} is here to help`
  return 'This chat has ended'
}

// "just now", "4 min", "1 h 5 min" since the given time
export function waitingTime(since, now = new Date()) {
  const minutes = Math.floor((new Date(now) - new Date(since)) / 60000)
  if (!(minutes >= 1)) return 'just now'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`
}

// "just now", "4 min ago"
export function timeAgo(since, now = new Date()) {
  const t = waitingTime(since, now)
  return t === 'just now' ? t : `${t} ago`
}

export function messageTime(createdAt) {
  return new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// Adds newly loaded messages to the list without showing any message twice.
export function mergeMessages(list, incoming) {
  const seen = new Set(list.map((m) => m.id))
  return [...list, ...incoming.filter((m) => !seen.has(m.id))].sort((a, b) => a.id - b.id)
}

export const lastMessageId = (list) => (list.length ? list[list.length - 1].id : 0)

// While the chat window is closed, how often it checks for new agent messages (for the badge).
export const CLOSED_POLL_MS = 10000

// Agent messages the customer has not seen yet: sent after the last message she saw.
export const countUnread = (list, seenId = 0) =>
  list.filter((m) => m.senderRole === 'agent' && m.id > seenId).length

// "9+" so the badge stays small
export const unreadLabel = (count) => (count > 9 ? '9+' : String(count))

// A random id that lets a guest come back to her chat after a page refresh.
export function getGuestToken(storage = window.localStorage) {
  const key = 'sw_chat_guest'
  let token = storage.getItem(key)
  if (!token) {
    token = globalThis.crypto?.randomUUID
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    storage.setItem(key, token)
  }
  return token
}

// ---------- Files (Madde 13) ----------
// Same list and size limit as the backend (backend/src/lib/chatFiles.js)
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']
export const ACCEPTED_FILES = FILE_TYPES.join(',')

// '' when the file can be sent, otherwise the reason
export function checkChatFile(file) {
  if (!file) return 'Choose a file'
  if (!FILE_TYPES.includes(file.type)) return 'Only PDFs, images (PNG, JPG, GIF, WebP) and videos (MP4, MOV, WebM) can be sent'
  if (file.size === 0) return 'The file is empty'
  if (file.size > MAX_FILE_BYTES) return 'Files can be at most 10 MB'
  return ''
}

// 532 -> "532 B", 20480 -> "20 KB", 3500000 -> "3.3 MB"
export function fileSizeLabel(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}
