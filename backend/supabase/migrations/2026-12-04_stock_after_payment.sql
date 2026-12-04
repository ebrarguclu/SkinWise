-- =====================================================================
-- Migration (Sprint 3, Safiye - Catalog & Search)
--   DP-41  Reduce the stock after a confirmed payment
--   DP-42  Stop two customers from buying the last item at the same time
--   DP-43  Calculate popularity from sales (cancelled orders do not count)
--
-- Run ONCE in Supabase > SQL Editor on the existing database.
-- It adds two functions and updates the product_catalog view.
-- No data is changed or deleted. schema.sql has the same code for a fresh setup.
-- =====================================================================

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

-- DP-43: popularity (sold_count) counts only orders that were not cancelled.
create or replace view public.product_catalog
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
  select oi.product_id, sum(oi.quantity) as sold_count
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status <> 'cancelled'
  group by oi.product_id
) s on s.product_id = p.id
where p.is_active;
