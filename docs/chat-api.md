# Live chat API (proposal)

Requirement 13. The frontend for the customer chat window (DP-71) and the support agent screen (DP-72)
is built against this contract. Until the backend (DP-77, DP-78, DP-79) is merged, the frontend uses an
in-browser mock (`frontend/src/api/chatMock.js`) that follows the same rules.

**Backend team:** if you change a path or field, update this file and `frontend/src/api/chat.js` in the same PR.
To switch the frontend to the real backend, set `VITE_CHAT_MOCK=false` in `frontend/.env`.

## Who is calling

| Caller | How the request says it |
|---|---|
| Logged-in customer or support agent | `Authorization: Bearer <access token>` (as in the other endpoints) |
| Guest | `X-Guest-Token: <random id>`. The browser makes this id once and keeps it in localStorage. It is stored in `chat_conversations.guest_token`. |

## Objects

```jsonc
// Conversation
{
  "id": 12,
  "status": "waiting",                // waiting | active | closed
  "customerName": "Ayse Yilmaz",      // null for a guest
  "agentName": null,                  // set when an agent claims it
  "firstMessage": "Is this serum vegan?",   // first customer message, null if none yet
  "createdAt": "2026-12-04T10:00:00Z",
  "claimedAt": null,
  "closedAt": null
}

// Message (a row of chat_messages)
{
  "id": 57,
  "conversationId": 12,
  "senderRole": "customer",           // customer | agent
  "body": "Is this serum vegan?",
  "createdAt": "2026-12-04T10:00:05Z"
}
```

Never send back `guest_token`, `customer_id` or `agent_id`.

## Customer or guest

| Method and path | Body | Answer |
|---|---|---|
| `POST /chat/conversations` | `{}` | `201` Conversation (`waiting`). If the caller already has a waiting or active chat, that one is returned (`200`). |
| `GET /chat/conversations/:id` | | `200` Conversation |
| `GET /chat/conversations/:id/messages?after=<messageId>` | | `200` Message[] oldest first. With `after`, only newer messages (used for polling). |
| `POST /chat/conversations/:id/messages` | `{ "body": "text" }` | `201` Message |

## Support agent (role `support_agent`)

| Method and path | Answer |
|---|---|
| `GET /chat/queue` | `200` Conversation[]: `waiting` chats that have at least one message, oldest first |
| `GET /chat/conversations?scope=mine` | `200` Conversation[]: chats this agent claimed (active and closed), newest first |
| `POST /chat/conversations/:id/claim` | `200` Conversation (`active`). `409` if the chat is no longer waiting. |
| `POST /chat/conversations/:id/close` | `200` Conversation (`closed`) |

The agent also uses `GET …/messages` and `POST …/messages` above. Her messages are saved with `sender_role = 'agent'`.

## Rules

- A guest can only open the chat of her token, and a customer only her own chats. An agent can only open the chats she claimed. For any other chat, answer `404`, so the API does not reveal that the chat exists.
- Only a `waiting` chat can be claimed, so two agents can never both get it. In SQL: `update … set status = 'active', agent_id = … where id = … and status = 'waiting'`, and answer `409` if no row changed.
- A message must be 1–1000 characters after trimming (otherwise `400`). A `closed` chat takes no new messages (`409`).
- Agent endpoints need the `support_agent` role: `401` without login, `403` for other roles (`requireRole('support_agent')`).

## Real time

The screens ask for new messages every 2.5 seconds with `?after=<last message id>`. When DP-77 adds
Socket.IO or Supabase Realtime, only `usePolling` in the chat screens needs to change. The API above stays the same.

## Trying it with the mock

1. Open the store (any page) as a guest and send a message with the 💬 button.
2. In another tab of the **same browser**, log in as a user with the `support_agent` role and open `/admin/chats`.
   To give a test user that role, run this in the Supabase SQL editor:
   `update public.profiles set role = 'support_agent' where id = (select id from auth.users where email = '<test email>');`
3. Claim the chat and reply. The answer appears in the customer's tab within a few seconds.

The login is shared by all tabs of a browser, so do not refresh the guest tab after logging in as the agent:
after a refresh it would be logged in as the agent too. With the real backend this limit goes away,
because two different browsers can be used.

## Files (Madde 13)

A message can carry one file: a PDF, an image (PNG, JPG, GIF, WebP) or a video (MP4, MOV, WebM), at most 10 MB.
The type is checked from the file's first bytes. Files are kept in the private Supabase Storage bucket
`chat-attachments` and are only read through the backend, with the same access rules as the messages.

| Method and path | Body | Answer |
|---|---|---|
| `POST /chat/conversations/:id/attachments?name=<file name>&body=<optional text>` | the file itself, `Content-Type` = its type | `201` Message with `attachment` |
| `GET /chat/conversations/:id/messages/:messageId/attachment` | | `200` the file |

A Message with a file has `"attachment": { "name": "invoice.pdf", "type": "application/pdf", "size": 52344, "kind": "file" }`
(`kind` is `image`, `video` or `file`). The storage path is never sent.

## Customer details for the agent (Madde 13)

| Method and path | Answer |
|---|---|
| `GET /chat/conversations/:id/customer` (the agent who claimed the chat) | `{ guest: true }` for a guest, otherwise `{ guest: false, customer: { name, email, address, memberSince }, cart: [...], orders: [{ id, status, total, createdAt, deliveryAddress, items }], wishlist: [...] }` |

The tax ID and payment details are never sent.
