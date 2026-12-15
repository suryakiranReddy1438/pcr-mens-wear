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