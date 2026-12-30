-- =====================================================================
-- SkinWise veritabani semasi (Jira DP-14)
-- Tum tablolar bu TEK dosyadan olusturulur.
-- Calistirma: Supabase Dashboard > SQL Editor > dosyanin tamamini yapistir > Run
--
-- DIKKAT: Script bastan kurar. En bastaki DROP komutlari mevcut tablolari
-- ve icindeki verileri siler. Gelistirme asamasinda bilerek boyle;
-- canliya ciktiktan sonra degisiklikler ayri "migration" dosyalariyla yapilmali.
--
-- Diyagram: docs/er-diagram.md
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0) Temizlik: once view'lar, sonra bagimli tablolar
-- ---------------------------------------------------------------------
drop view  if exists public.product_catalog;
drop view  if exists public.delivery_list;
drop table if exists public.chat_messages      cascade;
drop table if exists public.payment_locks      cascade;
drop table if exists public.chat_conversations cascade;
drop table if exists public.refund_requests    cascade;
drop table if exists public.wishlist_items     cascade;
drop table if exists public.reviews            cascade;
drop table if exists public.invoices           cascade;
drop table if exists public.payments           cascade;
drop table if exists public.order_items        cascade;
drop table if exists public.orders             cascade;
drop table if exists public.cart_items         cascade;
drop table if exists public.products           cascade;
drop table if exists public.categories         cascade;
drop table if exists public.users              cascade;
drop trigger  if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
drop function if exists public.reserve_stock(jsonb);
drop function if exists public.release_stock(jsonb);
drop table if exists public.profiles           cascade;


-- ---------------------------------------------------------------------
-- 1) PROFILES - kullanici bilgileri (Madde 10, 14, 17)
--    Giris sistemi Supabase Auth: e-posta ve sifre auth.users tablosunda,
--    sifre Supabase tarafindan bcrypt ile hash'lenir. Biz sifre SAKLAMAYIZ.
--    profiles, auth.users ile ayni id'yi (uuid) kullanir. (Tasarim: Idil Isil, DP-13)
-- ---------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null default '',
  tax_id     text not null default '',
  address    text not null default '',
  role       text not null default 'customer'
             check (role in ('customer', 'sales_manager', 'product_manager', 'support_agent')),
  created_at timestamptz not null default now()
);

-- Yeni kullanici kayit olunca profil satiri otomatik olusur.
-- Kayit sirasinda gonderilen full_name, tax_id ve address bilgileri buraya yazilir.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, tax_id, address)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'tax_id', ''),
    coalesce(new.raw_user_meta_data ->> 'address', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Trigger fonksiyonu disaridan cagrilamasin. Rol bilerek metadata'dan okunmaz:
-- herkes 'customer' baslar, kayit istegiyle yonetici olunamaz.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Yonetici atamak icin SQL Editor'de:
-- update public.profiles set role = 'product_manager'
-- where id = (select id from auth.users where email = 'kisi@ornek.com');


-- ---------------------------------------------------------------------
-- 2) CATEGORIES - product manager ekler/siler (Madde 12)
-- ---------------------------------------------------------------------
create table public.categories (
  id         bigint generated always as identity primary key,
  name       text not null unique,          -- ekranda gorunen ad: "Serums"
  slug       text not null unique           -- URL'de kullanilan ad: "serum"
             check (slug ~ '^[a-z0-9-]+$'),
  icon       text not null default '🧴',
  created_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 3) PRODUCTS - Madde 9'daki zorunlu alanlar + SkinWise'a ozel alanlar
-- ---------------------------------------------------------------------
create table public.products (
  id              bigint generated always as identity primary key,
  category_id     bigint not null references public.categories (id) on delete restrict,
  name            text not null,
  brand           text not null,
  model           text not null,
  serial_number   text not null unique,
  description     text not null,
  price           numeric(10, 2) not null check (price >= 0),
  cost            numeric(10, 2) check (cost >= 0),   -- bos ise kar/zarar hesabinda fiyatin %50'si kullanilir (Madde 11)
  discount_rate   numeric(5, 2) not null default 0 check (discount_rate between 0 and 100),
  stock           integer not null default 0 check (stock >= 0),   -- eksiye dusemez (Madde 18)
  warranty_status text not null,
  distributor     text not null,
  skin_type       text,                     -- Dry, Oily, Sensitive ...
  badges          text[] not null default '{}',
  emoji           text not null default '🧴',
  image_url       text,
  is_active       boolean not null default true,      -- urun silinmez, pasif yapilir
  created_at      timestamptz not null default now()
);
create index products_category_id_idx on public.products (category_id);


