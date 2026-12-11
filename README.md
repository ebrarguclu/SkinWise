# SkinWise 🧴

A skincare e-commerce web app that personalises shopping to each user's skin.

	⁠CS 308 Software Engineering group project · Sabancı University · Fall 2026–27
	⁠🚧 In development (Sprint 3 of the progress demo plan).

## About

Choosing skincare online is hard: product lists are long, labels are confusing, and buying something that doesn't suit your skin is a common and costly mistake. SkinWise aims to make this easier by matching products to each user's skin.

When users sign up, they take a short skin quiz about their skin type, sensitivity and main concerns (such as acne, dryness or dark spots). SkinWise then uses this profile across the whole store:

•⁠  ⁠*Personalised badges:* product pages show labels like "suits your skin" or "caution for sensitive skin"
•⁠  ⁠*Smart filters:* browse by skin type, concern, ingredient or labels like vegan and fragrance-free
•⁠  ⁠*Reviews by skin type:* read reviews only from people with the same skin type
•⁠  ⁠*Picked for you:* product recommendations on the home page based on your profile

On top of this, SkinWise covers the full online shopping experience: product catalog and search, cart, checkout, invoices, order tracking, ratings and comments, wishlist and refund requests. Product managers and sales managers will have their own panels to manage stock, approve reviews, set prices and discounts, and track revenue.

## Technologies we plan to use

•⁠  ⁠React
•⁠  ⁠Node.js
•⁠  ⁠Supabase

## Running locally

You need Node.js 18 or newer.

### Quick start (one command)

Run these from the project folder (the one with this README):

```bash
npm run setup   # installs the packages of backend and frontend, creates the .env files if missing
npm run dev     # starts the API (http://localhost:5001) and the site (http://localhost:5173) together
npm test        # runs the backend and frontend tests
```

Run `npm run setup` again after you pull new changes, in case someone added a package.
`npm run setup` never changes an existing `.env`. In a new `backend/.env`, fill in the Supabase values as described below.
Both servers stop when you close the terminal; run `npm run dev` again to start them.

The steps below do the same thing one part at a time.

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env
```

Fill in `backend/.env` from Supabase Dashboard > Project Settings > API Keys:

- `SUPABASE_URL`: the project URL
- `SUPABASE_KEY`: the **secret key** (`sb_secret_...`), not the publishable key

With the publishable key the catalog still loads, but orders, cart and reviews fail, because those tables are only reachable from the backend. The server prints a warning at start-up if the key is wrong. Never commit `.env` or share the secret key outside the team.

```bash
npm run dev     # starts the API on http://localhost:5001
npm test        # runs the unit tests
```

### 2. Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev     # opens the site on http://localhost:5173
npm test        # runs the unit tests
```

### 3. Database

The tables, security rules and sample data are in `backend/supabase/schema.sql`, and the 50 products are in `backend/supabase/seed_products.sql`. Run them in the Supabase SQL Editor only when setting up a new Supabase project.

On the existing team project, run the files in `backend/supabase/migrations/` that were added after it was set up, oldest first. `2026-12-11_remaining_requirements.sql` adds the chat file columns and the private `chat-attachments` storage bucket; without it the live chat cannot load messages.

## Live chat (real time)

Customers and guests can chat with a support agent (requirement 13). The REST API is under `/chat`
and follows `docs/chat-api.md` (added with the chat screens, PR #31).

**Real-time technology: Socket.IO.** It runs on the same port as the API (`http://localhost:5001`).
We chose it over Supabase Realtime because guests have no Supabase login, and all chat access rules
are already checked in the backend, so the same rules protect both the API and the live updates.

How a screen uses it (`socket.io-client`):

```js
const socket = io(API_URL, { auth: user ? { token: accessToken } : { guestToken } })
socket.emit('chat:join', conversationId, (answer) => { /* { ok: true } or { ok: false, error } */ })
socket.on('chat:message', (message) => { /* same shape as GET .../messages */ })
socket.on('chat:conversation', (conversation) => { /* claimed or closed */ })
socket.on('chat:queue-changed', () => { /* agents only: reload GET /chat/queue */ })
```

A socket can only join chats its user may open (same rules as the API). Messages are still saved
and sent with the REST API; Socket.IO only pushes them to the other browser.

Run `backend/supabase/migrations/2026-12-04_chat_claimed_at.sql` once in the Supabase SQL Editor before using the chat.

## Team

-Ebrar Güçlü
-Sibel Çelen
-Safiye Narman
-Mehlika Doğan
-İdil Sunar
-İdil Işıl Yıldırım
