-- =====================================================================
-- Remaining requirements (Madde 11, 12, 13, 14, 16).
-- Run once in Supabase Dashboard > SQL Editor on the existing project.
-- Safe to run twice: every step checks first. No data is deleted.
-- =====================================================================

-- Madde 13: chat attachments (PDF, images, videos).
-- chat_messages.attachment_url already exists: it now holds the path of the file
-- in the private "chat-attachments" bucket (never a public link).
alter table public.chat_messages add column if not exists attachment_name text;
alter table public.chat_messages add column if not exists attachment_type text;
alter table public.chat_messages add column if not exists attachment_size integer
  check (attachment_size is null or attachment_size > 0);

-- Private bucket: files are read only through the backend, which checks who may open the chat.
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-attachments', 'chat-attachments', false, 10485760)
on conflict (id) do nothing;

-- Madde 16: refund requests of a user and the sales manager's queue are read often.
create index if not exists refund_requests_user_id_idx on public.refund_requests (user_id);
create index if not exists refund_requests_status_idx  on public.refund_requests (status);

-- Madde 11: revenue reports read orders by date (index already exists) and order items by order.
create index if not exists orders_status_idx on public.orders (status);
