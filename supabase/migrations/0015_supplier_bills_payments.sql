-- Supplier bills and payment ledger. One bill is generated for each posted goods receipt.
create table if not exists public.supplier_bills (
 id uuid primary key default gen_random_uuid(),
 supplier_id uuid not null references public.suppliers(id) on delete restrict,
 goods_receipt_id uuid not null unique references public.goods_receipts(id) on delete restrict,
 bill_number text not null,
 bill_date date not null,
 due_date date,
 bill_amount numeric(12,2) not null check (bill_amount >= 0),
 status text not null default 'unpaid' check(status in ('unpaid','partially_paid','paid')),
 created_at timestamptz not null default now(),
 check(due_date is null or due_date >= bill_date)
);
create index if not exists supplier_bills_supplier_date_idx on public.supplier_bills(supplier_id,bill_date desc);
create table if not exists public.supplier_payments (
 id uuid primary key default gen_random_uuid(),
 supplier_bill_id uuid not null references public.supplier_bills(id) on delete restrict,
 payment_number text not null unique,
 payment_date date not null default current_date,
 amount numeric(12,2) not null check(amount > 0),
 payment_method text not null check(payment_method in ('cash','physical_upi','card','bank_transfer','cheque')),
 reference_number text,
 notes text,
 recorded_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create index if not exists supplier_payments_bill_date_idx on public.supplier_payments(supplier_bill_id,payment_date desc);
alter table public.supplier_bills enable row level security;
alter table public.supplier_payments enable row level security;
drop policy if exists "active staff read supplier bills" on public.supplier_bills;
create policy "active staff read supplier bills" on public.supplier_bills for select to authenticated using(public.is_staff_active());
drop policy if exists "active staff read supplier payments" on public.supplier_payments;
create policy "active staff read supplier payments" on public.supplier_payments for select to authenticated using(public.is_staff_active());
grant select on public.supplier_bills,public.supplier_payments to authenticated;
revoke all on public.supplier_bills,public.supplier_payments from anon,authenticated;
grant select on public.supplier_bills,public.supplier_payments to authenticated;

-- Backfill bills for receipts posted before this migration.
insert into public.supplier_bills(supplier_id,goods_receipt_id,bill_number,bill_date,bill_amount)
select po.supplier_id,gr.id,coalesce(nullif(trim(gr.supplier_invoice_number),''),gr.receipt_number),gr.received_date,
       coalesce(sum(gri.accepted_quantity*gri.unit_cost),0)::numeric(12,2)
from public.goods_receipts gr
join public.purchase_orders po on po.id=gr.purchase_order_id
left join public.goods_receipt_items gri on gri.goods_receipt_id=gr.id
where gr.status='posted'
group by po.supplier_id,gr.id,gr.supplier_invoice_number,gr.receipt_number,gr.received_date
on conflict(goods_receipt_id) do nothing;

create or replace function public.create_supplier_bill_for_posted_receipt()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_supplier uuid; v_total numeric(12,2);
begin
 if new.status='posted' and old.status is distinct from 'posted' then
  select supplier_id into v_supplier from public.purchase_orders where id=new.purchase_order_id;
  select coalesce(sum(accepted_quantity*unit_cost),0)::numeric(12,2) into v_total
  from public.goods_receipt_items where goods_receipt_id=new.id;
  insert into public.supplier_bills(supplier_id,goods_receipt_id,bill_number,bill_date,bill_amount)
  values(v_supplier,new.id,coalesce(nullif(trim(new.supplier_invoice_number),''),new.receipt_number),new.received_date,v_total)
  on conflict(goods_receipt_id) do nothing;
 end if;
 return new;
end $$;
drop trigger if exists supplier_bill_after_receipt_posted on public.goods_receipts;
create trigger supplier_bill_after_receipt_posted after update of status on public.goods_receipts
for each row execute function public.create_supplier_bill_for_posted_receipt();

create or replace function public.record_supplier_payment(
 p_payment_number text,p_supplier_bill_id uuid,p_payment_date date,p_amount numeric,
 p_payment_method text,p_reference_number text,p_notes text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_role public.staff_role; v_bill public.supplier_bills%rowtype; v_paid numeric(12,2); v_payment_id uuid;
begin
 select role into v_role from public.staff_profiles where user_id=auth.uid() and is_active=true;
 if v_role is null or v_role not in ('owner','manager') then raise exception 'Only Owner or Manager can record supplier payments.'; end if;
 if p_payment_number is null or length(trim(p_payment_number))=0 then raise exception 'Payment reference is required.'; end if;
 if p_amount is null or p_amount<=0 then raise exception 'Payment amount must be greater than zero.'; end if;
 if p_payment_method not in ('cash','physical_upi','card','bank_transfer','cheque') then raise exception 'Select a valid payment method.'; end if;
 select * into v_bill from public.supplier_bills where id=p_supplier_bill_id for update;
 if not found then raise exception 'Supplier bill not found.'; end if;
 select coalesce(sum(amount),0) into v_paid from public.supplier_payments where supplier_bill_id=p_supplier_bill_id;
 if p_amount>v_bill.bill_amount-v_paid then raise exception 'Payment exceeds the outstanding bill balance.'; end if;
 insert into public.supplier_payments(payment_number,supplier_bill_id,payment_date,amount,payment_method,reference_number,notes,recorded_by)
 values(trim(p_payment_number),p_supplier_bill_id,coalesce(p_payment_date,current_date),p_amount,p_payment_method,nullif(trim(coalesce(p_reference_number,'')),''),nullif(trim(coalesce(p_notes,'')),''),auth.uid())
 returning id into v_payment_id;
 select coalesce(sum(amount),0) into v_paid from public.supplier_payments where supplier_bill_id=p_supplier_bill_id;
 update public.supplier_bills set status=case when v_paid>=bill_amount then 'paid' when v_paid>0 then 'partially_paid' else 'unpaid' end where id=p_supplier_bill_id;
 return jsonb_build_object('payment_id',v_payment_id,'outstanding',v_bill.bill_amount-v_paid,'status',case when v_paid>=v_bill.bill_amount then 'paid' when v_paid>0 then 'partially_paid' else 'unpaid' end);
end $$;
revoke all on function public.record_supplier_payment(text,uuid,date,numeric,text,text,text) from public;
grant execute on function public.record_supplier_payment(text,uuid,date,numeric,text,text,text) to authenticated;
