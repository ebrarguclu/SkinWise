import { useEffect, useRef, useState } from 'react'
import { MAX_MESSAGE_LENGTH, messageTime, checkChatFile, fileSizeLabel, ACCEPTED_FILES } from '../lib/chat.js'
import './Chat.css'

// A file in a message (Madde 13). Images load at once; PDFs and videos load when clicked,
// because they can be large. loadFile(message) returns the file as a Blob.
function Attachment({ message, loadFile }) {
  const { attachment } = message
  const [url, setUrl] = useState(null)
  const [state, setState] = useState('idle') // idle | loading | error
  const urlRef = useRef(null)

  const load = async () => {
    if (urlRef.current) return urlRef.current
    setState('loading')
    try {
      const blob = await loadFile(message)
      urlRef.current = URL.createObjectURL(blob)
      setUrl(urlRef.current)
      setState('idle')
      return urlRef.current
    } catch {
      setState('error')
      return null
    }
  }

  useEffect(() => {
    if (attachment.kind === 'image' && loadFile) load()
    return () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id])

  const open = async () => {
    const link = await load()
    if (link && attachment.kind === 'file') window.open(link, '_blank', 'noopener')
  }

  if (attachment.kind === 'image' && url) {
    return <a href={url} target="_blank" rel="noopener noreferrer"><img className="chat-image" src={url} alt={attachment.name} /></a>
  }
  if (attachment.kind === 'video' && url) {
    return <video className="chat-video" src={url} controls aria-label={attachment.name} />
  }
  return (
    <button type="button" className="chat-file" onClick={open} disabled={!loadFile || state === 'loading'}>
      <span aria-hidden="true">{attachment.kind === 'video' ? '🎬' : attachment.kind === 'image' ? '🖼️' : '📄'}</span>
      <span className="chat-file-name">{attachment.name}</span>
      <small>{state === 'loading' ? 'Opening…' : state === 'error' ? 'Could not open' : fileSizeLabel(attachment.size)}</small>
    </button>
  )
}

// The message list shared by the customer chat window and the support agent screen.
// `me` is 'customer' or 'agent': my own messages are drawn on the right.
export function ChatMessages({ messages, me, empty, loadFile }) {
  const end = useRef(null)
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [messages.length])

  return (
    <div className="chat-messages" role="log" aria-live="polite" aria-label="Chat messages">
      {messages.length === 0 && empty && <p className="chat-empty">{empty}</p>}
      {messages.map((m) => (
        <div key={m.id} className={`chat-bubble ${m.senderRole === me ? 'mine' : 'theirs'}`}>
          {m.attachment && <Attachment message={m} loadFile={loadFile} />}
          {m.body && <span className="chat-text">{m.body}</span>}
          <time className="chat-time" dateTime={m.createdAt}>{messageTime(m.createdAt)}</time>
        </div>
      ))}
      <div ref={end} />
    </div>
  )
}

// Message box + Send button. onSend returns a promise; the text is kept if sending fails.
// With onSendFile a 📎 button lets the user attach a PDF, an image or a video (Madde 13).
export function ChatInput({ onSend, onSendFile, disabled, placeholder = 'Write a message…' }) {
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const [fileError, setFileError] = useState('')
  const [sending, setSending] = useState(false)
  const picker = useRef(null)

  const pick = (e) => {
    const chosen = e.target.files?.[0]
    e.target.value = '' // the same file can be chosen again
    if (!chosen) return
    const problem = checkChatFile(chosen)
    setFileError(problem)
    setFile(problem ? null : chosen)
  }

  const submit = async (e) => {
    e.preventDefault()
    const body = text.trim()
    if ((!body && !file) || sending) return
    setSending(true)
    try {
      if (file) await onSendFile(file, body)
      else await onSend(body)
      setText('')
      setFile(null)
    } catch { /* the caller shows the error */ } finally {
      setSending(false)
    }
  }

  return (
    <>
    {(file || fileError) && (
      <div className={`chat-attach-bar${fileError ? ' error' : ''}`}>
        {fileError || <>📎 {file.name} <small>({fileSizeLabel(file.size)})</small></>}
        <button type="button" className="chat-x small" onClick={() => { setFile(null); setFileError('') }} aria-label="Remove file">✕</button>
      </div>
    )}
    <form className="chat-input" onSubmit={submit}>
      {onSendFile && (
        <>
          <input ref={picker} type="file" accept={ACCEPTED_FILES} onChange={pick} hidden data-testid="chat-file" />
          <button type="button" className="chat-clip" onClick={() => picker.current?.click()} disabled={disabled || sending} aria-label="Attach a file" title="Attach a PDF, image or video">📎</button>
        </>
      )}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label="Message"
        maxLength={MAX_MESSAGE_LENGTH}
        disabled={disabled}
      />
      <button type="submit" className="btn btn-primary btn-sm" disabled={disabled || sending || (!text.trim() && !file)}>
        {sending && file ? 'Sending…' : 'Send'}
      </button>
    </form>
    </>
  )
}
