-- PCR Mens Wear: atomically convert a confirmed online order into a POS sale.
-- Apply to DEVELOPMENT only after migrations 0001-0013.
alter table public.online_orders
  add column if not exists pos_sale_id uuid unique references public.sales(id) on delete restrict;

create index if not exists idx_online_orders_pos_sale on public.online_orders(pos_sale_id);

create or replace function public.create_online_order_pos_sale(
  p_order_id uuid,
  p_payment_method text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role;
  v_order public.online_orders%rowtype;
  v_lines jsonb;
  v_invoice text;
  v_sale jsonb;
  v_sale_id uuid;
begin
  select role into v_role
  from public.staff_profiles
  where user_id = auth.uid() and is_active = true;

  if v_role is null or v_role not in ('owner','manager','sales') then
    raise exception 'You do not have permission to convert online orders into POS sales.';
  end if;

  if p_payment_method not in ('cash','physical_upi','card') then
    raise exception 'Select a valid payment method received by the store.';
  end if;

  select * into v_order
  from public.online_orders
  where id = p_order_id
  for update;

  if not found then raise exception 'Online order not found.'; end if;
  if v_order.status <> 'confirmed' then
    raise exception 'Only confirmed online orders can be converted into POS sales.';
  end if;
  if v_order.pos_sale_id is not null then
    raise exception 'This online order has already been converted into a POS sale.';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'variant_id', oi.variant_id,
      'quantity', oi.quantity,
      'unit_price', oi.unit_price
    ) order by oi.id
  )
  into v_lines
  from public.online_order_items oi
  where oi.order_id = p_order_id;

  if v_lines is null or jsonb_array_length(v_lines) = 0 then
    raise exception 'This online order has no sale items.';
  end if;

  if round((select coalesce(sum(oi.line_total),0) from public.online_order_items oi where oi.order_id=p_order_id),2)
     <> round(v_order.total_amount,2) then
    raise exception 'Online order item total does not match the order total. Please review this order.';
  end if;

  v_invoice := 'PCR-ONINV-' || to_char(clock_timestamp(),'YYMMDDHH24MISS') || '-' ||
               upper(substr(replace(gen_random_uuid()::text,'-',''),1,4));

  -- The existing POS RPC validates live stock, records payment, writes sale items,
  -- and deducts stock in the same database transaction. Any later failure rolls it all back.
  v_sale := public.create_pos_sale(
    v_invoice,
    v_order.customer_name,
    v_order.customer_mobile,
    0,
    v_lines,
    jsonb_build_array(jsonb_build_object(
      'method', p_payment_method,
      'amount', v_order.total_amount
    )),
    'Converted from online order ' || v_order.order_number
  );

  v_sale_id := (v_sale->>'sale_id')::uuid;

  update public.sales
  set channel = 'online'
  where id = v_sale_id;

  update public.online_orders
  set pos_sale_id = v_sale_id,
      updated_at = now(),
      status_updated_by = auth.uid()
  where id = p_order_id and pos_sale_id is null;

  if not found then
    raise exception 'Online order was converted concurrently. Please refresh and verify the order.';
  end if;

  return jsonb_build_object(
    'order_id', p_order_id,
    'sale_id', v_sale_id,
    'invoice_number', v_invoice,
    'total', v_order.total_amount,
    'status', 'completed'
  );
end;
$$;

revoke all on function public.create_online_order_pos_sale(uuid,text) from public, anon;
grant execute on function public.create_online_order_pos_sale(uuid,text) to authenticated;

-- Enforce forward-only order transitions at the database boundary.
create or replace function public.update_online_order_status(p_order_id uuid,p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role;
  v_current_status text;
  v_pos_sale_id uuid;
  v_allowed boolean := false;
begin
  select role into v_role
  from public.staff_profiles
  where user_id = auth.uid() and is_active = true;

  if v_role is null or v_role not in ('owner','manager','sales') then
    raise exception 'You do not have permission to update online orders.';
  end if;

  select status, pos_sale_id into v_current_status, v_pos_sale_id
  from public.online_orders
  where id = p_order_id
  for update;

  if not found then raise exception 'Order not found.'; end if;

  if v_pos_sale_id is not null and p_status = 'cancelled' then
    raise exception 'This order already has a POS invoice. Use the approved POS return/refund process instead of cancelling the online order.';
  end if;

  v_allowed := case v_current_status
    when 'new' then p_status in ('confirmed','cancelled')
    when 'confirmed' then p_status in ('packed','cancelled')
    when 'packed' then p_status in ('dispatched','cancelled')
    when 'dispatched' then p_status = 'delivered'
    else false
  end;

  if not v_allowed then
    raise exception 'Invalid order status transition: % to %. Delivered and Cancelled orders are final.',v_current_status,p_status;
  end if;

  update public.online_orders
  set status = p_status,
      updated_at = now(),
      status_updated_by = auth.uid()
  where id = p_order_id;

  return jsonb_build_object('order_id',p_order_id,'status',p_status);
end;
$$;

revoke all on function public.update_online_order_status(uuid,text) from public,anon;
grant execute on function public.update_online_order_status(uuid,text) to authenticated;
