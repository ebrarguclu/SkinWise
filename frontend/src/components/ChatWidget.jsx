import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { getAttachment, getConversation, getMessages, sendAttachment, sendMessage, startChat, USE_CHAT_MOCK } from '../api/chat.js'
import { CLOSED_POLL_MS, POLL_MS, chatStatusText, countUnread, getGuestToken, lastMessageId, mergeMessages, unreadLabel } from '../lib/chat.js'
import { usePolling } from '../hooks/usePolling.js'
import { ChatInput, ChatMessages } from './ChatMessages.jsx'
import './Chat.css'

// Live chat for guests and customers (Jira DP-71). Drawn by MainLayout, so it is on every
// store page (not on manager pages) and stays open while the customer changes page.
// New agent messages are fetched every few seconds, so they appear without refreshing.
const OPEN_KEY = 'sw_chat_open'
const CHAT_KEY = 'sw_chat_conversation' // { owner, id }: the open chat survives a page refresh
const SEEN_KEY = 'sw_chat_seen' // { owner, id }: last message the customer saw, for the unread badge

function readSeen(owner) {
  try {
    const saved = JSON.parse(localStorage.getItem(SEEN_KEY))
    return saved?.owner === owner ? Number(saved.id) || 0 : 0
  } catch {
    return 0
  }
}

function readSavedChat(owner) {
  try {
    const saved = JSON.parse(localStorage.getItem(CHAT_KEY))
    return saved?.owner === owner ? saved.id : null
  } catch {
    return null
  }
}

function saveChat(owner, id) {
  try {
    if (id) localStorage.setItem(CHAT_KEY, JSON.stringify({ owner, id }))
    else localStorage.removeItem(CHAT_KEY)
  } catch { /* storage unavailable */ }
}

export default function ChatWidget() {
  const { user, loading } = useAuth()
  const [open, setOpen] = useState(() => sessionStorage.getItem(OPEN_KEY) === '1')
  const owner = user ? user.id : 'guest'
  const who = useMemo(() => ({ user, guestToken: user ? null : getGuestToken() }), [user])

  const [chatId, setChatId] = useState(null)
  const [conversation, setConversation] = useState(null)
  const [messages, setMessages] = useState([])
  const [error, setError] = useState('')
  const [seenId, setSeenId] = useState(0)

  // A guest who logs in (or a customer who logs out) gets her own chat, not the previous one.
  useEffect(() => {
    if (loading) return
    setChatId(readSavedChat(owner))
    setConversation(null)
    setMessages([])
    setError('')
    setSeenId(readSeen(owner))
  }, [owner, loading])

  // While the window is open every message counts as seen (unread badge, Sprint 5).
  useEffect(() => {
    if (!open || !messages.length) return
    const last = lastMessageId(messages)
    setSeenId(last)
    try { localStorage.setItem(SEEN_KEY, JSON.stringify({ owner, id: last })) } catch { /* storage unavailable */ }
  }, [open, messages, owner])

  useEffect(() => {
    try { sessionStorage.setItem(OPEN_KEY, open ? '1' : '0') } catch { /* storage unavailable */ }
    if (!open) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const refresh = async () => {
    try {
      const [c, incoming] = await Promise.all([
        getConversation(chatId, who),
        getMessages(chatId, who, lastMessageId(messages)),
      ])
      setConversation(c)
      setMessages((list) => mergeMessages(list, incoming))
      setError('')
    } catch (e) {
      if (e.status === 404) { // the chat is gone or belongs to someone else: start fresh
        saveChat(owner, null)
        setChatId(null)
      } else {
        setError('Could not load new messages. Trying again…')
      }
    }
  }
  // Open: check often so replies appear at once. Closed: check less often, only to show the unread badge.
  usePolling(refresh, open ? POLL_MS : CLOSED_POLL_MS, !loading && Boolean(chatId) && conversation?.status !== 'closed')

  // file: optional PDF, image or video sent with the text (Madde 13)
  const send = async (body, file = null) => {
    try {
      let id = chatId
      if (!id || conversation?.status === 'closed') { // first message, or a new chat after one ended
        const c = await startChat(who)
        id = c.id
        saveChat(owner, id)
        setChatId(id)
        setConversation(c)
        setMessages([])
      }
      const message = file ? await sendAttachment(id, file, who, body) : await sendMessage(id, body, who)
      setMessages((list) => mergeMessages(list, [message]))
      setError('')
    } catch (e) {
      setError(e.status === 409 ? 'This chat has ended. Send your message again to start a new chat.'
        : e.status === 413 || e.status === 415 ? e.message
          : 'Your message could not be sent. Please try again.')
      if (e.status === 409) setConversation((c) => (c ? { ...c, status: 'closed' } : c))
      throw e
    }
  }

  // Staff use the agent screen, not the customer chat.
  if (loading || (user && user.role !== 'customer')) return null

  const closed = conversation?.status === 'closed'
  const unread = open ? 0 : countUnread(messages, seenId)
  return (
    <div className="chat-widget">
      {open && (
        <section className="chat-panel" role="dialog" aria-label="Live chat with SkinWise support">
          <header className="chat-head">
            <div>
              <strong>SkinWise Support</strong>
              <small className={`chat-status ${conversation?.status || ''}`}>{chatStatusText(conversation)}</small>
            </div>
            <button type="button" className="chat-x" onClick={() => setOpen(false)} aria-label="Close chat window">✕</button>
          </header>

          <ChatMessages
            messages={messages}
            loadFile={(m) => getAttachment(m.conversationId, m.id, who)}
            me="customer"
            empty={`Hi${user?.name ? ` ${user.name.split(' ')[0]}` : ''}! 👋 Ask us anything about our products or your order.`}
          />

          {closed && <p className="chat-note">This chat has ended. Write a new message to start another chat.</p>}
          {error && <p className="chat-error" role="alert">{error}</p>}
          <ChatInput onSend={send} onSendFile={USE_CHAT_MOCK ? undefined : (file, body) => send(body, file)} />
        </section>
      )}

      <button
        type="button"
        className="chat-fab"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={open ? 'Close live chat' : unread ? `Open live chat, ${unread} new ${unread === 1 ? 'message' : 'messages'}` : 'Open live chat'}
      >
        {open ? '✕' : '💬'}
        {!open && <span className="chat-fab-label">Chat with us</span>}
        {unread > 0 && <span className="chat-badge" aria-hidden="true">{unreadLabel(unread)}</span>}
      </button>
    </div>
  )
}
