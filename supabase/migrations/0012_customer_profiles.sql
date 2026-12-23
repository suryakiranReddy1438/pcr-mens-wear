-- Customer accounts are separate from staff access. Customer users can only
-- read and maintain their own profile; /admin still requires staff_profiles.
create table if not exists public.customer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_profiles_phone_format check (left(phone, 1) = '+' and substring(phone from 2) ~ '^[1-9][0-9]{7,14}$')
);

alter table public.customer_profiles enable row level security;

drop policy if exists "Customers can read own profile" on public.customer_profiles;
create policy "Customers can read own profile"
  on public.customer_profiles for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Customers can create own profile" on public.customer_profiles;
create policy "Customers can create own profile"
  on public.customer_profiles for insert to authenticated
  with check (
    auth.uid() = user_id
    and phone = (auth.jwt() ->> 'phone')
  );

drop policy if exists "Customers can update own profile" on public.customer_profiles;
create policy "Customers can update own profile"
  on public.customer_profiles for update to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and phone = (auth.jwt() ->> 'phone')
  );

grant select, insert, update on public.customer_profiles to authenticated;
