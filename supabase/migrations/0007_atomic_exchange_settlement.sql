-- PCR Mens Wear: atomic exchange settlement through POS. Apply after 0006 in Development only.
-- Exchange credit is a payment component, not a cash refund or reusable store balance.

alter table public.sale_payments drop constraint if exists sale_payments_method_check;
alter table public.sale_payments
  add constraint sale_payments_method_check
  check (method in ('cash','physical_upi','card','exchange_credit'));

-- Eight-argument implementation: normal sales pass NULL for p_exchange_return_id.
create or replace function public.create_pos_sale(
 p_invoice_number text,p_customer_name text,p_customer_mobile text,
 p_discount_amount numeric,p_lines jsonb,p_payments jsonb,p_notes text,
 p_exchange_return_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_role public.staff_role; v_sale_id uuid; v_subtotal numeric(12,2):=0; v_total numeric(12,2);
 v_line jsonb; v_payment jsonb; v_variant public.product_variants%rowtype;
 v_qty integer; v_price numeric(12,2); v_cost numeric(12,2); v_available integer;
 v_item_total numeric(12,2); v_paid numeric(12,2):=0; v_method text;
 v_exchange public.customer_returns%rowtype; v_exchange_credit numeric(12,2):=0;
 v_due numeric(12,2);
begin
 select role into v_role from public.staff_profiles where user_id=auth.uid() and is_active=true;
 if v_role is null or v_role not in ('owner','manager','sales') then raise exception 'You do not have permission to create POS sales.'; end if;
 if p_invoice_number is null or length(trim(p_invoice_number))<3 then raise exception 'Enter a valid invoice number.'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Add at least one sale item.'; end if;
 if exists (select 1 from jsonb_array_elements(p_lines) x group by x->>'variant_id' having count(*)>1) then raise exception 'Each variant must appear only once in the bill.'; end if;
 if p_payments is null or jsonb_typeof(p_payments)<>'array' then raise exception 'Payment details must be an array.'; end if;
 if p_discount_amount is null or p_discount_amount<0 then raise exception 'Discount cannot be negative.'; end if;
 if v_role='sales' and p_discount_amount>0 then raise exception 'Only Owner or Manager can apply an invoice discount.'; end if;

 if p_exchange_return_id is not null then
   select * into v_exchange from public.customer_returns where id=p_exchange_return_id for update;
   if not found or v_exchange.return_type<>'exchange' or v_exchange.status<>'exchange_pending'
      or v_exchange.replacement_sale_id is not null then
     raise exception 'This exchange is no longer pending. Refresh and select an available exchange.';
   end if;
   v_exchange_credit:=v_exchange.exchange_credit_amount;
 end if;

 -- Lock variants in stable UUID order to prevent overselling and deadlocks.
 for v_line in select value from jsonb_array_elements(p_lines) order by (value->>'variant_id') loop
   select * into v_variant from public.product_variants where id=(v_line->>'variant_id')::uuid and is_active=true for update;
   if not found then raise exception 'A selected product variant is unavailable.'; end if;
   if not exists (select 1 from public.products where id=v_variant.product_id and is_active=true) then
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
 if v_total<=0 then raise exception 'Invoice total must be greater than zero.'; end if;

 if p_exchange_return_id is not null then
   if v_exchange_credit>v_total then
     raise exception 'Replacement invoice (%) is lower than exchange credit (%). Choose an equal-value or higher-value replacement.',v_total,v_exchange_credit;
   end if;
   v_due:=v_total-v_exchange_credit;
 else
   v_due:=v_total;
 end if;

 if p_exchange_return_id is null and jsonb_array_length(p_payments)=0 then
   raise exception 'Record at least one payment.';
 end if;
 if p_exchange_return_id is not null and v_due>0 and jsonb_array_length(p_payments)=0 then
   raise exception 'Record payment for the amount due after exchange credit.';
 end if;
 if p_exchange_return_id is not null and v_due=0 and jsonb_array_length(p_payments)>0 then
   raise exception 'No additional payment is due for this equal-value exchange.';
 end if;

 for v_payment in select value from jsonb_array_elements(p_payments) loop
   v_method:=v_payment->>'method';
   if v_method not in ('cash','physical_upi','card') then raise exception 'Unsupported in-store payment method. Exchange credit is applied automatically.'; end if;
   if coalesce((v_payment->>'amount')::numeric,0)<=0 then raise exception 'Payment amounts must be positive.'; end if;
   v_paid:=v_paid+(v_payment->>'amount')::numeric;
 end loop;
 if round(v_paid,2)<>round(v_due,2) then
   raise exception 'Additional payment must exactly match the amount due after exchange credit (%).',v_due;
 end if;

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

 if v_exchange_credit>0 then
   insert into public.sale_payments(sale_id,method,amount,reference_number,received_by)
   values(v_sale_id,'exchange_credit',v_exchange_credit,'Exchange return '||v_exchange.return_number,auth.uid());
 end if;
 for v_payment in select value from jsonb_array_elements(p_payments) loop
   insert into public.sale_payments(sale_id,method,amount,reference_number,received_by)
   values(v_sale_id,v_payment->>'method',(v_payment->>'amount')::numeric,nullif(trim(coalesce(v_payment->>'reference_number','')),''),auth.uid());
 end loop;

 if p_exchange_return_id is not null then
   update public.customer_returns
   set replacement_sale_id=v_sale_id,status='exchange_linked'
   where id=p_exchange_return_id and status='exchange_pending';
   if not found then raise exception 'Exchange was already used. No sale was committed.'; end if;
 end if;

 return jsonb_build_object('sale_id',v_sale_id,'invoice_number',trim(p_invoice_number),
   'subtotal',v_subtotal,'discount',p_discount_amount,'total',v_total,
   'exchange_credit',v_exchange_credit,'additional_due',v_due,
   'status','completed','exchange_return_id',p_exchange_return_id);
end; $$;

-- Preserve the existing seven-argument RPC for ordinary POS sales.
drop function if exists public.create_pos_sale(text,text,text,numeric,jsonb,jsonb,text);
create function public.create_pos_sale(
 p_invoice_number text,p_customer_name text,p_customer_mobile text,
 p_discount_amount numeric,p_lines jsonb,p_payments jsonb,p_notes text default null
) returns jsonb language sql security definer set search_path='' as $$
 select public.create_pos_sale(p_invoice_number,p_customer_name,p_customer_mobile,
   p_discount_amount,p_lines,p_payments,p_notes,null::uuid);
$$;

-- Prevent bypassing the atomic POS exchange settlement with the old link-only action.
create or replace function public.link_exchange_replacement_sale(p_return_id uuid,p_replacement_sale_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 raise exception 'Replacement invoices must be created through POS with the exchange credit applied. Link-only exchange settlement is disabled.';
end; $$;

revoke all on function public.create_pos_sale(text,text,text,numeric,jsonb,jsonb,text,uuid) from public,anon;
grant execute on function public.create_pos_sale(text,text,text,numeric,jsonb,jsonb,text,uuid) to authenticated;
revoke all on function public.create_pos_sale(text,text,text,numeric,jsonb,jsonb,text) from public,anon;
grant execute on function public.create_pos_sale(text,text,text,numeric,jsonb,jsonb,text) to authenticated;
revoke all on function public.link_exchange_replacement_sale(uuid,uuid) from public,anon;
grant execute on function public.link_exchange_replacement_sale(uuid,uuid) to authenticated;
