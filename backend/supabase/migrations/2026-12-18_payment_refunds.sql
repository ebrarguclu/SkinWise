-- DP-82: refunds back to the card through the mock bank.
-- Run once in Supabase (SQL Editor). Safe to run again.
--
-- payments.refunded_amount: how much of this payment was given back to the card
--   (a cancelled order gives back all of it, returned products give back part of it).
-- payments.status: 'refunded' when all of it went back, 'partially_refunded' when some did.

alter table public.payments
  add column if not exists refunded_amount numeric(10, 2) not null default 0;

alter table public.payments drop constraint if exists payments_refunded_amount_check;
alter table public.payments
  add constraint payments_refunded_amount_check
  check (refunded_amount >= 0 and refunded_amount <= amount);

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status in ('approved', 'declined', 'partially_refunded', 'refunded'));
