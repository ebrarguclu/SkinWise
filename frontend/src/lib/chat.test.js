// Live chat rules (DP-71, DP-72). The mock follows the contract in docs/chat-api.md,
// so these tests also describe what the real backend must do.
import { beforeEach, describe, expect, test } from 'vitest'
import { createChatMock } from '../api/chatMock.js'
import {
  MAX_MESSAGE_LENGTH, chatStatusText, countUnread, getGuestToken, lastMessageId, mergeMessages, timeAgo, unreadLabel, waitingTime,
} from './chat.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

const guest = { user: null, guestToken: 'guest-a' }
const otherGuest = { user: null, guestToken: 'guest-b' }
const customer = { user: { id: 'u1', name: 'Ayse Yilmaz', role: 'customer' } }
const agent = { user: { id: 'a1', name: 'Mert', role: 'support_agent' } }
const agent2 = { user: { id: 'a2', name: 'Zeynep', role: 'support_agent' } }

let chat
beforeEach(() => {
  chat = createChatMock({ storage: memoryStorage(), now: () => new Date('2026-12-04T10:00:00Z') })
})

describe('starting a chat', () => {
  test('a guest starts a waiting chat', async () => {
    const c = await chat.startChat(guest)
    expect(c).toMatchObject({ status: 'waiting', customerName: null, agentName: null })
    expect(c).not.toHaveProperty('guestToken') // the token is never sent back
  })

  test('a customer starts a chat with her name', async () => {
    expect(await chat.startChat(customer)).toMatchObject({ status: 'waiting', customerName: 'Ayse Yilmaz' })
  })

  test('starting again returns the same open chat', async () => {
    const a = await chat.startChat(guest)
    const b = await chat.startChat(guest)
    expect(b.id).toBe(a.id)
  })

  test('a guest without a token and an agent cannot start a chat', async () => {
    await expect(chat.startChat({ user: null })).rejects.toMatchObject({ status: 400 })
    await expect(chat.startChat(agent)).rejects.toMatchObject({ status: 403 })
  })
})

describe('messages', () => {
  test('are saved in order with sender and time, and "after" returns only newer ones', async () => {
    const c = await chat.startChat(guest)
    const m1 = await chat.sendMessage(c.id, '  Hello  ', guest)
    const m2 = await chat.sendMessage(c.id, 'Is the serum vegan?', guest)
    expect(m1).toMatchObject({ body: 'Hello', senderRole: 'customer', createdAt: '2026-12-04T10:00:00.000Z' })
    expect((await chat.getMessages(c.id, guest)).map((m) => m.body)).toEqual(['Hello', 'Is the serum vegan?'])
    expect(await chat.getMessages(c.id, guest, m1.id)).toEqual([m2])
  })

  test('empty and too long messages are refused', async () => {
    const c = await chat.startChat(guest)
    await expect(chat.sendMessage(c.id, '   ', guest)).rejects.toMatchObject({ status: 400 })
    await expect(chat.sendMessage(c.id, 'x'.repeat(MAX_MESSAGE_LENGTH + 1), guest)).rejects.toMatchObject({ status: 400 })
  })

  test('a guest cannot read or write another guest\'s chat', async () => {
    const c = await chat.startChat(guest)
    await expect(chat.getMessages(c.id, otherGuest)).rejects.toMatchObject({ status: 404 })
    await expect(chat.sendMessage(c.id, 'hi', otherGuest)).rejects.toMatchObject({ status: 404 })
    await expect(chat.getConversation(c.id, customer)).rejects.toMatchObject({ status: 404 })
  })
})

