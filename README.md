# PCR Mens Wear — Store Management

A dedicated single-business retail operations application for PCR Mens Wear, Mudinepalli, Andhra Pradesh. This is not a multi-tenant SaaS product.

## Current status

Phase 0 starter UI: responsive black, ivory and gold dashboard; sample overview; searchable product catalogue; temporary add-product interaction. Data is held in browser memory and resets on refresh. No database, real customer data, payment gateway or production credentials are connected.

## Run locally

1. Install Node.js 20 LTS or newer.
2. Clone this repository and open its folder.
3. Run `npm install`.
4. Run `npm run dev` and open the local Vite address.
5. Run `npm run typecheck` and `npm run build` before committing.

## Build roadmap

1. Foundation, separate environments, authentication and role permissions.
2. Products, categories, variants, SKU generation, stock ledger and ageing batches.
3. Suppliers, purchase orders, goods receipts, bills and supplier returns.
4. POS, invoices, payments, customer profiles, returns and exchanges.
5. Expenses, double-entry accounting records, dashboard and reports.
6. Online storefront, OTP checkout, payment verification and shared inventory.
7. Delivery, COD reconciliation and customer returns.
8. Security review, backups, restore test and production launch.

## Non-negotiable business rules

- One PCR business and one shared stock pool for shop and online orders.
- Stock is increased only on accepted goods receipt; sales/returns create traceable stock movements.
- Variant-level SKU and stock; prevent negative stock and overselling.
- Weighted-average inventory costing with historical price/cost snapshots.
- Corrections must be auditable reversals/adjustments, not silent deletion.
- Database Row Level Security must enforce access; UI hiding is not security.
- Privileged operations, payment verification and secrets stay server-side.
- Development, staging and production use separate backend projects and credentials.
- Do not use real customer data or live payment credentials in development.

## Explicit exclusions

No GST return filing, e-invoice/e-way bill government API, MCA/ROC filing, manufacturing, multi-tenant SaaS or subscription billing.

See `.env.example` for placeholder environment variable names. Never commit real credentials.
## Authentication setup (Development)

- Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the local environment or deployment environment. The publishable/anon key is designed for browser use; never place a service-role key in frontend variables.
- Staff sign-in uses Supabase email/password authentication. Public self-registration is intentionally not exposed in the app.
- The database trigger creates a new staff profile with the `sales` role by default.
- Create the first Owner login from Supabase Dashboard → Authentication → Users → Add user. Use an email controlled by the business.
- After that user exists, copy its UUID from Authentication → Users and run this one-time bootstrap in the Development SQL Editor, replacing the placeholder:
  ```sql
  update public.staff_profiles
  set role = 'owner', is_active = true
  where user_id = 'REPLACE_WITH_OWNER_AUTH_USER_UUID';
  ```
- Confirm exactly one row was updated. Sign in to the app with that account. Do not share the password or service-role key.
- Later staff accounts should be created by the Owner through a controlled staff-management workflow; do not promote users by changing browser-side metadata.
- The current dashboard still contains sample/temporary UI data. Authentication is the first connected layer; product persistence and role-specific module permissions are separate follow-up work.
