-- PCR Mens Wear: in-store POS sales and payment recording. Apply after 0004 in Development.
create table if not exists public.sales (
 id uuid primary key default gen_random_uuid(),
 invoice_number text not null unique,
 channel text not null default 'in_store' check(channel in ('in_store','online')),
 customer_name text,
 customer_mobile text,
 subtotal numeric(12,2) not null check(subtotal>=0),
 discount_amount numeric(12,2) not null default 0 check(discount_amount>=0),
 total_amount numeric(12,2) not null check(total_amount>=0),
 status text not null default 'completed' check(status in ('completed','cancelled','partially_returned','returned')),
 sold_by uuid not null references auth.users(id),
 sold_at timestamptz not null default now(),
 notes text,
 check(discount_amount<=subtotal),
 check(total_amount=subtotal-discount_amount)
);
create table if not exists public.sale_items(
 id uuid primary key default gen_random_uuid(),
 sale_id uuid not null references public.sales(id) on delete restrict,
 variant_id uuid not null references public.product_variants(id) on delete restrict,
 sku_snapshot text not null,
 product_name_snapshot text not null,
 size_snapshot text,
 colour_snapshot text,
 quantity integer not null check(quantity>0),
 unit_price numeric(12,2) not null check(unit_price>=0),
 unit_cost numeric(12,2) not null check(unit_cost>=0),
 line_total numeric(12,2) not null check(line_total=quantity*unit_price),
 created_at timestamptz not null default now()
);
create table if not exists public.sale_payments(
 id uuid primary key default gen_random_uuid(),
 sale_id uuid not null references public.sales(id) on delete restrict,
 method text not null check(method in ('cash','physical_upi','card')),
 amount numeric(12,2) not null check(amount>0),
 reference_number text,
 received_by uuid not null references auth.users(id),
 received_at timestamptz not null default now()
);
create index if not exists idx_sales_sold_at on public.sales(sold_at desc);
create index if not exists idx_sale_items_sale on public.sale_items(sale_id);
create index if not exists idx_sale_items_variant on public.sale_items(variant_id);
create index if not exists idx_sale_payments_sale on public.sale_payments(sale_id);
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_payments enable row level security;
drop policy if exists "active staff read sales" on public.sales;
create policy "active staff read sales" on public.sales for select to authenticated using(public.is_staff_active());
drop policy if exists "active staff read sale items" on public.sale_items;
create policy "active staff read sale items" on public.sale_items for select to authenticated using(public.is_staff_active());
drop policy if exists "active staff read sale payments" on public.sale_payments;
create policy "active staff read sale payments" on public.sale_payments for select to authenticated using(public.is_staff_active());
revoke all on public.sales,public.sale_items,public.sale_payments from anon,authenticated;
grant select on public.sales,public.sale_items,public.sale_payments to authenticated;
revoke insert,update,delete on public.stock_movements from authenticated;