describe('support agent', () => {
  async function waitingChat(who = guest, text = 'Hello') {
    const c = await chat.startChat(who)
    await chat.sendMessage(c.id, text, who)
    return c
  }

  test('sees waiting chats with the first message; empty chats are left out', async () => {
    await chat.startChat(otherGuest) // no message yet
    const c = await waitingChat(customer, 'Where is my order?')
    const queue = await chat.getQueue(agent)
    expect(queue).toHaveLength(1)
    expect(queue[0]).toMatchObject({ id: c.id, customerName: 'Ayse Yilmaz', firstMessage: 'Where is my order?' })
  })

  test('claiming a chat removes it from the queue and makes it hers', async () => {
    const c = await waitingChat()
    const claimed = await chat.claimChat(c.id, agent)
    expect(claimed).toMatchObject({ status: 'active', agentName: 'Mert' })
    expect(await chat.getQueue(agent2)).toEqual([])
    expect((await chat.getMyChats(agent)).map((x) => x.id)).toEqual([c.id])
    expect(await chat.getMyChats(agent2)).toEqual([])
  })

  test('two agents cannot claim the same chat', async () => {
    const c = await waitingChat()
    const results = await Promise.allSettled([chat.claimChat(c.id, agent), chat.claimChat(c.id, agent2)])
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((r) => r.status === 'rejected').reason.status).toBe(409)
  })

  test('reads and answers only the chats she claimed', async () => {
    const c = await waitingChat()
    await expect(chat.getMessages(c.id, agent)).rejects.toMatchObject({ status: 404 })
    await chat.claimChat(c.id, agent)
    const reply = await chat.sendMessage(c.id, 'Hi, how can I help?', agent)
    expect(reply.senderRole).toBe('agent')
    expect((await chat.getMessages(c.id, guest)).map((m) => m.senderRole)).toEqual(['customer', 'agent'])
    await expect(chat.getMessages(c.id, agent2)).rejects.toMatchObject({ status: 404 })
  })

  test('a closed chat takes no new messages; the customer can then start a new one', async () => {
    const c = await waitingChat()
    await chat.claimChat(c.id, agent)
    expect(await chat.closeChat(c.id, agent)).toMatchObject({ status: 'closed' })
    await expect(chat.sendMessage(c.id, 'one more thing', guest)).rejects.toMatchObject({ status: 409 })
    const next = await chat.startChat(guest)
    expect(next.id).not.toBe(c.id)
  })

  test('customers cannot use the agent calls', async () => {
    await expect(chat.getQueue(customer)).rejects.toMatchObject({ status: 403 })
    await expect(chat.getQueue(guest)).rejects.toMatchObject({ status: 401 })
    const c = await waitingChat()
    await expect(chat.claimChat(c.id, customer)).rejects.toMatchObject({ status: 403 })
  })
})

describe('chat helpers', () => {
  const now = new Date('2026-12-04T12:00:00Z')

  test('waitingTime and timeAgo', () => {
    expect(waitingTime('2026-12-04T11:59:30Z', now)).toBe('just now')
    expect(waitingTime('2026-12-04T11:56:00Z', now)).toBe('4 min')
    expect(waitingTime('2026-12-04T10:55:00Z', now)).toBe('1 h 5 min')
    expect(waitingTime('2026-12-04T10:00:00Z', now)).toBe('2 h')
    expect(timeAgo('2026-12-04T11:56:00Z', now)).toBe('4 min ago')
    expect(timeAgo('2026-12-04T12:00:00Z', now)).toBe('just now')
  })

  test('chatStatusText', () => {
    expect(chatStatusText(null)).toMatch(/few minutes/)
    expect(chatStatusText({ status: 'waiting' })).toBe('Waiting for an agent…')
    expect(chatStatusText({ status: 'active', agentName: 'Mert' })).toBe('Mert is here to help')
    expect(chatStatusText({ status: 'closed' })).toBe('This chat has ended')
  })

  test('mergeMessages adds new messages once, in order', () => {
    const list = [{ id: 1 }, { id: 3 }]
    expect(mergeMessages(list, [{ id: 3 }, { id: 2 }, { id: 5 }]).map((m) => m.id)).toEqual([1, 2, 3, 5])
    expect(lastMessageId([])).toBe(0)
    expect(lastMessageId([{ id: 1 }, { id: 7 }])).toBe(7)
  })

  test('getGuestToken keeps the same token in this browser', () => {
    const storage = memoryStorage()
    const token = getGuestToken(storage)
    expect(token).toBeTruthy()
    expect(getGuestToken(storage)).toBe(token)
  })
})

// Unread badge on the chat button (Sprint 5)
describe('countUnread and unreadLabel', () => {
  const msgs = [
    { id: 1, senderRole: 'customer' },
    { id: 2, senderRole: 'agent' },
    { id: 3, senderRole: 'agent' },
    { id: 4, senderRole: 'customer' },
  ]

  test('counts only agent messages after the last one seen', () => {
    expect(countUnread(msgs, 0)).toBe(2)
    expect(countUnread(msgs, 2)).toBe(1)
    expect(countUnread(msgs, 4)).toBe(0)
  })

  test("the customer's own messages never count", () => {
    expect(countUnread([{ id: 9, senderRole: 'customer' }], 0)).toBe(0)
    expect(countUnread([], 0)).toBe(0)
  })

  test('the label stays short', () => {
    expect(unreadLabel(1)).toBe('1')
    expect(unreadLabel(9)).toBe('9')
    expect(unreadLabel(12)).toBe('9+')
  })
})
