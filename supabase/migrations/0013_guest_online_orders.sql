-- PCR Mens Wear guest online orders. Apply to DEVELOPMENT only.
-- Orders are separate from POS sales. Placing an order does not deduct or reserve stock.
create table if not exists public.online_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_name text not null check(length(trim(customer_name)) between 2 and 100),
  customer_mobile text not null check(customer_mobile ~ '^[0-9+() -]{10,20}$'),
  delivery_address text not null check(length(trim(delivery_address)) between 10 and 600),
  delivery_landmark text,
  subtotal numeric(12,2) not null check(subtotal >= 0),
  total_amount numeric(12,2) not null check(total_amount = subtotal),
  status text not null default 'new' check(status in ('new','confirmed','packed','dispatched','delivered','cancelled')),
  customer_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status_updated_by uuid references auth.users(id)
);
create table if not exists public.online_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.online_orders(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  sku_snapshot text not null,
  product_name_snapshot text not null,
  size_snapshot text,
  colour_snapshot text,
  quantity integer not null check(quantity > 0),
  unit_price numeric(12,2) not null check(unit_price >= 0),
  line_total numeric(12,2) not null check(line_total = quantity * unit_price)
);
create index if not exists idx_online_orders_created on public.online_orders(created_at desc);
create index if not exists idx_online_order_items_order on public.online_order_items(order_id);
alter table public.online_orders enable row level security;
alter table public.online_order_items enable row level security;
drop policy if exists "active staff read online orders" on public.online_orders;
create policy "active staff read online orders" on public.online_orders for select to authenticated using(public.is_staff_active());
drop policy if exists "active staff read online order items" on public.online_order_items;
create policy "active staff read online order items" on public.online_order_items for select to authenticated using(public.is_staff_active());
revoke all on public.online_orders, public.online_order_items from anon, authenticated;
grant select on public.online_orders, public.online_order_items to authenticated;

create or replace function public.place_guest_online_order(
  p_customer_name text, p_customer_mobile text, p_delivery_address text,
  p_delivery_landmark text, p_customer_note text, p_lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_line jsonb; v_variant public.product_variants%rowtype;
  v_product public.products%rowtype; v_qty integer; v_available integer;
  v_subtotal numeric(12,2):=0; v_order_id uuid; v_order_number text;
begin
  if p_customer_name is null or length(trim(p_customer_name)) not between 2 and 100 then raise exception 'Enter your name (2–100 characters).'; end if;
  if p_customer_mobile is null or trim(p_customer_mobile) !~ '^[0-9+() -]{10,20}$' or length(regexp_replace(p_customer_mobile,'[^0-9]','','g')) not between 10 and 13 then raise exception 'Enter a valid mobile number.'; end if;
  if p_delivery_address is null or length(trim(p_delivery_address)) not between 10 and 600 then raise exception 'Enter a complete delivery address.'; end if;
  if p_delivery_landmark is not null and length(p_delivery_landmark)>160 then raise exception 'Landmark is too long.'; end if;
  if p_customer_note is not null and length(p_customer_note)>500 then raise exception 'Order note is too long.'; end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 or jsonb_array_length(p_lines)>30 then raise exception 'Your cart is empty or has too many different items.'; end if;
  if exists(select 1 from jsonb_array_elements(p_lines) x group by x->>'variant_id' having count(*)>1) then raise exception 'Duplicate cart item detected. Please refresh your cart.'; end if;
  for v_line in select value from jsonb_array_elements(p_lines) order by value->>'variant_id' loop
    if coalesce(v_line->>'variant_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'A cart item is invalid. Please refresh your cart.'; end if;
    select * into v_variant from public.product_variants where id=(v_line->>'variant_id')::uuid and is_active=true for update;
    if not found then raise exception 'A selected item is no longer available. Please refresh your cart.'; end if;
    select * into v_product from public.products where id=v_variant.product_id and is_active=true and is_published=true;
    if not found then raise exception 'A selected item is no longer available online.'; end if;
    v_qty:=(v_line->>'quantity')::integer;
    if v_qty is null or v_qty<1 or v_qty>20 then raise exception 'Each item quantity must be between 1 and 20.'; end if;
    select coalesce(sum(quantity_delta),0)::integer into v_available from public.stock_movements where variant_id=v_variant.id and quality='sellable';
    if v_available<v_qty then raise exception 'Insufficient stock for % (% available). Please update your cart.',v_variant.sku,v_available; end if;
    v_subtotal:=v_subtotal+(v_qty*v_variant.selling_price);
  end loop;
  v_order_number:='PCR-ON-'||to_char(clock_timestamp(),'YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.online_orders(order_number,customer_name,customer_mobile,delivery_address,delivery_landmark,subtotal,total_amount,customer_note)
  values(v_order_number,trim(p_customer_name),trim(p_customer_mobile),trim(p_delivery_address),nullif(trim(coalesce(p_delivery_landmark,'')),''),v_subtotal,v_subtotal,nullif(trim(coalesce(p_customer_note,'')),'') )
  returning id into v_order_id;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    select * into v_variant from public.product_variants where id=(v_line->>'variant_id')::uuid;
    select * into v_product from public.products where id=v_variant.product_id;
    v_qty:=(v_line->>'quantity')::integer;
    insert into public.online_order_items(order_id,variant_id,sku_snapshot,product_name_snapshot,size_snapshot,colour_snapshot,quantity,unit_price,line_total)
    values(v_order_id,v_variant.id,v_variant.sku,v_product.name,v_variant.size,v_variant.colour,v_qty,v_variant.selling_price,v_qty*v_variant.selling_price);
  end loop;
  return jsonb_build_object('order_id',v_order_id,'order_number',v_order_number,'subtotal',v_subtotal,'total',v_subtotal,'status','new');
end; $$;
revoke all on function public.place_guest_online_order(text,text,text,text,text,jsonb) from public;
grant execute on function public.place_guest_online_order(text,text,text,text,text,jsonb) to anon, authenticated;

create or replace function public.update_online_order_status(p_order_id uuid,p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role public.staff_role;
begin
  select role into v_role from public.staff_profiles where user_id=auth.uid() and is_active=true;
  if v_role is null or v_role not in ('owner','manager','sales') then raise exception 'You do not have permission to update online orders.'; end if;
  if p_status not in ('confirmed','packed','dispatched','delivered','cancelled') then raise exception 'Invalid online order status.'; end if;
  update public.online_orders set status=p_status,updated_at=now(),status_updated_by=auth.uid()
  where id=p_order_id and status<>'cancelled';
  if not found then raise exception 'Order not found or already cancelled.'; end if;
  return jsonb_build_object('order_id',p_order_id,'status',p_status);
end; $$;
revoke all on function public.update_online_order_status(uuid,text) from public,anon;
grant execute on function public.update_online_order_status(uuid,text) to authenticated;
