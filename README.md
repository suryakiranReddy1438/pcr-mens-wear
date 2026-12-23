# PCR Mens Wear — Store Management

A dedicated single-business retail operations application for PCR Mens Wear, Mudinepalli, Andhra Pradesh. This is not a multi-tenant SaaS product.

## Current status

Development foundation: login-only authentication, owner-managed staff provisioning, database-backed product catalogue and variant records, and a supplier / purchasing / goods-receipt workflow. The Overview, Sales, Customers and Reports areas still contain placeholders or sample figures. The new purchasing workflow is not live until its migration is applied to the Development database and tested with an Owner / Manager / Stock login. No production credentials or live payments are connected.

## Run locally

1. Install Node.js 20 LTS or newer.
2. Clone this repository and open its folder.
3. Run `npm install`.
4. Run `npm run dev` and open the local Vite address.
5. Run `npm run typecheck` and `npm run build` before committing.

## Build roadmap

1. Foundation, separate environments, authentication and role permissions.
2. Products, categories, variants, SKU generation, stock ledger and ageing batches.
3. Suppliers, purchase orders, atomic goods receipts and weighted-average inventory costing. Supplier returns and supplier bill/payment reconciliation remain follow-up work.
4. Inventory quality transfers, physical stock counts and Owner-approved adjustments.
5. POS, invoices, payments, customer profiles, returns and exchange-credit tracking.
6. Expenses, double-entry accounting records, dashboard and reports.
7. Online storefront, OTP checkout, payment verification and shared inventory.
8. Delivery, COD reconciliation and customer returns.
9. Security review, backups, restore test and production launch.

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
## Authentication and owner-managed staff (Development)

- Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the local environment or hosting settings. The browser key is publishable; never put a service-role key in frontend variables or GitHub.
- The app provides sign-in only. There is no employee sign-up or self-registration workflow. Also disable public signups in Supabase Dashboard → Authentication → Settings → User Signups → Allow new users to sign up. The Owner-only Edge Function uses the server-side Admin API and still works with public signups disabled.
- Apply migrations in order: `0001_core_foundation.sql`, `0002_owner_controlled_staff.sql`, then `0003_suppliers_purchasing_goods_receipts.sql`. Migration `0002_owner_controlled_staff.sql` removes the automatic Auth-user-to-Sales-profile trigger; `0003` defensively repeats that removal and adds purchasing tables and receipt-posting functions. A login without a staff profile is rejected, even if an Auth user was created outside the app.
- Create the first Owner login once from Supabase Dashboard → Authentication → Users → Add user. Use a business-controlled email and a strong password. Copy that Auth user's UUID.
- Bootstrap the first Owner profile in the Development SQL Editor (replace the UUID and name). This is a one-time administrator action:
  ```sql
  insert into public.staff_profiles (user_id, display_name, role, is_active)
  values ('REPLACE_WITH_OWNER_AUTH_USER_UUID', 'PCR Owner', 'owner', true)
  on conflict (user_id) do update
  set display_name = excluded.display_name, role = 'owner', is_active = true;
  ```
- Deploy the Edge Function from the repository root using Supabase CLI: `supabase functions deploy create-staff-user`. The hosted function must retain its server-side `SUPABASE_SERVICE_ROLE_KEY` secret; never expose that key to the browser or commit it.
- After the Owner signs in, open Settings → Staff access. The Owner can create Manager, Sales and Stock accounts by entering the employee name, email and a temporary password (minimum 12 characters). Supabase generates the unique User ID. The function verifies the signed-in Owner server-side, creates the Auth login and staff profile, and rolls back the Auth user if profile creation fails.
- Owner role cannot be granted through the staff screen. Only the initial trusted bootstrap step can establish the first Owner. Staff accounts are created by the Owner; employees cannot assign themselves a role.
- This is still a development foundation. Staff activation/deactivation, password reset, role-specific screen permissions and full audit history are follow-up work. The dashboard still contains sample/temporary business data.


## Purchasing workflow (Development)