-- ---------------------------------------------------------------------
-- 4) CART_ITEMS - GIRIS YAPMIS kullanicinin sepeti.
--    Misafir sepeti tarayicida (localStorage) durur; giriste buraya tasinir.
-- ---------------------------------------------------------------------
create table public.cart_items (
  user_id    uuid   not null references public.profiles (id) on delete cascade,
  product_id bigint not null references public.products (id) on delete cascade,
  quantity   integer not null check (quantity > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)         -- ayni urun iki satir olamaz, adet artar
);


-- ---------------------------------------------------------------------
-- 5) ORDERS + ORDER_ITEMS (Madde 3, 14)
-- ---------------------------------------------------------------------
create table public.orders (
  id               bigint generated always as identity primary key,
  user_id          uuid   not null references public.profiles (id) on delete restrict,
  status           text not null default 'processing'
                   check (status in ('processing', 'in_transit', 'delivered', 'cancelled')),
  total_amount     numeric(10, 2) not null check (total_amount >= 0),
  delivery_address text not null,           -- siparis anindaki adresin kopyasi
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index orders_user_id_idx    on public.orders (user_id);
create index orders_created_at_idx on public.orders (created_at);
create index orders_status_idx     on public.orders (status);

create table public.order_items (
  id         bigint generated always as identity primary key,
  order_id   bigint not null references public.orders (id) on delete cascade,
  product_id bigint not null references public.products (id) on delete restrict,
  quantity   integer not null check (quantity > 0),
  unit_price numeric(10, 2) not null check (unit_price >= 0)  -- SATIN ALMA ANINDAKI (indirimli) fiyat
);
create index order_items_order_id_idx   on public.order_items (order_id);
create index order_items_product_id_idx on public.order_items (product_id);


-- ---------------------------------------------------------------------
-- 6) PAYMENTS - mock banka sonucu. Kart numarasi SAKLANMAZ (Madde 15, 17)
-- ---------------------------------------------------------------------
create table public.payments (
  id         bigint generated always as identity primary key,
  order_id   bigint not null unique references public.orders (id) on delete cascade,
  amount     numeric(10, 2) not null check (amount >= 0),
  card_last4 text not null check (card_last4 ~ '^[0-9]{4}$'),
  card_hash  text not null,                 -- kart bilgisinin hash'i
  status     text not null check (status in ('approved', 'declined', 'partially_refunded', 'refunded')),
  -- money given back to the card by the mock bank (DP-82, migrations/2026-12-18_payment_refunds.sql)
  refunded_amount numeric(10, 2) not null default 0 check (refunded_amount >= 0 and refunded_amount <= amount),
  created_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 7) INVOICES - bir siparisin tek faturasi olur (Madde 4, 11)
-- ---------------------------------------------------------------------
create table public.invoices (
  id             bigint generated always as identity primary key,
  order_id       bigint not null unique references public.orders (id) on delete restrict,
  invoice_number text not null unique,
  total          numeric(10, 2) not null check (total >= 0),
  pdf_url        text,
  emailed_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index invoices_created_at_idx on public.invoices (created_at);  -- tarih araligi sorgulari icin


-- ---------------------------------------------------------------------
-- 8) REVIEWS - puan hemen gorunur, yorum onay bekler (Madde 5)
-- ---------------------------------------------------------------------
create table public.reviews (
  id             bigint generated always as identity primary key,
  user_id        uuid   not null references public.profiles (id) on delete cascade,
  product_id     bigint not null references public.products (id) on delete cascade,
  rating         integer not null check (rating between 1 and 5),
  comment        text,
  comment_status text not null default 'pending'
                 check (comment_status in ('pending', 'approved', 'rejected')),
  created_at     timestamptz not null default now(),
  unique (user_id, product_id)              -- bir kisi bir urune bir kez
);
create index reviews_product_id_idx on public.reviews (product_id);


