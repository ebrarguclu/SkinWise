-- =====================================================================
-- Migration (Jira DP-78, DP-79, Sprint 4): live chat.
-- Adds the time an agent claimed a chat, and an index to find a guest's chat.
--
-- Run ONCE in Supabase > SQL Editor on the existing database.
-- It only adds a column and two indexes; no data is changed or deleted.
-- schema.sql already contains the same changes for a fresh setup.
-- The backend reads these tables with the secret key and checks access in code
-- (src/lib/chatAccess.js), so no RLS policy is added for users.
-- =====================================================================

alter table public.chat_conversations add column if not exists claimed_at timestamptz;
create index if not exists chat_conversations_guest_token_idx on public.chat_conversations (guest_token);
create index if not exists chat_conversations_customer_id_idx on public.chat_conversations (customer_id);
