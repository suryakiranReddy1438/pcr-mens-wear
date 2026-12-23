# Supabase environments

- Development: use the project created for initial implementation and testing.
- Staging/Testing: create a separate Supabase project before user acceptance testing.
- Production: create/use a separate project for live PCR Mens Wear operations.

Apply migrations in filename order. Never commit .env files, database passwords, service-role keys, payment secrets, or real customer data.

## First owner setup

New Supabase Auth users receive only the default sales role. There is no public self-service owner-role assignment. After the owner's Auth account is created and email is verified, provision the first owner through the Supabase SQL Editor using that account's Auth user UUID:

    update public.staff_profiles
    set role = 'owner', is_active = true
    where user_id = 'REPLACE_WITH_OWNER_AUTH_USER_UUID';

Only the project administrator should run this bootstrap operation. Do not expose service-role credentials in the browser.

## Inventory safety

Stock is represented by append-only movement records. The browser is not allowed to insert, edit, or delete stock movements directly. A later migration will add server-side, atomic operations for goods receipt, sales, returns, and adjustments.