-- ---------------------------------------------------------------------
-- 9) WISHLIST_ITEMS - indirim bildirimleri buradan bulunur (Madde 11)
-- ---------------------------------------------------------------------
create table public.wishlist_items (
  user_id    uuid   not null references public.profiles (id) on delete cascade,
  product_id bigint not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index wishlist_items_product_id_idx on public.wishlist_items (product_id);


-- ---------------------------------------------------------------------
-- 10) REFUND_REQUESTS - siparisin tek bir satiri iade edilir (Madde 16)
-- ---------------------------------------------------------------------
create table public.refund_requests (
  id            bigint generated always as identity primary key,
  order_item_id bigint not null references public.order_items (id) on delete restrict,
  user_id       uuid   not null references public.profiles (id) on delete restrict,
  quantity      integer not null check (quantity > 0),
  refund_amount numeric(10, 2) not null check (refund_amount >= 0),  -- unit_price x quantity
  reason        text,
  status        text not null default 'requested'
                check (status in ('requested', 'approved', 'rejected')),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create index refund_requests_order_item_id_idx on public.refund_requests (order_item_id);
create index refund_requests_user_id_idx on public.refund_requests (user_id);
create index refund_requests_status_idx  on public.refund_requests (status);


-- ---------------------------------------------------------------------
-- 11) CHAT - canli destek (Madde 13). Misafir de sohbet acabilir.
-- ---------------------------------------------------------------------
create table public.chat_conversations (
  id          bigint generated always as identity primary key,
  customer_id uuid references public.profiles (id) on delete set null,  -- bos = misafir
  agent_id    uuid references public.profiles (id) on delete set null,  -- bos = kuyrukta bekliyor
  guest_token text,                                                     -- misafiri tanimak icin
  status      text not null default 'waiting'
              check (status in ('waiting', 'active', 'closed')),
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,                                              -- temsilci sohbeti aldiginda (DP-78)
  closed_at   timestamptz,
  check (customer_id is not null or guest_token is not null)
);
create index chat_conversations_status_idx on public.chat_conversations (status);
create index chat_conversations_guest_token_idx on public.chat_conversations (guest_token);
create index chat_conversations_customer_id_idx on public.chat_conversations (customer_id);

create table public.chat_messages (
  id              bigint generated always as identity primary key,
  conversation_id bigint not null references public.chat_conversations (id) on delete cascade,
  sender_id       uuid references public.profiles (id) on delete set null,  -- bos = misafir
  sender_role     text not null check (sender_role in ('customer', 'agent')),
  body            text,
  attachment_url  text,                     -- path in the private "chat-attachments" bucket
  attachment_name text,
  attachment_type text,
  attachment_size integer check (attachment_size is null or attachment_size > 0),
  created_at      timestamptz not null default now(),
  check (body is not null or attachment_url is not null)  -- bos mesaj olmaz
);
create index chat_messages_conversation_id_idx on public.chat_messages (conversation_id);

-- Chat files are kept in a private bucket and read only through the backend (Madde 13)
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-attachments', 'chat-attachments', false, 10485760)
on conflict (id) do nothing;


-- ---------------------------------------------------------------------
-- 12) VIEW'LAR - veri kopyalanmaz, her seferinde tablolardan hesaplanir
-- ---------------------------------------------------------------------

-- Magazada gorunen urun listesi. Frontend'in bekledigi alan adlarini verir:
-- category = kategori slug'i, skin = cilt tipi, rating = yorumlardan ortalama,
-- sold_count = populerlik icin satilan adet.
create view public.product_catalog
with (security_invoker = true) as
select
  p.id,
  p.name,
  p.brand,
  c.slug                                         as category,
  c.name                                         as category_name,
  p.model,
  p.serial_number,
  p.description,
  p.price,
  p.discount_rate,
  round(p.price * (1 - p.discount_rate / 100), 2) as final_price,
  p.stock,
  p.warranty_status,
  p.distributor,
  p.skin_type                                    as skin,
  p.badges,
  p.emoji,
  p.image_url,
  coalesce(r.avg_rating, 0)                      as rating,
  coalesce(r.review_count, 0)                    as review_count,
  coalesce(s.sold_count, 0)                      as sold_count
from public.products p
join public.categories c on c.id = p.category_id
left join (
  select product_id, round(avg(rating), 1) as avg_rating, count(*) as review_count
  from public.reviews group by product_id
) r on r.product_id = p.id
left join (
  -- DP-43: iptal edilen siparisler populerlige sayilmaz
  select oi.product_id, sum(oi.quantity) as sold_count
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status <> 'cancelled'
  group by oi.product_id
) s on s.product_id = p.id
where p.is_active;

-- Product manager'in teslimat listesi (Madde 12): her siparis satiri bir teslimat
create view public.delivery_list
with (security_invoker = true) as
select
  oi.id                         as delivery_id,
  o.id                          as order_id,
  o.user_id                     as customer_id,
  oi.product_id,
  oi.quantity,
  oi.quantity * oi.unit_price   as total_price,
  o.delivery_address,
  o.status,
  (o.status = 'delivered')      as is_completed,
  o.created_at
from public.order_items oi
join public.orders o on o.id = oi.order_id;



