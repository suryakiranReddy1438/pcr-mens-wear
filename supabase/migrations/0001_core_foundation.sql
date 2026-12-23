-- PCR Mens Wear: initial portable database foundation.
-- Apply to DEVELOPMENT first. This migration contains no secrets.
create extension if not exists pgcrypto;

do $$ begin
  create type public.staff_role as enum ('owner','manager','sales','stock');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.stock_quality as enum ('sellable','inspection','damaged','supplier_return','reserved');
exception when duplicate_object then null; end $$;

create table if not exists public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role public.staff_role not null default 'sales',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff_profiles(user_id,display_name,role)
  values(new.id,coalesce(new.raw_user_meta_data->>'full_name',split_part(new.email,'@',1)),'sales')
  on conflict(user_id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created_pcr on auth.users;
create trigger on_auth_user_created_pcr after insert on auth.users
for each row execute procedure public.handle_new_auth_user();

create or replace function public.current_staff_role()
returns public.staff_role language sql stable security definer set search_path = '' as $$
  select role from public.staff_profiles where user_id=auth.uid() and is_active=true limit 1;
$$;
create or replace function public.is_staff_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.staff_profiles where user_id=auth.uid() and is_active=true);
$$;
create or replace function public.is_owner_or_manager()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.staff_profiles where user_id=auth.uid() and is_active=true and role in ('owner','manager'));
$$;

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(), name text not null,
  parent_id uuid references public.product_categories(id),
  is_active boolean not null default true, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), unique(parent_id,name)
);
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(), name text not null, brand text,
  category_id uuid references public.product_categories(id), description text,
  material text, fit text, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  sku text not null unique, barcode text unique, size text, colour text,
  purchase_cost numeric(12,2) not null default 0 check(purchase_cost>=0),
  selling_price numeric(12,2) not null default 0 check(selling_price>=0),
  supplier_mrp numeric(12,2) check(supplier_mrp is null or supplier_mrp>=0),
  low_stock_threshold integer not null default 2 check(low_stock_threshold>=0),
  is_active boolean not null default true, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  quantity_delta integer not null check(quantity_delta<>0),
  quality public.stock_quality not null default 'sellable',
  movement_type text not null check(movement_type in ('opening_balance','goods_receipt','sale','customer_return','supplier_return','damage','stock_adjustment','reservation_release')),
  reference_type text, reference_id uuid, unit_cost numeric(12,2) check(unit_cost is null or unit_cost>=0),
  notes text, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create index if not exists idx_stock_movements_variant_created on public.stock_movements(variant_id,created_at desc);
create index if not exists idx_products_category on public.products(category_id);
create index if not exists idx_variants_product on public.product_variants(product_id);

alter table public.staff_profiles enable row level security;
alter table public.product_categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.stock_movements enable row level security;

drop policy if exists "staff read own profile" on public.staff_profiles;
create policy "staff read own profile" on public.staff_profiles for select to authenticated
using(user_id=auth.uid() or public.is_owner_or_manager());
drop policy if exists "owner manage staff profiles" on public.staff_profiles;
create policy "owner manage staff profiles" on public.staff_profiles for all to authenticated
using(public.current_staff_role()='owner') with check(public.current_staff_role()='owner');

drop policy if exists "active staff read categories" on public.product_categories;
create policy "active staff read categories" on public.product_categories for select to authenticated using(public.is_staff_active());
drop policy if exists "managers manage categories" on public.product_categories;
create policy "managers manage categories" on public.product_categories for all to authenticated
using(public.is_owner_or_manager()) with check(public.is_owner_or_manager());

drop policy if exists "active staff read products" on public.products;
create policy "active staff read products" on public.products for select to authenticated using(public.is_staff_active());
drop policy if exists "managers manage products" on public.products;
create policy "managers manage products" on public.products for all to authenticated
using(public.is_owner_or_manager()) with check(public.is_owner_or_manager());

drop policy if exists "active staff read variants" on public.product_variants;
create policy "active staff read variants" on public.product_variants for select to authenticated using(public.is_staff_active());
drop policy if exists "managers manage variants" on public.product_variants;
create policy "managers manage variants" on public.product_variants for all to authenticated
using(public.is_owner_or_manager()) with check(public.is_owner_or_manager());

drop policy if exists "active staff read stock movements" on public.stock_movements;
create policy "active staff read stock movements" on public.stock_movements for select to authenticated using(public.is_staff_active());

grant usage on schema public to authenticated;
grant select on public.staff_profiles,public.product_categories,public.products,public.product_variants,public.stock_movements to authenticated;
grant insert,update,delete on public.product_categories,public.products,public.product_variants to authenticated;
grant select,insert,update,delete on public.staff_profiles to authenticated;
-- No direct stock movement writes from the client. Later server-side RPCs will
-- enforce stock availability, receipt references, role permissions and atomicity.
