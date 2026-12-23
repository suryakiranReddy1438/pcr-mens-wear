-- PCR product photography: one image per colour/design, shared by all sizes.
alter table public.product_variants
  add column if not exists image_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = true, file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Public can view PCR product images" on storage.objects;
create policy "Public can view PCR product images"
on storage.objects for select to public
using (bucket_id = 'product-images');

drop policy if exists "Managers upload PCR product images" on storage.objects;
create policy "Managers upload PCR product images"
on storage.objects for insert to authenticated
with check (bucket_id = 'product-images' and public.is_owner_or_manager());

drop policy if exists "Managers update PCR product images" on storage.objects;
create policy "Managers update PCR product images"
on storage.objects for update to authenticated
using (bucket_id = 'product-images' and public.is_owner_or_manager())
with check (bucket_id = 'product-images' and public.is_owner_or_manager());

drop policy if exists "Managers delete PCR product images" on storage.objects;
create policy "Managers delete PCR product images"
on storage.objects for delete to authenticated
using (bucket_id = 'product-images' and public.is_owner_or_manager());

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
  in_stock boolean,
  image_url text
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.name, p.brand, c.name, p.description,
         v.id, v.sku, v.size, v.colour, v.selling_price,
         coalesce(stock.available_qty, 0) > 0,
         v.image_url
  from public.products p
  join public.product_variants v on v.product_id = p.id
  left join public.product_categories c on c.id = p.category_id
  left join lateral (
    select sum(sm.quantity_delta) as available_qty
    from public.stock_movements sm
    where sm.variant_id = v.id and sm.quality = 'sellable'::public.stock_quality
  ) stock on true
  where p.is_active = true and p.is_published = true and v.is_active = true
    and (c.id is null or c.is_active = true)
  order by p.name, v.colour, v.size;
$$;
revoke all on function public.get_public_storefront_catalogue() from public, anon;
grant execute on function public.get_public_storefront_catalogue() to anon, authenticated;