-- ---------------------------------------------------------------------
-- 12b) STOK - odeme onaylaninca stok duser (DP-41), son urunu iki kisi alamaz (DP-42)
-- ---------------------------------------------------------------------
-- reserve_stock: takes [{ "product_id": 3, "quantity": 2 }, ...] and lowers the stock
-- of every product in ONE transaction.
-- - "stock >= quantity" is checked inside the same UPDATE that lowers the stock.
--   The UPDATE locks the product row, so when two customers buy the last item at the
--   same time, the second one waits, then sees stock 0 and gets OUT_OF_STOCK.
-- - If one product does not have enough stock, nothing is lowered at all.
-- - Products are handled in id order so two orders never wait for each other forever.
create or replace function public.reserve_stock(p_items jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  item record;
  left_in_stock integer;
begin
  for item in
    select (e ->> 'product_id')::bigint as product_id,
           sum((e ->> 'quantity')::integer) as quantity
    from jsonb_array_elements(p_items) as e
    group by 1
    order by 1
  loop
    if item.quantity is null or item.quantity <= 0 then
      raise exception 'INVALID_QUANTITY' using detail = item.product_id::text;
    end if;

    update public.products
       set stock = stock - item.quantity
     where id = item.product_id
       and is_active
       and stock >= item.quantity;

    if not found then
      select stock into left_in_stock
        from public.products
       where id = item.product_id and is_active;
      raise exception 'OUT_OF_STOCK'
        using detail = json_build_object('product_id', item.product_id,
                                         'available', coalesce(left_in_stock, 0))::text;
    end if;
  end loop;
end;
$$;

-- release_stock: gives the stock back (used when the bank declines the card
-- or the order cannot be saved after the stock was reserved).
create or replace function public.release_stock(p_items jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.products p
     set stock = p.stock + x.quantity
    from (
      select (e ->> 'product_id')::bigint as product_id,
             sum((e ->> 'quantity')::integer) as quantity
      from jsonb_array_elements(p_items) as e
      group by 1
    ) x
   where p.id = x.product_id
     and x.quantity > 0;
end;
$$;

-- Only the backend (secret key) may call them; customers cannot change stock.
revoke execute on function public.reserve_stock(jsonb) from public, anon, authenticated;
revoke execute on function public.release_stock(jsonb) from public, anon, authenticated;
grant  execute on function public.reserve_stock(jsonb) to service_role;
grant  execute on function public.release_stock(jsonb) to service_role;


-- ---------------------------------------------------------------------
-- PAYMENT_LOCKS - pay only once (Madde 18). Bir musteri ayni anda tek odeme yapabilir.
--   Odeme baslarken satir eklenir, bitince silinir. user_id primary key oldugu icin
--   iki sekmeden gelen ikinci odeme eklenemez (23505) ve 409 alir.
--   2 dakikadan eski satir yarim kalmis sayilir ve backend tarafindan temizlenir.
-- ---------------------------------------------------------------------
create table public.payment_locks (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 13) GUVENLIK (RLS) - tum tablolarda acik.
--     Herkese acik olan tek sey katalog: kategoriler ve aktif urunler.
--     Giris yapan kullanici sadece kendi profilini okuyabilir.
--     Geri kalan her sey sadece backend (secret key) uzerinden erisilir.
-- ---------------------------------------------------------------------
alter table public.profiles           enable row level security;
alter table public.categories         enable row level security;
alter table public.products           enable row level security;
alter table public.cart_items         enable row level security;
alter table public.orders             enable row level security;
alter table public.order_items        enable row level security;
alter table public.payments           enable row level security;
alter table public.invoices           enable row level security;
alter table public.reviews            enable row level security;
alter table public.wishlist_items     enable row level security;
alter table public.refund_requests    enable row level security;
alter table public.chat_conversations enable row level security;
alter table public.chat_messages      enable row level security;
alter table public.payment_locks      enable row level security;

-- Kullanici sadece kendi profilini okuyabilir, hicbir satiri degistiremez.
-- Boylece kimse kendi rolunu yukseltemez.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

create policy "Users can read their own profile"
  on public.profiles for select to authenticated using ((select auth.uid()) = id);

create policy "Categories are readable by everyone"
  on public.categories for select to anon, authenticated using (true);

create policy "Active products are readable by everyone"
  on public.products for select to anon, authenticated using (is_active);

-- Sepet: giris yapan kullanici sadece KENDI sepet satirlarini okuyup degistirebilir
-- (Sprint 2, DP-14). /cart API'si sorgulari kullanicinin kimligiyle calistirir.
create policy "Users can read their own cart"
  on public.cart_items for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can add to their own cart"
  on public.cart_items for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can change their own cart"
  on public.cart_items for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can remove from their own cart"
  on public.cart_items for delete to authenticated
  using ((select auth.uid()) = user_id);


-- ---------------------------------------------------------------------
-- 14) BASLANGIC VERISI
-- ---------------------------------------------------------------------
insert into public.categories (name, slug, icon) values
  ('Cleansers',    'cleanser',    '🫧'),
  ('Moisturizers', 'moisturizer', '💧'),
  ('Serums',       'serum',       '✨'),
  ('Sunscreens',   'sunscreen',   '☀️'),
  ('Masks',        'mask',        '🌿'),
  ('Toners',       'toner',       '🌸');

-- Kategori id'si slug'dan bulunur; boylece id numaralarina bagimli olmayiz
insert into public.products
  (category_id, name, brand, model, serial_number, description, price, stock,
   warranty_status, distributor, skin_type, badges, emoji)
select c.id, v.name, v.brand, v.model, v.serial_number, v.description, v.price, v.stock,
       v.warranty_status, v.distributor, v.skin_type, v.badges, v.emoji
from (values
  (1, 'cleanser',    'Gentle Foam Cleanser',        'SkinWise Lab', 'GFC-150',  'SW-CL-0001',
   'A soft foaming cleanser that removes make-up and dirt without drying the skin.',
   12.99, 24, 'No warranty, 30-day satisfaction guarantee', 'SkinWise Distribution Ltd.', 'Sensitive', array['Vegan', 'Fragrance-free'], '🫧'),
  (2, 'moisturizer', 'Hyaluron Barrier Cream',      'Dermia',       'HBC-50',   'SW-MO-0001',
   'A rich cream with hyaluronic acid and ceramides that keeps dry skin hydrated all day.',
   19.99, 12, 'No warranty, 30-day satisfaction guarantee', 'Dermia Cosmetics Inc.', 'Dry', array['Fragrance-free'], '💧'),
  (3, 'serum',       'Niacinamide 10% Serum',       'PureLab',      'NS10-30',  'SW-SE-0001',
   'A lightweight serum with 10% niacinamide that helps reduce oil and visible pores.',
   17.99, 5, 'No warranty, 30-day satisfaction guarantee', 'PureLab Europe GmbH', 'Combination', array['Vegan'], '✨'),
  (4, 'sunscreen',   'Daily SPF 50 Fluid',          'Sunly',        'SPF50-F',  'SW-SU-0001',
   'A non-greasy SPF 50 fluid for daily use that leaves no white cast.',
   15.99, 40, 'No warranty, 30-day satisfaction guarantee', 'Sunly Skincare Co.', 'Oily', array['Lightweight'], '☀️'),
  (5, 'mask',        'Clay Detox Mask',             'Verde',        'CDM-100',  'SW-MA-0001',
   'A kaolin clay mask that cleans pores and absorbs extra oil in 10 minutes.',
   9.99, 0, 'No warranty, 30-day satisfaction guarantee', 'Verde Naturals Ltd.', 'Oily', array['Vegan'], '🌿'),
  (6, 'toner',       'Rose Calming Toner',          'Petal',        'RCT-200',  'SW-TO-0001',
   'An alcohol-free rose water toner that calms redness and prepares the skin for serum.',
   11.49, 18, 'No warranty, 30-day satisfaction guarantee', 'Petal Beauty Inc.', 'Sensitive', array['Alcohol-free'], '🌸'),
  (7, 'serum',       'Vitamin C Brightening Serum', 'PureLab',      'VCS-30',   'SW-SE-0002',
   'A vitamin C serum that brightens dull skin and helps fade dark spots.',
   21.99, 9, 'No warranty, 30-day satisfaction guarantee', 'PureLab Europe GmbH', 'Normal', array['Dark-spot care'], '🍊'),
  (8, 'moisturizer', 'Ceramide Night Cream',        'Dermia',       'CNC-50',   'SW-MO-0002',
   'A nourishing night cream with ceramides that repairs the skin barrier while you sleep.',
   23.99, 7, 'No warranty, 30-day satisfaction guarantee', 'Dermia Cosmetics Inc.', 'Dry', array['Fragrance-free', 'Vegan'], '🌙')
) as v (sort_order, category_slug, name, brand, model, serial_number, description, price, stock,
        warranty_status, distributor, skin_type, badges, emoji)
join public.categories c on c.slug = v.category_slug
order by v.sort_order;
