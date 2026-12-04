import { useEffect, useRef, useState } from 'react'
import { MAX_MESSAGE_LENGTH, messageTime } from '../lib/chat.js'
import './Chat.css'

// The message list shared by the customer chat window and the support agent screen.
// `me` is 'customer' or 'agent': my own messages are drawn on the right.
export function ChatMessages({ messages, me, empty }) {
  const end = useRef(null)
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [messages.length])

  return (
    <div className="chat-messages" role="log" aria-live="polite" aria-label="Chat messages">
      {messages.length === 0 && empty && <p className="chat-empty">{empty}</p>}
      {messages.map((m) => (
        <div key={m.id} className={`chat-bubble ${m.senderRole === me ? 'mine' : 'theirs'}`}>
          <span className="chat-text">{m.body}</span>
          <time className="chat-time" dateTime={m.createdAt}>{messageTime(m.createdAt)}</time>
        </div>
      ))}
      <div ref={end} />
    </div>
  )
}

// Message box + Send button. onSend returns a promise; the text is kept if sending fails.
export function ChatInput({ onSend, disabled, placeholder = 'Write a message…' }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      await onSend(body)
      setText('')
    } catch { /* the caller shows the error */ } finally {
      setSending(false)
    }
  }

  return (
    <form className="chat-input" onSubmit={submit}>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label="Message"
        maxLength={MAX_MESSAGE_LENGTH}
        disabled={disabled}
      />
      <button type="submit" className="btn btn-primary btn-sm" disabled={disabled || sending || !text.trim()}>
        Send
      </button>
    </form>
  )
}
