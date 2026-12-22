-- Add an explicit publication switch. Existing/test products remain private by default.
alter table public.products
  add column if not exists is_published boolean not null default false;

-- Replace the first catalogue function: never expose exact inventory quantities.
drop function if exists public.get_public_storefront_catalogue();

create function public.get_public_storefront_catalogue()
returns table (
  product_id uuid,
  product_name text,
  brand text,
  category_name text,
  description text,
  variant_id uuid,
  sku text,
  size text,
  colour text,
  selling_price numeric,
  in_stock boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.name,
    p.brand,
    c.name,
    p.description,
    v.id,
    v.sku,
    v.size,
    v.colour,
    v.selling_price,
    coalesce(stock.available_qty, 0) > 0
  from public.products p
  join public.product_variants v on v.product_id = p.id
  left join public.product_categories c on c.id = p.category_id
  left join lateral (
    select sum(sm.quantity_delta) as available_qty
    from public.stock_movements sm
    where sm.variant_id = v.id
      and sm.quality = 'sellable'::public.stock_quality
  ) stock on true
  where p.is_active = true
    and p.is_published = true
    and v.is_active = true
    and coalesce(stock.available_qty, 0) > 0
    and (c.id is null or c.is_active = true)
  order by p.name, v.size, v.colour;
$$;

revoke all on function public.get_public_storefront_catalogue() from public;
revoke all on function public.get_public_storefront_catalogue() from anon;
grant execute on function public.get_public_storefront_catalogue() to anon, authenticated;
