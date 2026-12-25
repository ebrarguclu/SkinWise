// @vitest-environment jsdom
// The customer chat window (DP-71), drawn in a fake browser with the in-browser chat mock.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

const auth = vi.hoisted(() => ({ value: { user: null, loading: false } }))
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth.value }))

import ChatWidget from './ChatWidget.jsx'
import { claimChat, sendMessage } from '../api/chat.js'

const agent = { user: { id: 'a1', name: 'Mert', role: 'support_agent' } }

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  auth.value = { user: null, loading: false }
})
afterEach(cleanup)

async function sendAs(text) {
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: text } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })) })
}

describe('ChatWidget', () => {
  test('a guest sees the chat button; clicking it opens the window', () => {
    render(<ChatWidget />)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open live chat' }))
    expect(screen.getByRole('dialog', { name: /live chat/i })).toBeTruthy()
    expect(screen.getByLabelText('Message')).toBeTruthy()
    expect(screen.getByRole('log')).toBeTruthy()
  })

  test('sending a message starts a chat that waits for an agent', async () => {
    render(<ChatWidget />)
    fireEvent.click(screen.getByRole('button', { name: 'Open live chat' }))
    await sendAs('Is this serum vegan?')
    expect(screen.getByText('Is this serum vegan?')).toBeTruthy()
    expect(screen.getByText('Waiting for an agent…')).toBeTruthy()
    expect(screen.getByLabelText('Message').value).toBe('')
  })

  test('the agent\'s answer appears without refreshing the page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<ChatWidget />)
      fireEvent.click(screen.getByRole('button', { name: 'Open live chat' }))
      await sendAs('Hello')
      const { id } = JSON.parse(localStorage.getItem('sw_chat_conversation'))
      await claimChat(id, agent)
      await sendMessage(id, 'Hi! How can I help?', agent)
      await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
      expect(screen.getByText('Hi! How can I help?')).toBeTruthy()
      expect(screen.getByText('Mert is here to help')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  test('a closed chat shows a badge for new agent messages, cleared when it opens (Sprint 5)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<ChatWidget />)
      fireEvent.click(screen.getByRole('button', { name: 'Open live chat' }))
      await sendAs('Hello')
      fireEvent.click(screen.getByRole('button', { name: 'Close chat window' }))
      const { id } = JSON.parse(localStorage.getItem('sw_chat_conversation'))
      await claimChat(id, agent)
      await sendMessage(id, 'Hi!', agent)
      await sendMessage(id, 'How can I help?', agent)
      await act(async () => { await vi.advanceTimersByTimeAsync(11000) })
      expect(screen.getByRole('button', { name: 'Open live chat, 2 new messages' })).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: /Open live chat/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Close chat window' }))
      expect(screen.getByRole('button', { name: 'Open live chat' })).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  test('is hidden for staff, who use the agent screen', () => {
    auth.value = { user: { id: 'a1', name: 'Mert', role: 'support_agent' }, loading: false }
    render(<ChatWidget />)
    expect(screen.queryByRole('button', { name: 'Open live chat' })).toBeNull()
  })
})
