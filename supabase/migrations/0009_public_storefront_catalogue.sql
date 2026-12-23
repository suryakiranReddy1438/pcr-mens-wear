-- Public storefront catalogue: expose active products and sellable availability only.
-- Do not expose supplier costs, internal notes, or raw stock movement records.
create or replace function public.get_public_storefront_catalogue()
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
  available_qty bigint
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
    coalesce(stock.available_qty, 0)::bigint
  from public.products p
  join public.product_variants v on v.product_id = p.id
  left join public.product_categories c on c.id = p.category_id
  left join lateral (
    select sum(sm.quantity_delta) as available_qty
    from public.stock_movements sm
    where sm.variant_id = v.id
      and sm.quality = 'sellable'
  ) stock on true
  where p.is_active = true
    and v.is_active = true
    and coalesce(stock.available_qty, 0) > 0
    and (c.id is null or c.is_active = true)
  order by p.name, v.size, v.colour;
$$;

revoke all on function public.get_public_storefront_catalogue() from public;
revoke all on function public.get_public_storefront_catalogue() from anon;
grant execute on function public.get_public_storefront_catalogue() to anon, authenticated;
