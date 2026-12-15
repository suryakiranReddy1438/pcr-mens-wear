-- PCR Mens Wear: customer returns and exchange tracking. Development only; apply after 0005.
create table public.customer_returns (
 id uuid primary key default gen_random_uuid(),
 return_number text not null unique,
 original_sale_id uuid not null references public.sales(id) on delete restrict,
 return_type text not null check (return_type in ('refund','exchange')),
 refund_amount numeric(12,2) not null default 0 check (refund_amount >= 0),
 exchange_credit_amount numeric(12,2) not null default 0 check (exchange_credit_amount >= 0),
 replacement_sale_id uuid unique references public.sales(id) on delete restrict,
 status text not null check (status in ('completed','exchange_pending','exchange_linked')),
 processed_by uuid not null references auth.users(id),
 processed_at timestamptz not null default now(),
 notes text,
 check ((return_type='refund' and exchange_credit_amount=0 and replacement_sale_id is null and status='completed')
     or (return_type='exchange' and refund_amount=0
       and ((replacement_sale_id is null and status='exchange_pending') or (replacement_sale_id is not null and status='exchange_linked'))))
);
create table public.customer_return_items (
 id uuid primary key default gen_random_uuid(),
 return_id uuid not null references public.customer_returns(id) on delete restrict,
 sale_item_id uuid not null references public.sale_items(id) on delete restrict,
 variant_id uuid not null references public.product_variants(id) on delete restrict,
 quantity integer not null check (quantity>0),
 unit_refund_value numeric(12,2) not null check (unit_refund_value>=0),
 total_refund_value numeric(12,2) not null check (total_refund_value>=0),
 created_at timestamptz not null default now(),
 unique(return_id,sale_item_id)
);
create table public.customer_return_payments (
 id uuid primary key default gen_random_uuid(),
 return_id uuid not null references public.customer_returns(id) on delete restrict,
 method text not null check (method in ('cash','physical_upi','card')),
 amount numeric(12,2) not null check (amount>0),
 reference_number text,
 refunded_by uuid not null references auth.users(id),
 refunded_at timestamptz not null default now()
);
create index idx_customer_returns_sale on public.customer_returns(original_sale_id,processed_at desc);
create index idx_customer_return_items_sale_item on public.customer_return_items(sale_item_id);
create index idx_customer_return_payments_return on public.customer_return_payments(return_id);

alter table public.customer_returns enable row level security;
alter table public.customer_return_items enable row level security;
alter table public.customer_return_payments enable row level security;
create policy "active staff read customer returns" on public.customer_returns for select to authenticated using(public.is_staff_active());
create policy "active staff read customer return items" on public.customer_return_items for select to authenticated using(public.is_staff_active());
create policy "active staff read customer return payments" on public.customer_return_payments for select to authenticated using(public.is_staff_active());
revoke all on public.customer_returns,public.customer_return_items,public.customer_return_payments from anon,authenticated;
grant select on public.customer_returns,public.customer_return_items,public.customer_return_payments to authenticated;

