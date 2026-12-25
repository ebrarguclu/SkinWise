-- Pay only once (Madde 18): one payment per customer at a time.
-- Run once in Supabase (SQL Editor). Safe to run again.
--
-- The backend adds a row when a payment starts and deletes it when the payment ends.
-- user_id is the primary key, so a second payment from another tab cannot add its row
-- (error 23505) and gets 409. A row older than 2 minutes is treated as left behind by
-- a crash and is cleared by the backend.
-- RLS is on with no policies: only the backend (secret key) can use this table.

create table if not exists public.payment_locks (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.payment_locks enable row level security;
