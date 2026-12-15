-- PCR Mens Wear: inventory visibility, quality transfers and owner-approved stock counts.
-- Apply after migrations 0001, 0002 and 0003 in Development.

create table if not exists public.inventory_transfers (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  from_quality public.stock_quality not null,
  to_quality public.stock_quality not null,
  quantity integer not null check (quantity > 0),
  reason text not null check (length(trim(reason)) > 0),
  performed_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (from_quality <> to_quality)
);
create index if not exists idx_inventory_transfers_variant_created
  on public.inventory_transfers(variant_id, created_at desc);

create table if not exists public.stock_adjustment_requests (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  quality public.stock_quality not null,
  system_quantity integer not null check (system_quantity >= 0),
  counted_quantity integer not null check (counted_quantity >= 0),
  difference integer not null,
  reason text not null check (length(trim(reason)) > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_by uuid not null references auth.users(id),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text,
  check (difference = counted_quantity - system_quantity),
  check ((status = 'pending' and reviewed_at is null and reviewed_by is null)
      or (status <> 'pending' and reviewed_at is not null and reviewed_by is not null))
);
create index if not exists idx_stock_adjustments_status_date
  on public.stock_adjustment_requests(status, requested_at desc);
create index if not exists idx_stock_adjustments_variant_date
  on public.stock_adjustment_requests(variant_id, requested_at desc);

alter table public.inventory_transfers enable row level security;
alter table public.stock_adjustment_requests enable row level security;

drop policy if exists "active staff read inventory transfers" on public.inventory_transfers;
create policy "active staff read inventory transfers" on public.inventory_transfers
  for select to authenticated using (public.is_staff_active());
drop policy if exists "active staff read stock adjustment requests" on public.stock_adjustment_requests;
create policy "active staff read stock adjustment requests" on public.stock_adjustment_requests
  for select to authenticated using (public.is_staff_active());

grant select on public.inventory_transfers, public.stock_adjustment_requests to authenticated;
revoke insert, update, delete on public.stock_movements from authenticated;
revoke insert, update, delete on public.inventory_transfers, public.stock_adjustment_requests from authenticated;

create or replace function public.transfer_stock_quality(
  p_variant_id uuid,
  p_from_quality public.stock_quality,
  p_to_quality public.stock_quality,
  p_quantity integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role;
  v_available integer;
  v_transfer_id uuid;
begin
  select role into v_role from public.staff_profiles
  where user_id = auth.uid() and is_active = true;
  if v_role is null or v_role not in ('owner','manager','stock') then
    raise exception 'You do not have permission to transfer stock quality.';
  end if;
  if p_variant_id is null or p_from_quality is null or p_to_quality is null
     or p_from_quality = p_to_quality then
    raise exception 'Choose a variant and two different stock quality statuses.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Transfer quantity must be a positive whole number.';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Enter a reason of at least 3 characters.';
  end if;

  perform 1 from public.product_variants where id = p_variant_id and is_active = true for update;
  if not found then raise exception 'Active product variant not found.'; end if;

  select coalesce(sum(quantity_delta),0)::integer into v_available
  from public.stock_movements
  where variant_id = p_variant_id and quality = p_from_quality;
  if v_available < p_quantity then
    raise exception 'Insufficient quantity in the selected source quality. Available: %.', v_available;
  end if;

  insert into public.inventory_transfers(
    variant_id, from_quality, to_quality, quantity, reason, performed_by
  ) values (
    p_variant_id, p_from_quality, p_to_quality, p_quantity, trim(p_reason), auth.uid()
  ) returning id into v_transfer_id;

  insert into public.stock_movements(
    variant_id, quantity_delta, quality, movement_type,
    reference_type, reference_id, notes, created_by
  ) values
    (p_variant_id, -p_quantity, p_from_quality, 'stock_adjustment',
     'inventory_transfer', v_transfer_id, trim(p_reason), auth.uid()),
    (p_variant_id, p_quantity, p_to_quality, 'stock_adjustment',
     'inventory_transfer', v_transfer_id, trim(p_reason), auth.uid());

  return jsonb_build_object('transfer_id', v_transfer_id, 'quantity', p_quantity, 'status', 'completed');
end;
$$;

create or replace function public.request_stock_adjustment(
  p_variant_id uuid,
  p_quality public.stock_quality,
  p_counted_quantity integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role;
  v_system_quantity integer;
  v_request_id uuid;
begin
  select role into v_role from public.staff_profiles
  where user_id = auth.uid() and is_active = true;
  if v_role is null or v_role not in ('owner','manager','stock') then
    raise exception 'You do not have permission to submit a stock count.';
  end if;
  if p_variant_id is null or p_quality is null then
    raise exception 'Choose a product variant and stock quality.';
  end if;
  if p_counted_quantity is null or p_counted_quantity < 0 then
    raise exception 'Counted quantity cannot be negative.';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Enter a reason of at least 3 characters.';
  end if;

  perform 1 from public.product_variants where id = p_variant_id and is_active = true for update;
  if not found then raise exception 'Active product variant not found.'; end if;

  select coalesce(sum(quantity_delta),0)::integer into v_system_quantity
  from public.stock_movements
  where variant_id = p_variant_id and quality = p_quality;
  if v_system_quantity < 0 then raise exception 'System stock is negative. Investigate the ledger before submitting a count.'; end if;
  if v_system_quantity = p_counted_quantity then
    raise exception 'Physical count matches system stock. No adjustment is required.';
  end if;

  insert into public.stock_adjustment_requests(
    variant_id, quality, system_quantity, counted_quantity, difference,
    reason, requested_by
  ) values (
    p_variant_id, p_quality, v_system_quantity, p_counted_quantity,
    p_counted_quantity - v_system_quantity, trim(p_reason), auth.uid()
  ) returning id into v_request_id;

  return jsonb_build_object('request_id', v_request_id, 'system_quantity', v_system_quantity,
    'counted_quantity', p_counted_quantity, 'difference', p_counted_quantity - v_system_quantity,
    'status', 'pending');
end;
$$;

create or replace function public.review_stock_adjustment(
  p_request_id uuid,
  p_decision text,
  p_review_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role;
  v_request public.stock_adjustment_requests%rowtype;
  v_current_quantity integer;
begin
  select role into v_role from public.staff_profiles
  where user_id = auth.uid() and is_active = true;
  if v_role is distinct from 'owner'::public.staff_role then
    raise exception 'Only the Owner can approve or reject stock-count adjustments.';
  end if;
  if p_decision is null or p_decision not in ('approve','reject') then
    raise exception 'Decision must be approve or reject.';
  end if;

  select * into v_request from public.stock_adjustment_requests
  where id = p_request_id for update;
  if not found then raise exception 'Stock adjustment request not found.'; end if;
  if v_request.status <> 'pending' then raise exception 'This request has already been reviewed.'; end if;

  if p_decision = 'approve' then
    perform 1 from public.product_variants where id = v_request.variant_id for update;
    select coalesce(sum(quantity_delta),0)::integer into v_current_quantity
    from public.stock_movements
    where variant_id = v_request.variant_id and quality = v_request.quality;

    if v_current_quantity <> v_request.system_quantity then
      raise exception 'Stock changed after the physical count was submitted. Current quantity is %, count again before approval.', v_current_quantity;
    end if;

    insert into public.stock_movements(
      variant_id, quantity_delta, quality, movement_type,
      reference_type, reference_id, notes, created_by
    ) values (
      v_request.variant_id, v_request.difference, v_request.quality, 'stock_adjustment',
      'stock_adjustment_request', v_request.id,
      'Owner-approved count adjustment: ' || v_request.reason, auth.uid()
    );
  end if;

  update public.stock_adjustment_requests
  set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
      reviewed_by = auth.uid(), reviewed_at = now(),
      review_note = nullif(trim(coalesce(p_review_note,'')), '')
  where id = p_request_id;

  return jsonb_build_object('request_id', p_request_id,
    'status', case when p_decision = 'approve' then 'approved' else 'rejected' end);
end;
$$;

revoke all on function public.transfer_stock_quality(uuid,public.stock_quality,public.stock_quality,integer,text) from public;
revoke all on function public.request_stock_adjustment(uuid,public.stock_quality,integer,text) from public;
revoke all on function public.review_stock_adjustment(uuid,text,text) from public;
grant execute on function public.transfer_stock_quality(uuid,public.stock_quality,public.stock_quality,integer,text) to authenticated;
grant execute on function public.request_stock_adjustment(uuid,public.stock_quality,integer,text) to authenticated;
grant execute on function public.review_stock_adjustment(uuid,text,text) to authenticated;