create or replace function public.create_pos_sale(
 p_invoice_number text,p_customer_name text,p_customer_mobile text,
 p_discount_amount numeric,p_lines jsonb,p_payments jsonb,p_notes text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_role public.staff_role; v_sale_id uuid; v_subtotal numeric(12,2):=0; v_total numeric(12,2);
 v_line jsonb; v_payment jsonb; v_variant public.product_variants%rowtype;
 v_qty integer; v_price numeric(12,2); v_cost numeric(12,2); v_available integer;
 v_item_total numeric(12,2); v_paid numeric(12,2):=0; v_method text;
begin
 select role into v_role from public.staff_profiles where user_id=auth.uid() and is_active=true;
 if v_role is null or v_role not in ('owner','manager','sales') then raise exception 'You do not have permission to create POS sales.'; end if;
 if p_invoice_number is null or length(trim(p_invoice_number))<3 then raise exception 'Enter a valid invoice number.'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Add at least one sale item.'; end if;
 if exists (select 1 from jsonb_array_elements(p_lines) x group by x->>'variant_id' having count(*)>1) then raise exception 'Each variant must appear only once in the bill.'; end if;
 if p_payments is null or jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)=0 then raise exception 'Record at least one payment.'; end if;
 if p_discount_amount is null or p_discount_amount<0 then raise exception 'Discount cannot be negative.'; end if;
 if v_role='sales' and p_discount_amount>0 then raise exception 'Only Owner or Manager can apply an invoice discount.'; end if;
 -- Lock variants in stable UUID order to prevent overselling and deadlocks.
 for v_line in select value from jsonb_array_elements(p_lines) order by (value->>'variant_id') loop
   select * into v_variant from public.product_variants where id=(v_line->>'variant_id')::uuid and is_active=true for update;
   if not found then raise exception 'A selected product variant is unavailable.'; end if;
   if not exists (select 1 from public.products where id = v_variant.product_id and is_active = true) then
     raise exception 'A selected product is inactive and cannot be sold.';
   end if;
   v_qty:=(v_line->>'quantity')::integer;
   if v_qty is null or v_qty<=0 then raise exception 'Sale quantity must be a positive whole number.'; end if;
   v_price:=coalesce((v_line->>'unit_price')::numeric,v_variant.selling_price);
   if v_price<0 then raise exception 'Sale price cannot be negative.'; end if;
   if v_price<>v_variant.selling_price then raise exception 'Sale price must match the approved variant selling price. Update the catalogue price first.'; end if;
   select coalesce(sum(quantity_delta),0)::integer into v_available from public.stock_movements where variant_id=v_variant.id and quality='sellable';
   if v_available<v_qty then raise exception 'Insufficient sellable stock for SKU %; available %.',v_variant.sku,v_available; end if;
   v_subtotal:=v_subtotal+v_qty*v_price;
 end loop;
 if p_discount_amount>v_subtotal then raise exception 'Discount cannot exceed subtotal.'; end if;
 v_total:=v_subtotal-p_discount_amount;
 for v_payment in select value from jsonb_array_elements(p_payments) loop
   v_method:=v_payment->>'method';
   if v_method not in ('cash','physical_upi','card') then raise exception 'Unsupported in-store payment method.'; end if;
   if coalesce((v_payment->>'amount')::numeric,0)<=0 then raise exception 'Payment amounts must be positive.'; end if;
   v_paid:=v_paid+(v_payment->>'amount')::numeric;
 end loop;
 if round(v_paid,2)<>round(v_total,2) then raise exception 'Payment total must exactly match invoice total.'; end if;
 insert into public.sales(invoice_number,customer_name,customer_mobile,subtotal,discount_amount,total_amount,sold_by,notes)
 values(trim(p_invoice_number),nullif(trim(coalesce(p_customer_name,'')),''),nullif(trim(coalesce(p_customer_mobile,'')),''),v_subtotal,p_discount_amount,v_total,auth.uid(),nullif(trim(coalesce(p_notes,'')),''))
 returning id into v_sale_id;
 for v_line in select value from jsonb_array_elements(p_lines) order by (value->>'variant_id') loop
   select * into v_variant from public.product_variants where id=(v_line->>'variant_id')::uuid for update;
   v_qty:=(v_line->>'quantity')::integer; v_price:=coalesce((v_line->>'unit_price')::numeric,v_variant.selling_price);
   v_cost:=coalesce(v_variant.weighted_average_cost,v_variant.latest_purchase_cost,v_variant.purchase_cost,0);
   v_item_total:=v_qty*v_price;
   insert into public.sale_items(sale_id,variant_id,sku_snapshot,product_name_snapshot,size_snapshot,colour_snapshot,quantity,unit_price,unit_cost,line_total)
   select v_sale_id,v_variant.id,v_variant.sku,p.name,v_variant.size,v_variant.colour,v_qty,v_price,v_cost,v_item_total from public.products p where p.id=v_variant.product_id;
   insert into public.stock_movements(variant_id,quantity_delta,quality,movement_type,reference_type,reference_id,unit_cost,notes,created_by)
   values(v_variant.id,-v_qty,'sellable','sale','sale',v_sale_id,v_cost,'POS sale '||trim(p_invoice_number),auth.uid());
 end loop;
 for v_payment in select value from jsonb_array_elements(p_payments) loop
   insert into public.sale_payments(sale_id,method,amount,reference_number,received_by)
   values(v_sale_id,v_payment->>'method',(v_payment->>'amount')::numeric,nullif(trim(coalesce(v_payment->>'reference_number','')),''),auth.uid());
 end loop;
 return jsonb_build_object('sale_id',v_sale_id,'invoice_number',trim(p_invoice_number),'subtotal',v_subtotal,'discount',p_discount_amount,'total',v_total,'status','completed');
end; $$;
revoke all on function public.create_pos_sale(text,text,text,numeric,jsonb,jsonb,text) from public, anon;
grant execute on function public.create_pos_sale(text,text,text,numeric,jsonb,jsonb,text) to authenticated;
