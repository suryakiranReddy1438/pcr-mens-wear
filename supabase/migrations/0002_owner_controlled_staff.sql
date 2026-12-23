-- PCR Mens Wear: owner-controlled staff provisioning.
-- New Auth users must not receive an automatic staff profile or role.
drop trigger if exists on_auth_user_created_pcr on auth.users;
drop function if exists public.handle_new_auth_user();
alter table public.staff_profiles alter column role drop default;