create or replace function public.create_customer_return(
 p_return_number text,p_sale_id uuid,p_return_type text,p_lines jsonb,
 p_refund_method text default null,p_refund_reference text default null,p_notes text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_role public.staff_role; v_sale public.sales%rowtype; v_item public.sale_items%rowtype;
 v_line jsonb; v_return_id uuid:=gen_random_uuid(); v_qty integer;
 v_returned integer; v_remaining integer; v_prior_value numeric(12,2);
 v_net_value numeric(12,2); v_remaining_value numeric(12,2); v_line_value numeric(12,2);
 v_total numeric(12,2):=0; v_count integer:=0;
begin
 select role into v_role from public.staff_profiles where user_id=auth.uid() and is_active=true;
 if v_role is null or v_role not in ('owner','manager','sales') then raise exception 'You cannot process customer returns.'; end if;
 if p_return_number is null or length(trim(p_return_number))<3 then raise exception 'Enter a valid return number.'; end if;
 if p_return_type not in ('refund','exchange') then raise exception 'Choose refund or exchange.'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Select at least one item.'; end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x group by x->>'sale_item_id' having count(*)>1) then raise exception 'Duplicate sale item in return.'; end if;
 select * into v_sale from public.sales where id=p_sale_id for update;
 if not found then raise exception 'Original invoice not found.'; end if;
 if v_sale.status='cancelled' then raise exception 'Cancelled invoices cannot be returned.'; end if;

 insert into public.customer_returns(id,return_number,original_sale_id,return_type,status,processed_by,notes)
 values(v_return_id,trim(p_return_number),p_sale_id,p_return_type,
   case when p_return_type='exchange' then 'exchange_pending' else 'completed' end,
   auth.uid(),nullif(trim(coalesce(p_notes,'')),''));

 for v_line in select value from jsonb_array_elements(p_lines) order by (value->>'sale_item_id') loop
   select * into v_item from public.sale_items
   where id=(v_line->>'sale_item_id')::uuid and sale_id=p_sale_id for update;
   if not found then raise exception 'Selected item is not part of the original invoice.'; end if;
   v_qty:=(v_line->>'quantity')::integer;
   if v_qty is null or v_qty<=0 then raise exception 'Return quantity must be positive.'; end if;
   perform 1 from public.product_variants where id=v_item.variant_id for update;
   select coalesce(sum(quantity),0)::integer,coalesce(sum(total_refund_value),0)::numeric(12,2)
   into v_returned,v_prior_value from public.customer_return_items where sale_item_id=v_item.id;
   v_remaining:=v_item.quantity-v_returned;
   if v_qty>v_remaining then raise exception 'Return quantity exceeds remaining quantity for SKU % (remaining %).',v_item.sku_snapshot,v_remaining; end if;
   v_net_value:=case when v_sale.subtotal>0 then round(v_item.line_total*v_sale.total_amount/v_sale.subtotal,2) else 0 end;
   v_remaining_value:=greatest(0,v_net_value-v_prior_value);
   v_line_value:=case when v_qty=v_remaining then v_remaining_value else least(v_remaining_value,round(v_net_value*v_qty/v_item.quantity,2)) end;
   insert into public.customer_return_items(return_id,sale_item_id,variant_id,quantity,unit_refund_value,total_refund_value)
   values(v_return_id,v_item.id,v_item.variant_id,v_qty,round(v_line_value/v_qty,2),v_line_value);
   -- All returned stock enters Inspection, never Sellable.
   insert into public.stock_movements(variant_id,quantity_delta,quality,movement_type,reference_type,reference_id,unit_cost,notes,created_by)
   values(v_item.variant_id,v_qty,'inspection','customer_return','customer_return',v_return_id,v_item.unit_cost,
     'Customer return '||trim(p_return_number)||' - inspection required',auth.uid());
   v_total:=v_total+v_line_value; v_count:=v_count+1;
 end loop;

 if p_return_type='refund' then
   if v_total>0 and (p_refund_method is null or p_refund_method not in ('cash','physical_upi','card')) then raise exception 'Choose a valid refund method.'; end if;
   update public.customer_returns set refund_amount=v_total where id=v_return_id;
   if v_total>0 then
     insert into public.customer_return_payments(return_id,method,amount,reference_number,refunded_by)
     values(v_return_id,p_refund_method,v_total,nullif(trim(coalesce(p_refund_reference,'')),''),auth.uid());
   end if;
 else
   update public.customer_returns set exchange_credit_amount=v_total where id=v_return_id;
 end if;

 update public.sales s set status=case when not exists(
   select 1 from public.sale_items si where si.sale_id=s.id and si.quantity>(
     select coalesce(sum(ri.quantity),0) from public.customer_return_items ri where ri.sale_item_id=si.id))
   then 'returned' else 'partially_returned' end where s.id=p_sale_id;

 return jsonb_build_object('return_id',v_return_id,'return_number',trim(p_return_number),
   'return_type',p_return_type,'returned_lines',v_count,
   'refund_amount',case when p_return_type='refund' then v_total else 0 end,
   'exchange_credit_amount',case when p_return_type='exchange' then v_total else 0 end,
   'stock_quality','inspection','status',case when p_return_type='exchange' then 'exchange_pending' else 'completed' end);
end; $$;

create or replace function public.link_exchange_replacement_sale(p_return_id uuid,p_replacement_sale_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_role public.staff_role; v_return public.customer_returns%rowtype; v_sale public.sales%rowtype;
begin
 select role into v_role from public.staff_profiles where user_id=auth.uid() and is_active=true;
 if v_role is null or v_role not in ('owner','manager','sales') then raise exception 'You cannot link an exchange invoice.'; end if;
 select * into v_return from public.customer_returns where id=p_return_id for update;
 if not found or v_return.return_type<>'exchange' or v_return.status<>'exchange_pending' then raise exception 'Only an unlinked exchange can be linked.'; end if;
 select * into v_sale from public.sales where id=p_replacement_sale_id;
 if not found or v_sale.id=v_return.original_sale_id or v_sale.status<>'completed' or v_sale.channel<>'in_store' then
   raise exception 'Choose a different completed in-store replacement invoice.';
 end if;
 update public.customer_returns set replacement_sale_id=p_replacement_sale_id,status='exchange_linked' where id=p_return_id;
 return jsonb_build_object('return_id',p_return_id,'replacement_sale_id',p_replacement_sale_id,
   'exchange_credit_amount',v_return.exchange_credit_amount,'status','exchange_linked');
end; $$;

revoke all on function public.create_customer_return(text,uuid,text,jsonb,text,text,text) from public,anon;
grant execute on function public.create_customer_return(text,uuid,text,jsonb,text,text,text) to authenticated;
revoke all on function public.link_exchange_replacement_sale(uuid,uuid) from public,anon;
grant execute on function public.link_exchange_replacement_sale(uuid,uuid) to authenticated;