- Owner / Manager can maintain suppliers and create purchase orders. Stock staff can view orders and post goods receipts.
- A purchase order does not increase inventory. Accepted quantities enter the stock ledger only when a goods receipt is posted.
- Goods receipt creation and posting run in one database transaction. The browser cannot directly insert stock movements or write receipt ledger entries.
- Receipt quality can be marked sellable, inspection or damaged. Only sellable received units increase sellable stock and enter weighted-average inventory costing.
- Each variant keeps a latest purchase cost reference separately from its weighted-average cost. Product creation does not create stock; weighted-average cost remains zero until stock is received.
- The goods receipt RPC locks the purchase order and affected variants, checks remaining ordered quantities and prevents duplicate posting. It updates purchase-order received quantities and stock movements together.
- This phase does not yet include supplier returns, purchase bill settlement, supplier payment tracking, or historical cost correction tools.

## Inventory and stock control (Development)

- Inventory balances are calculated from the stock movement ledger by product variant and stock quality; no editable on-hand quantity is stored in the browser.
- Stock quality can be transferred through a server-side RPC. Each transfer creates linked negative and positive ledger movements and cannot exceed the source-quality balance.
- Physical stock counts create pending adjustment requests. Only the Owner can approve or reject them; approval checks that the system balance has not changed since the count was submitted, then posts an auditable adjustment movement.
- Low-stock attention is calculated against each variant's configured threshold. Sellable inventory value uses sellable units multiplied by weighted-average cost; other quality buckets are displayed separately.
- Direct authenticated INSERT, UPDATE and DELETE privileges on stock movements are revoked. Inventory write operations use role-checked database functions.
- Apply `0004_inventory_stock_control.sql` only after reviewing the migration and testing it in Development. Do not apply it to Production.
- This phase does not yet implement sales deductions, reservations from live orders, supplier-return dispatch, ageing reports or cost recalculation after all types of inventory adjustments. End-to-end tests are required before live use.

## POS sales foundation (Development)

- The in-store POS records invoice headers, immutable sale-line snapshots and one or more payment records.
- POS checkout runs through the `create_pos_sale` database function. It role-checks Owner/Manager/Sales, locks selected variants, checks sellable stock, validates payment totals and atomically writes the invoice, payments and negative stock-ledger movements.
- In-store payment methods currently supported: cash, physical UPI received at the shop, and card. Online gateway UPI and COD are intentionally not represented as in-store tender types.
- The first POS screen supports one payment method per invoice. Split tender, invoice printing/PDF, barcode scanning, tax configuration, customer master integration, sales returns/refunds and online orders are not yet implemented.
- Apply `0005_pos_sales.sql` only after 0001–0004 and only in Development after reviewing it. Do not use real transactions before runtime testing.


## Customer returns and exchange-credit tracking (Development)

- Apply `0006_customer_returns_exchanges.sql` after migrations 0001–0005, `0007_atomic_exchange_settlement.sql` after 0006, and `0008_exchange_customer_and_credit_guards.sql` after 0007. Apply only in Development; do not apply these migrations to Production.
- Every return or exchange must reference an original invoice and its exact sale-item rows. The database prevents returning more units than were sold, including quantities already returned in earlier transactions. Returns without an original invoice are not accepted.
- Invoice-level discounts are allocated proportionally to original sale lines when calculating the return value. Original sale and item snapshots remain unchanged.
- Every returned garment is posted to the Inspection quality bucket with a linked \`customer_return\` stock movement. Staff must use Inventory → Quality Transfer after inspection to move it to Sellable or Damaged.
- Refunds are recorded against the original invoice and support cash, physical UPI and card. Return records, line quantities, refund records and stock movements are written in one database transaction.
- Exchange returns create a tracked exchange-credit record greater than zero. A zero-value exchange is rejected. Complete the replacement sale from Sales & Billing by selecting the pending exchange. The replacement invoice must use the same valid 10-digit customer mobile number as the original invoice (a leading +91/91 is accepted); if the original invoice has no valid mobile number, exchange settlement is rejected. The POS pre-fills and locks that mobile number, and the database independently enforces the match. The POS applies the exchange credit as a payment component and collects only the remaining difference through cash, physical UPI or card. The replacement invoice must be equal to or greater than the exchange credit; lower-value replacements are rejected. No cash refund or leftover store credit is permitted. Exchange credit, replacement invoice, additional payment and stock deduction are committed atomically.
- Direct browser writes to return tables and stock movements are blocked. Only Owner, Manager and Sales roles can process returns and create replacement sales. The previous link-only replacement-invoice action is disabled; replacement invoices must be created through the POS exchange settlement flow.
- End-to-end testing with authenticated test staff, invoices, partial returns, full returns, repeat-return prevention, refund records and Inspection stock is required before live use.
