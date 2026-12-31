import { useMemo, useRef, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import { ChatInput, ChatMessages } from '../../components/ChatMessages.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { claimChat, closeChat, getAttachment, getMessages, getMyChats, getQueue, sendAttachment, sendMessage, USE_CHAT_MOCK } from '../../api/chat.js'
import CustomerInfo from '../../components/CustomerInfo.jsx'
import Loader from '../../components/Loader.jsx'
import { POLL_MS, lastMessageId, mergeMessages, timeAgo, waitingTime } from '../../lib/chat.js'
import { usePolling } from '../../hooks/usePolling.js'
import '../../components/Chat.css'

// Support agent screen (Jira DP-72): the queue of waiting chats, claiming a chat,
// and reading and answering the claimed chats. Lists and messages refresh every few seconds.
export default function AdminChats() {
  const { user } = useAuth()
  const toast = useToast()
  const who = useMemo(() => ({ user }), [user])

  const [queue, setQueue] = useState([])
  const [mine, setMine] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [messages, setMessages] = useState([])
  const [busyId, setBusyId] = useState(null)
  const current = useRef(null) // the chat on screen, so a late answer for another chat is ignored

  const loadLists = async () => {
    try {
      const [waiting, own] = await Promise.all([getQueue(who), getMyChats(who)])
      setQueue(waiting)
      setMine(own)
      setError('')
    } catch {
      setError('Chats could not be loaded. Trying again…')
    } finally {
      setLoaded(true)
    }
  }
  usePolling(loadLists, POLL_MS)

  const loadMessages = async () => {
    const id = selectedId
    const incoming = await getMessages(id, who, lastMessageId(messages))
    if (current.current === id) setMessages((list) => mergeMessages(list, incoming))
  }
  usePolling(loadMessages, POLL_MS, Boolean(selectedId))

  const select = (id) => {
    if (id === selectedId) return
    current.current = id
    setMessages([])
    setSelectedId(id)
  }

  const claim = async (id) => {
    setBusyId(id)
    try {
      const chat = await claimChat(id, who)
      toast.success(`You are now chatting with ${chat.customerName || 'a guest'}`)
      setMine((list) => [chat, ...list.filter((c) => c.id !== id)])
      setQueue((list) => list.filter((c) => c.id !== id))
      select(id)
    } catch (e) {
      toast.error(e.status === 409 ? 'Another agent has already taken this chat' : 'The chat could not be claimed')
    } finally {
      setBusyId(null)
      loadLists()
    }
  }

  const selected = mine.find((c) => c.id === selectedId)

  const send = async (body, file = null) => {
    try {
      const message = file ? await sendAttachment(selectedId, file, who, body) : await sendMessage(selectedId, body, who)
      setMessages((list) => mergeMessages(list, [message]))
    } catch (e) {
      toast.error(e.status === 409 ? 'This chat has ended' : e.status === 413 || e.status === 415 ? e.message : 'Your message could not be sent')
      throw e
    }
  }

  const close = async () => {
    if (!window.confirm('End this chat? The customer will not be able to write in it any more.')) return
    try {
      const chat = await closeChat(selectedId, who)
      setMine((list) => list.map((c) => (c.id === chat.id ? chat : c)))
      toast.info('Chat ended')
    } catch {
      toast.error('The chat could not be ended')
    }
  }

  const active = mine.filter((c) => c.status === 'active')
  const closed = mine.filter((c) => c.status === 'closed')
  const name = (c) => c.customerName || 'Guest'

  const chatButton = (c) => (
    <li key={c.id}>
      <button type="button" className={`agent-item${c.id === selectedId ? ' selected' : ''}`} onClick={() => select(c.id)}>
        <span className="agent-item-top"><strong>{name(c)}</strong><span className="agent-wait">#{c.id}</span></span>
        <span className="agent-preview">{c.firstMessage || 'No messages yet'}</span>
      </button>
    </li>
  )

  return (
    <>
      <PageHeader title="Live Chat" subtitle="Claim a waiting chat to answer the customer." />
      {error && <p className="chat-error" role="alert">{error}</p>}

      <div className={`agent-chat${selected ? ' has-selected with-info' : ''}`}>
        <div className="agent-lists">
          <section>
            <h2>Waiting <span className="agent-count">{queue.length}</span></h2>
            {!loaded ? <Loader inline size="sm" label="Loading chats…" /> : queue.length === 0 ? (
              <p className="muted">No one is waiting right now.</p>
            ) : (
              <ul className="agent-list">
                {queue.map((c) => (
                  <li key={c.id} className="agent-item">
                    <span className="agent-item-top">
                      <strong>{name(c)}</strong>
                      <span className="agent-wait" title={new Date(c.createdAt).toLocaleString()}>waiting {waitingTime(c.createdAt)}</span>
                    </span>
                    <span className="agent-preview">{c.firstMessage}</span>
                    <button type="button" className="btn btn-primary btn-sm" disabled={busyId === c.id} onClick={() => claim(c.id)}>
                      {busyId === c.id ? 'Claiming…' : 'Claim'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2>My chats <span className="agent-count">{active.length}</span></h2>
            {active.length === 0 ? <p className="muted">Claimed chats appear here.</p> : <ul className="agent-list">{active.map(chatButton)}</ul>}
          </section>

          {closed.length > 0 && (
            <section>
              <h2>Closed <span className="agent-count">{closed.length}</span></h2>
              <ul className="agent-list">{closed.map(chatButton)}</ul>
            </section>
          )}
        </div>

        <section className="agent-pane" aria-label="Selected chat">
          {selected ? (
            <>
              <div className="agent-pane-head">
                <button type="button" className="btn btn-outline btn-sm agent-back" onClick={() => { current.current = null; setSelectedId(null) }}>← Chats</button>
                <div>
                  <strong>{name(selected)}</strong>{' '}
                  <small className="muted">{selected.status === 'closed' ? '· ended' : `· started ${timeAgo(selected.createdAt)}`}</small>
                </div>
                {selected.status === 'active' && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={close}>End chat</button>
                )}
              </div>
              <ChatMessages messages={messages} me="agent" empty="Loading messages…"
                loadFile={(m) => getAttachment(m.conversationId, m.id, who)} />
              {selected.status === 'closed'
                ? <p className="chat-note">This chat has ended.</p>
                : <ChatInput onSend={send} onSendFile={USE_CHAT_MOCK ? undefined : (file, body) => send(body, file)} placeholder="Write a reply…" />}
            </>
          ) : (
            <p className="agent-placeholder">Choose a chat from the list, or claim a waiting one.</p>
          )}
        </section>
        {selected && <CustomerInfo conversationId={selected.id} />}
      </div>
    </>
  )
}
