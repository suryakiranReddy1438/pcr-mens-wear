-- PCR Mens Wear: suppliers, purchase orders, goods receipts and weighted-average costing.
-- Apply after 0001_core_foundation.sql and 0002_owner_controlled_staff.sql in Development.

-- Defensive repetition makes this migration safe if 0002 was already applied.
drop trigger if exists on_auth_user_created_pcr on auth.users;
drop function if exists public.handle_new_auth_user();
alter table public.staff_profiles alter column role drop default;

alter table public.product_variants
  add column if not exists latest_purchase_cost numeric(12,2) not null default 0 check (latest_purchase_cost >= 0),
  add column if not exists weighted_average_cost numeric(12,2) not null default 0 check (weighted_average_cost >= 0);

-- Preserve the existing entered cost as the initial reference for both fields.
update public.product_variants
set latest_purchase_cost = purchase_cost,
    weighted_average_cost = purchase_cost
where latest_purchase_cost = 0 and weighted_average_cost = 0 and purchase_cost > 0;

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  contact_person text,
  phone text,
  email text,
  gstin text,
  address text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists idx_suppliers_gstin_unique
  on public.suppliers(gstin) where gstin is not null and trim(gstin) <> '';
create index if not exists idx_suppliers_name on public.suppliers(name);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_number text not null unique,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  order_date date not null default current_date,
  expected_date date,
  status text not null default 'draft' check (status in ('draft','ordered','partially_received','received','cancelled')),
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expected_date is null or expected_date >= order_date)
);
create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  ordered_quantity integer not null check (ordered_quantity > 0),
  received_quantity integer not null default 0 check (received_quantity >= 0 and received_quantity <= ordered_quantity),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  unique(purchase_order_id, variant_id)
);
create index if not exists idx_po_supplier_date on public.purchase_orders(supplier_id, order_date desc);
create index if not exists idx_po_items_variant on public.purchase_order_items(variant_id);

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
  supplier_invoice_number text,
  received_date date not null default current_date,
  status text not null default 'draft' check (status in ('draft','posted','cancelled')),
  notes text,
  received_by uuid references auth.users(id),
  posted_by uuid references auth.users(id),
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'posted' and posted_at is not null) or status <> 'posted')
);
create table if not exists public.goods_receipt_items (
  id uuid primary key default gen_random_uuid(),
  goods_receipt_id uuid not null references public.goods_receipts(id) on delete restrict,
  purchase_order_item_id uuid not null references public.purchase_order_items(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  accepted_quantity integer not null check (accepted_quantity > 0),
  quality public.stock_quality not null default 'sellable',
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  unique(goods_receipt_id, purchase_order_item_id)
);
create index if not exists idx_goods_receipts_po on public.goods_receipts(purchase_order_id, received_date desc);
create index if not exists idx_goods_receipt_items_receipt on public.goods_receipt_items(goods_receipt_id);

alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_items enable row level security;

drop policy if exists "active staff read suppliers" on public.suppliers;
create policy "active staff read suppliers" on public.suppliers for select to authenticated using (public.is_staff_active());
drop policy if exists "managers manage suppliers" on public.suppliers;
create policy "managers manage suppliers" on public.suppliers for all to authenticated using (public.is_owner_or_manager()) with check (public.is_owner_or_manager());

drop policy if exists "active staff read purchase orders" on public.purchase_orders;
create policy "active staff read purchase orders" on public.purchase_orders for select to authenticated using (public.is_staff_active());
drop policy if exists "managers manage purchase orders" on public.purchase_orders;
create policy "managers manage purchase orders" on public.purchase_orders for all to authenticated using (public.is_owner_or_manager()) with check (public.is_owner_or_manager());

drop policy if exists "active staff read purchase order items" on public.purchase_order_items;
create policy "active staff read purchase order items" on public.purchase_order_items for select to authenticated using (public.is_staff_active());
drop policy if exists "managers manage purchase order items" on public.purchase_order_items;
create policy "managers manage purchase order items" on public.purchase_order_items for all to authenticated using (public.is_owner_or_manager()) with check (public.is_owner_or_manager());

drop policy if exists "active staff read goods receipts" on public.goods_receipts;
create policy "active staff read goods receipts" on public.goods_receipts for select to authenticated using (public.is_staff_active());
drop policy if exists "stock roles create goods receipts" on public.goods_receipts;
create policy "stock roles create goods receipts" on public.goods_receipts for insert to authenticated
with check (public.current_staff_role() in ('owner','manager','stock') and received_by = auth.uid() and status = 'draft');
drop policy if exists "active staff read goods receipt items" on public.goods_receipt_items;
create policy "active staff read goods receipt items" on public.goods_receipt_items for select to authenticated using (public.is_staff_active());
drop policy if exists "stock roles create goods receipt items" on public.goods_receipt_items;
create policy "stock roles create goods receipt items" on public.goods_receipt_items for insert to authenticated
with check (public.current_staff_role() in ('owner','manager','stock'));

grant select, insert, update, delete on public.suppliers, public.purchase_orders, public.purchase_order_items to authenticated;
grant select, insert on public.goods_receipts, public.goods_receipt_items to authenticated;
grant select on public.suppliers, public.purchase_orders, public.purchase_order_items, public.goods_receipts, public.goods_receipt_items to authenticated;

create or replace function public.post_goods_receipt(p_receipt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt public.goods_receipts%rowtype;
  v_item record;
  v_current_qty integer;
  v_current_avg numeric(12,2);
  v_new_avg numeric(12,2);
  v_posted_count integer := 0;
  v_role public.staff_role;
  v_remaining integer;
begin
  select role into v_role
  from public.staff_profiles
  where user_id = auth.uid() and is_active = true;

  if v_role is null or v_role not in ('owner','manager','stock') then
    raise exception 'You do not have permission to post goods receipts.';
  end if;

  select * into v_receipt
  from public.goods_receipts
  where id = p_receipt_id
  for update;

  if not found then raise exception 'Goods receipt not found.'; end if;
  if v_receipt.status <> 'draft' then raise exception 'Only a draft goods receipt can be posted.'; end if;

  if not exists (select 1 from public.goods_receipt_items where goods_receipt_id = p_receipt_id) then
    raise exception 'Add at least one accepted receipt line before posting.';
  end if;

  for v_item in
    select gri.*, poi.purchase_order_id, poi.ordered_quantity, poi.received_quantity
    from public.goods_receipt_items gri
    join public.purchase_order_items poi on poi.id = gri.purchase_order_item_id
    where gri.goods_receipt_id = p_receipt_id
    order by gri.variant_id
  loop
    if v_item.purchase_order_id <> v_receipt.purchase_order_id then
      raise exception 'A receipt line does not belong to this purchase order.';
    end if;
    if not exists (
      select 1 from public.product_variants pv
      where pv.id = v_item.variant_id and pv.id = (
        select variant_id from public.purchase_order_items where id = v_item.purchase_order_item_id
      )
    ) then raise exception 'Receipt variant does not match the purchase order line.'; end if;

    perform 1 from public.product_variants where id = v_item.variant_id for update;

    select coalesce(sum(quantity_delta),0)::integer into v_current_qty
    from public.stock_movements
    where variant_id = v_item.variant_id and quality = 'sellable';

    select weighted_average_cost into v_current_avg
    from public.product_variants where id = v_item.variant_id;

    v_remaining := v_item.ordered_quantity - v_item.received_quantity;
    if v_item.accepted_quantity > v_remaining then
      raise exception 'Accepted quantity exceeds the remaining quantity on the purchase order for variant %.', v_item.variant_id;
    end if;

    if v_item.quality = 'sellable' then
      if v_current_qty < 0 then raise exception 'Cannot calculate weighted average while sellable stock is negative.'; end if;
      if v_current_qty + v_item.accepted_quantity > 0 then
        v_new_avg := round(((v_current_qty * coalesce(v_current_avg,0)) + (v_item.accepted_quantity * v_item.unit_cost)) / (v_current_qty + v_item.accepted_quantity), 2);
      else
        v_new_avg := v_item.unit_cost;
      end if;
      update public.product_variants
      set weighted_average_cost = v_new_avg,
          latest_purchase_cost = v_item.unit_cost,
          purchase_cost = v_item.unit_cost,
          updated_at = now()
      where id = v_item.variant_id;
    else
      update public.product_variants
      set latest_purchase_cost = v_item.unit_cost,
          purchase_cost = v_item.unit_cost,
          updated_at = now()
      where id = v_item.variant_id;
    end if;

    insert into public.stock_movements(
      variant_id, quantity_delta, quality, movement_type,
      reference_type, reference_id, unit_cost, notes, created_by
    ) values (
      v_item.variant_id, v_item.accepted_quantity, v_item.quality, 'goods_receipt',
      'goods_receipt', p_receipt_id, v_item.unit_cost,
      'Posted from goods receipt ' || v_receipt.receipt_number, auth.uid()
    );

    update public.purchase_order_items
    set received_quantity = received_quantity + v_item.accepted_quantity
    where id = v_item.purchase_order_item_id;

    v_posted_count := v_posted_count + 1;
  end loop;

  update public.goods_receipts
  set status = 'posted', posted_by = auth.uid(), posted_at = now()
  where id = p_receipt_id;

  update public.purchase_orders po
  set status = case
    when exists (
      select 1 from public.purchase_order_items poi
      where poi.purchase_order_id = po.id and poi.received_quantity < poi.ordered_quantity
    ) then 'partially_received'
    else 'received'
  end,
  updated_at = now()
  where po.id = v_receipt.purchase_order_id;

  return jsonb_build_object('receipt_id', p_receipt_id, 'posted_lines', v_posted_count, 'status', 'posted');
end;
$$;

revoke all on function public.post_goods_receipt(uuid) from public;
revoke execute on function public.post_goods_receipt(uuid) from authenticated;

-- Create and post a receipt in one transaction. The browser never writes stock movements.
create or replace function public.create_and_post_goods_receipt(
  p_purchase_order_id uuid,
  p_receipt_number text,
  p_supplier_invoice_number text,
  p_received_date date,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role;
  v_po public.purchase_orders%rowtype;
  v_receipt_id uuid;
  v_line jsonb;
  v_po_item public.purchase_order_items%rowtype;
  v_count integer := 0;
  v_post_result jsonb;
begin
  select role into v_role from public.staff_profiles
  where user_id = auth.uid() and is_active = true;
  if v_role is null or v_role not in ('owner','manager','stock') then
    raise exception 'You do not have permission to receive stock.';
  end if;

  select * into v_po from public.purchase_orders
  where id = p_purchase_order_id for update;
  if not found then raise exception 'Purchase order not found.'; end if;
  if v_po.status not in ('ordered','partially_received') then
    raise exception 'Only an ordered or partially received purchase order can receive stock.';
  end if;
  if p_receipt_number is null or length(trim(p_receipt_number)) = 0 then
    raise exception 'Receipt number is required.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one accepted item to this receipt.';
  end if;

  insert into public.goods_receipts(
    receipt_number, purchase_order_id, supplier_invoice_number,
    received_date, status, received_by
  ) values (
    trim(p_receipt_number), p_purchase_order_id,
    nullif(trim(coalesce(p_supplier_invoice_number,'')), ''),
    coalesce(p_received_date, current_date), 'draft', auth.uid()
  ) returning id into v_receipt_id;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    select * into v_po_item from public.purchase_order_items
    where id = (v_line->>'purchase_order_item_id')::uuid
      and purchase_order_id = p_purchase_order_id
    for update;
    if not found then raise exception 'A receipt line does not belong to this purchase order.'; end if;

    if coalesce((v_line->>'accepted_quantity')::integer,0) <= 0 then
      raise exception 'Accepted quantity must be greater than zero.';
    end if;
    if (v_line->>'accepted_quantity')::integer > (v_po_item.ordered_quantity - v_po_item.received_quantity) then
      raise exception 'Accepted quantity exceeds the remaining quantity for SKU line %.', v_po_item.id;
    end if;
    if coalesce(v_line->>'quality','sellable') not in ('sellable','inspection','damaged') then
      raise exception 'Invalid received stock quality.';
    end if;
    if coalesce((v_line->>'unit_cost')::numeric, -1) < 0 then
      raise exception 'Unit cost must be zero or greater.';
    end if;

    insert into public.goods_receipt_items(
      goods_receipt_id, purchase_order_item_id, variant_id,
      accepted_quantity, quality, unit_cost
    ) values (
      v_receipt_id, v_po_item.id, v_po_item.variant_id,
      (v_line->>'accepted_quantity')::integer,
      coalesce(v_line->>'quality','sellable')::public.stock_quality,
      (v_line->>'unit_cost')::numeric
    );
    v_count := v_count + 1;
  end loop;

  v_post_result := public.post_goods_receipt(v_receipt_id);
  return v_post_result || jsonb_build_object('receipt_number', trim(p_receipt_number));
end;
$$;

revoke all on function public.create_and_post_goods_receipt(uuid,text,text,date,jsonb) from public;
grant execute on function public.create_and_post_goods_receipt(uuid,text,text,date,jsonb) to authenticated;
revoke insert on public.goods_receipts, public.goods_receipt_items from authenticated;

-- Purchase order headers and received quantities are changed only by database functions.
create or replace function public.create_purchase_order(
  p_po_number text,
  p_supplier_id uuid,
  p_expected_date date,
  p_notes text,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role;
  v_po_id uuid;
  v_line jsonb;
  v_variant_id uuid;
  v_qty integer;
  v_cost numeric(12,2);
  v_line_count integer := 0;
begin
  select role into v_role from public.staff_profiles
  where user_id = auth.uid() and is_active = true;
  if v_role is null or v_role not in ('owner','manager') then
    raise exception 'Only the Owner or Manager can create purchase orders.';
  end if;
  if p_po_number is null or length(trim(p_po_number)) = 0 then
    raise exception 'Purchase order number is required.';
  end if;
  if not exists (select 1 from public.suppliers where id = p_supplier_id and is_active = true) then
    raise exception 'Select an active supplier.';
  end if;
  if p_expected_date is not null and p_expected_date < current_date then
    raise exception 'Expected delivery date cannot be earlier than the order date.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product variant to the purchase order.';
  end if;

  insert into public.purchase_orders(
    po_number, supplier_id, order_date, expected_date, status, notes, created_by
  ) values (
    trim(p_po_number), p_supplier_id, current_date, p_expected_date, 'ordered',
    nullif(trim(coalesce(p_notes,'')), ''), auth.uid()
  ) returning id into v_po_id;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    v_variant_id := (v_line->>'variant_id')::uuid;
    v_qty := (v_line->>'ordered_quantity')::integer;
    v_cost := (v_line->>'unit_cost')::numeric;
    if coalesce(v_qty,0) <= 0 then raise exception 'Order quantities must be positive whole numbers.'; end if;
    if v_cost is null or v_cost < 0 then raise exception 'Order unit costs must be zero or greater.'; end if;
    if not exists (
      select 1 from public.product_variants pv
      join public.products p on p.id = pv.product_id
      where pv.id = v_variant_id and pv.is_active = true and p.is_active = true
    ) then raise exception 'A selected product variant is inactive or no longer exists.'; end if;

    insert into public.purchase_order_items(
      purchase_order_id, variant_id, ordered_quantity, received_quantity, unit_cost
    ) values (v_po_id, v_variant_id, v_qty, 0, v_cost);
    v_line_count := v_line_count + 1;
  end loop;

  return jsonb_build_object('purchase_order_id', v_po_id, 'po_number', trim(p_po_number), 'lines', v_line_count, 'status', 'ordered');
end;
$$;

revoke all on function public.create_purchase_order(text,uuid,date,text,jsonb) from public;
grant execute on function public.create_purchase_order(text,uuid,date,text,jsonb) to authenticated;
revoke insert, update, delete on public.purchase_orders, public.purchase_order_items from authenticated;
grant select on public.purchase_orders, public.purchase_order_items to authenticated;
