# Database — AutoLemon ERP v0.6.31

Owning module: platform/db. Engine: PostgreSQL 18 (target; Docker Compose) — the automated test
evidence in this build was produced on PostgreSQL **16.15** because the build environment could
not pull the 18 image (see `docs/PROJECT_STATE.md`). No 17/18-only features are used.

## 1. Migrations

| File                                 | Content                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0001_platform.sql`                  | runtime role, helper functions, companies, warehouses, users, permissions, sessions, MFA, one-time tokens, throttle, tenant DEKs, security audit log, idempotency log, outbox, document sequences                                                                                                                                                                                                                  |
| `0002_wms.sql`                       | SKUs, barcodes, storage nodes (+ nesting trigger), containers (+ placement trigger), inventory transactions/ledger (append-only), stock positions (+ identity trigger), inbound, putaway, outbound, reservations, packages, transfers, returns, counts, replenishment                                                                                                                                              |
| `0003_rls_and_grants.sql`            | least-privilege grants for `autolemon_app`, RLS policies                                                                                                                                                                                                                                                                                                                                                           |
| `0004_passkeys_and_account.sql`      | `webauthn_credentials` (per-user passkeys, revocable, composite FK to users); single-use WebAuthn challenge columns on `sessions` (purpose-bound, 5-minute expiry)                                                                                                                                                                                                                                                 |
| `0005_wms_completion.sql`            | inventory transaction types `STATUS_CHANGE`, `UNPICK`, `UNPACK`; `transfer_line_lots` (in-transit quantities per lot, RLS = visible with its transfer line; existing shipments back-filled as lot `''`); `outbound_package_lines.qty_unpacked` (un-packing never edits history)                                                                                                                                    |
| `0006_retention.sql`                 | `app_retention_purge(...)` SECURITY DEFINER purge of expired operational data (≥ 7-day windows); runtime role gets EXECUTE only, still no DELETE (ADR-0020)                                                                                                                                                                                                                                                        |
| `0007_lots_and_serials.sql`          | `sku_lots` (company-wide lot/serial master with optional expiry; RLS by company; runtime role may only fill a missing `expires_on`), `outbound_lines.lot_code` (requested lot), trigger `wms_serial_guard` (SECURITY DEFINER; ≤ 1 unit per serial position and one on-hand position per serial per company; advisory lock against concurrent receipts) — ADR-0024                                                  |
| `0008_transfer_reservations.sql`     | `reservations.transfer_line_id` (composite FK to `transfer_lines`; `outbound_line_id` now nullable; CHECK exactly one demand line), partial index on active transfer reservations, `transfer_lines.qty_reserved` — ADR-0025                                                                                                                                                                                        |
| `0009_security_monitoring.sql`       | `security_alerts` (one OPEN alert per company+rule via partial unique index; runtime role: no DELETE, column-limited UPDATE; trigger `security_alerts_guard` makes acknowledgement one-way), `audit_chain_checkpoints` (incremental verification), index `security_audit_time_action` — ADR-0026                                                                                                                   |
| `0010_ledger_totals.sql`             | `position_ledger_totals` (sum of ledger deltas per position, written only by the `AFTER INSERT` trigger `inventory_ledger_totals` on the append-only ledger; runtime role: SELECT only, RLS), back-filled under a ledger write lock — ADR-0032                                                                                                                                                                     |
| `0011_order_lookup_indexes.sql`      | indexes `reservations_outbound_line` (active reservations by order line) and `containers_outbound` (packages by order) — ADR-0032                                                                                                                                                                                                                                                                                  |
| `0012_audit_digest_runs_index.sql`   | partial index `security_audit_digest_runs` (newest scheduled audit-digest run, read by the security monitor) — ADR-0033                                                                                                                                                                                                                                                                                            |
| `0013_article_model.sql`             | Brand + Reference identity (`skus_brand_reference_key` on generated `brand_norm`, `code_norm`), `ref2` (unique when set), `tecdoc_ref`, `family_id`, `weight_kg`; brand mandatory; `manufacturer_ref` dropped; `sku_families` (two levels, trigger `family_depth`), `sku_min_stock` (per warehouse, warehouse RLS), `sku_equivalences` (groups of brand references, company RLS) — ADR-0034                        |
| `0014_costs_and_prices.sql`          | `suppliers` (company RLS, name unique ignoring case/spaces), `inbound_orders.supplier_id`, `inbound_lines.unit_cost` (EUR without IVA) and `last_received_at` (+ index `inbound_lines_last_receipt`), `skus.margin_pct` (markup %) — ADR-0035                                                                                                                                                                      |
| `0015_stock_by_warehouse.sql`        | `wms_sku_stock_by_warehouse(sku)` — SECURITY DEFINER, aggregated on-hand / free per warehouse of one article for `app_company()` only (product window, ADR-0036)                                                                                                                                                                                                                                                   |
| `0016_sales.sql`                     | Sales: `customers` (company RLS, encrypted contact), `sales_orders` / `sales_order_lines` (warehouse RLS, FK to the WMS outbound request) — ADR-0038                                                                                                                                                                                                                                                               |
| `0017_customer_terms.sql`            | Sales: `price_tables`, customer salesperson / address / terms, `customer_visits` — ADR-0039                                                                                                                                                                                                                                                                                                                        |
| `0018_parts_search_and_cores.sql`    | WMS: `sku_equivalences.kind` (OEM/AFTERMARKET), `sku_supersessions` (old → current reference), `sku_attributes` + `sku_attribute_values` (company RLS). Sales: `vehicles`, `vehicle_searches` (company RLS), `core_values`, `sales_settings` (company RLS), `sales_order_lines.core_unit_value`, `core_deposits` / `core_returns` / `core_supplier_returns` (warehouse RLS); `core_returns` insert-only — ADR-0041 |
| `0019_sales_returns_and_privacy.sql` | Sales: `sales_orders.vehicle_id`; `sales_returns` / `sales_return_lines` (warehouse RLS, insert-only); `sales_settings.vehicle_search_days`; `customers.erased_at`; DELETE on `customer_visits` (erasure); `app_sales_retention_purge()` (SECURITY DEFINER, deletes only old `vehicle_searches`) — ADR-0042                                                                                                        |

Runner: `apps/api/src/db/migrator.ts` — forward-only, one transaction per file, advisory lock,
SHA-256 checksum per applied file (edited applied migration ⇒ abort). Migrations run with the
**owner** role (`DATABASE_URL`); the app uses `autolemon_app` (`APP_DATABASE_URL`).

## 1a. Upgrades, rollback and forward recovery

- **Upgrade:** `pnpm db:migrate` (owner role) applies pending files in order, each in its own
  transaction; a failing file rolls back completely and the run stops (nothing half-applied).
  Rehearsed automatically: `tests/integration/reliability.test.ts` builds a database with the
  v0.5.0 migrations (0001–0003), inserts v0.5-shaped data (an in-transit transfer), upgrades to the
  current set and checks the back-fill (`transfer_line_lots`) and idempotent re-runs.
- **No down migrations (forward-only, ADR-0004).** Rollback strategy, in order of preference:
  1. _Application rollback without schema rollback_ — every migration so far is additive
     (new tables/columns with defaults, widened CHECK constraints, new functions), so the previous
     application version keeps working on the newer schema; redeploy the previous image.
  2. _Forward fix_ — write a new corrective migration; never edit an applied one (checksums).
  3. _Restore_ — for a destructive mistake, restore the pre-upgrade backup (take one immediately
     before every production migration: `pnpm backup:local` locally, pgBackRest in production) and
     replay WAL to just before the migration (PITR), then re-run the corrected upgrade.
- **Before each production upgrade:** backup + verified restore of that backup in a disposable
  database (`pnpm restore:smoke` locally), migration run against a staging copy, then production.

## 2. Entity relationships (core)

```mermaid
erDiagram
  companies ||--o{ warehouses : owns
  companies ||--o{ users : employs
  warehouses ||--o{ users : "staff assigned (composite FK)"
  companies ||--o{ skus : owns
  skus ||--o{ sku_barcodes : has
  warehouses ||--o{ storage_nodes : contains
  storage_nodes ||--o{ storage_nodes : parent
  storage_nodes ||--o{ containers : "currently holds"
  warehouses ||--o{ stock_positions : has
  skus ||--o{ stock_positions : "any number per warehouse"
  storage_nodes ||--o{ stock_positions : "holder (node)"
  containers ||--o{ stock_positions : "holder (container)"
  inventory_transactions ||--o{ inventory_ledger : lines
  stock_positions ||--o{ inventory_ledger : deltas
  outbound_lines ||--o{ reservations : reserves
  stock_positions ||--o{ reservations : on
  transfers ||--o{ transfer_lines : has
  count_sessions ||--o{ count_lines : has
```

## 3. Ownership and integrity rules

- **Composite tenant keys.** Tenant tables expose `UNIQUE (id, company_id[, warehouse_id])`;
  children reference `(parent_id, company_id[, warehouse_id])`. Cross-tenant/cross-warehouse
  references are impossible at the database level (tested: `isolation.test.ts`).
- **Stock position identity** = `(warehouse_id, sku_id, holder_id, stock_status, lot_code)`
  where `holder_id` is a generated column `coalesce(holder_node_id, holder_container_id)`.
  Exactly one holder (CHECK). **No unique (sku, warehouse)** — unlimited positions per SKU.
- `qty_on_hand >= 0`, `0 <= qty_reserved <= qty_on_hand`, reserved only on AVAILABLE (CHECKs).
- Identity columns of nodes, containers and positions are immutable (triggers). Nodes cannot be
  re-parented ⇒ cycles impossible by construction. Nesting rules: `wms_node_parent_allowed()`.
- Containers only on active stock-holding nodes; no container-in-container (no column exists).
- Append-only: `inventory_transactions`, `inventory_ledger`, `container_movements`,
  `security_audit_log` (trigger `forbid_mutation` + no UPDATE/DELETE grant).
- Each transaction can be reversed once (`UNIQUE reversal_of`).

## 4. Table purposes (summary)

| Table                                                              | Purpose                                                        | Notable columns                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| companies / warehouses                                             | tenants and their sites                                        | `code` (formula-safe charset)                                                                                                                                                                                                                                     |
| users                                                              | identities; staff bound to one warehouse                       | `password_hash` (Argon2id PHC), `phone_enc` (AES-GCM)                                                                                                                                                                                                             |
| user_permissions                                                   | explicit grants (default deny)                                 |                                                                                                                                                                                                                                                                   |
| sessions                                                           | opaque sessions                                                | `token_hash`, `csrf_hash`, idle/absolute expiry, `step_up_at`                                                                                                                                                                                                     |
| mfa_totp / mfa_recovery_codes                                      | factors                                                        | `secret_enc` (AES-GCM), `last_used_step` (replay), SHA-256 code hashes                                                                                                                                                                                            |
| one_time_tokens                                                    | invitation / MFA reset / password reset                        | SHA-256 hash, expiry, single use                                                                                                                                                                                                                                  |
| auth_throttle                                                      | backoff state                                                  |                                                                                                                                                                                                                                                                   |
| tenant_data_keys                                                   | wrapped DEKs per tenant/version                                | `wrapped_dek`, `kek_id`, one ACTIVE                                                                                                                                                                                                                               |
| security_audit_log                                                 | hash-chained security events                                   | `prev_hash`, `hash`, `seq` per chain                                                                                                                                                                                                                              |
| command_log                                                        | idempotency                                                    | `request_hash`, stored `response`                                                                                                                                                                                                                                 |
| domain_outbox                                                      | versioned domain events                                        | `event_type`, `event_version`, `published_at`                                                                                                                                                                                                                     |
| skus / sku_barcodes                                                | article master (Brand + Reference)                             | `code` = reference, `brand`, `ref2`, `tecdoc_ref`, `weight_kg`, `*_norm` (generated, for uniqueness and search)                                                                                                                                                   |
| sku_families / sku_min_stock / sku_equivalences                    | families (2 levels), minimum per warehouse, equivalence groups | `parent_id`; `min_qty`; `group_id`, `brand_norm`, `ref_norm`                                                                                                                                                                                                      |
| storage_nodes                                                      | fixed topology                                                 | `kind`, `holds_stock`, `path`, `depth`                                                                                                                                                                                                                            |
| containers / container_movements                                   | movable boxes + history                                        | `current_node_id`, `outbound_id` (packages)                                                                                                                                                                                                                       |
| stock_positions                                                    | indexed balances                                               | see §3                                                                                                                                                                                                                                                            |
| inventory_transactions / inventory_ledger                          | posted movements                                               | `txn_type`, `qty_delta`                                                                                                                                                                                                                                           |
| reservations                                                       | allocations per position                                       | `qty_initial`, `qty_open`                                                                                                                                                                                                                                         |
| inbound_orders/lines, putaway_tasks, suppliers                     | receiving                                                      | `qty_short`, `qty_excess`, `qty_damaged`, `supplier_id`, `unit_cost`, `last_received_at` (last cost/supplier are read from the latest receipt)                                                                                                                    |
| outbound_orders/lines, outbound_package_lines                      | shipping                                                       | `recipient_contact_enc` (AES-GCM)                                                                                                                                                                                                                                 |
| transfers / transfer_lines                                         | inter-warehouse                                                | in transit = shipped − received − lost                                                                                                                                                                                                                            |
| returns / return_lines                                             | returns + disposition                                          |                                                                                                                                                                                                                                                                   |
| count_sessions / count_lines                                       | counts                                                         | `qty_snapshot`, `version_snapshot`, `state`                                                                                                                                                                                                                       |
| replenishment_rules                                                | min/target per pick node                                       |                                                                                                                                                                                                                                                                   |
| customers (Sales, 0016/0017)                                       | customers of the company                                       | `number` unique, `tax_id` unique when set, `contact_enc` (encrypted phone/e-mail/street), `country/region/city`, `price_table_id`, `salesperson_id`, `invoice_type` + `payment_days` (checked pair), `credit_limit`, `active`; `discount_pct` unused since 0.6.27 |
| price_tables (Sales, 0017)                                         | named discount over the sale price; customers link to one      | `name_norm` unique per company, `discount_pct`, `active`; written by administrators only                                                                                                                                                                          |
| customer_visits (Sales, 0017)                                      | commercial visits per customer                                 | `visited_on`, `note`, `user_id`; insert-only                                                                                                                                                                                                                      |
| sales_orders / sales_order_lines (Sales, 0016)                     | internal sales orders per warehouse (no invoices)              | `status` DRAFT/CONFIRMED/CANCELLED, `revision` (idempotency of confirm), `outbound_id` → WMS outbound request; lines with price, discount, IVA, `core_unit_value` (0018)                                                                                          |
| sku_supersessions (WMS, 0018)                                      | old references leading to a current article                    | `old_brand_norm` + `old_ref_norm` unique per company, `kind` SUPERSEDED/OBSOLETE, `new_sku_id` (required unless OBSOLETE)                                                                                                                                         |
| sku_attributes / sku_attribute_values (WMS, 0018)                  | technical attribute definitions and values                     | definition per family or global (`name_norm` unique per family), `data_type` NUMBER/TEXT, `source` MANUAL/TECDOC; one value per article and attribute (`num_value` xor `text_value`)                                                                              |
| vehicles / vehicle_searches (Sales, 0018)                          | identified vehicles and every identification search            | `plate` (AA-00-00 form) and `vin` unique per company when set; `source` MANUAL/PROVIDER; searches: user, customer, query, outcome FOUND/NOT_FOUND/ADDED — personal data, retention open                                                                           |
| core_values / sales_settings (Sales, 0018)                         | core value per article; company core options                   | `value` EUR without IVA; `core_supplier_returns`, `core_partial_credit` (default false)                                                                                                                                                                           |
| sales_returns / sales_return_lines (Sales, 0019)                   | goods brought back from a dispatched order                     | number DVC-<WH>-n, `wms_return_id` (the WMS return at inspection), `credit_due` = goods value with IVA; lines per order line with qty and value                                                                                                                   |
| core_deposits / core_returns / core_supplier_returns (Sales, 0018) | cores sold, handed back, sent to suppliers                     | deposit per confirmed order line with a copy of the options in force; `qty_returned` ≤ `qty`, `credit_due` ≤ qty × value; returns ACCEPTED/PARTIAL/REJECTED (REJECTED ⇒ credit 0); supplier returns SENT → CREDITED                                               |

## 5. Indexes

Partial indexes on non-empty positions (`stock_positions_sku`, `stock_positions_holder`),
ledger by position / sku+time / txn, active reservations by position, pending outbox, audit by
company+time, sessions by user (active). Measured with the load harness (ADR-0030/0031) up to
100 000 positions and 10 M ledger rows: `docs/perf/LAST_RUN_*.md`.

**Query rule under RLS (ADR-0031).** RLS predicates use `current_setting()`, so the planner
cannot estimate their selectivity and badly underestimates rows of RLS-protected tables. A
query that joins a large table (ledger, audit) and then applies `ORDER BY … LIMIT` must limit
that table first in a sub-select and join only the selected rows. More generally, start from the
selective side: "the reservations of this order" starts from the order's lines (indexed), in a
`MATERIALIZED` CTE when the planner would otherwise start from the big table (ADR-0032 §3).

**Ledger totals (ADR-0032, migration 0010).** `position_ledger_totals` holds the sum of each
position's ledger deltas, maintained only by the `AFTER INSERT` trigger on the append-only ledger
(`SECURITY DEFINER`; the runtime role can read but not write it). Routine reconciliation compares
balances with these totals; `?full=true` and the restore verifier also check the totals against
the ledger itself.

## 6. Row-Level Security (defence in depth)

Policies use `app_company()` and `app_wh_visible(wh)` reading transaction-local settings
`app.company_id`, `app.wh_scope`. Missing context ⇒ no rows. Transfers are visible to either
side; transfer lines via `EXISTS` on visible transfers. Platform tables (users, sessions, audit,
keys) have no RLS and are only reachable through narrow service methods. Superusers and table
owners bypass RLS; the app never connects as owner.

## 7. Encryption at the column level

`users.phone_enc`, `mfa_totp.secret_enc`, `outbound_orders.recipient_contact_enc`,
`customers.contact_enc` (v0.6.26; phone, e-mail and street address) — registry in
`ENCRYPTED_FIELDS` (`platform/crypto/field-crypto.ts`). No plaintext mirrors, no search indexes
on these fields. See `docs/security/ENCRYPTION_AND_KEYS.md`.

## 8. Reviewed raw SQL

All queries use Drizzle `sql` templates with bound parameters. `sql.raw` is allowed only where
the identifier is a code constant; the security scan fails on any other occurrence:

| File                              | Why                                                             |
| --------------------------------- | --------------------------------------------------------------- |
| `platform/crypto/field-crypto.ts` | table/column identifiers from `ENCRYPTED_FIELDS` (key rotation) |
| `db/cli/verify-restore.ts`        | same constant (restore verification)                            |
| `wms/returns.service.ts`          | counter column chosen from a constant disposition map           |

DDL in `migrator.ts` (`ALTER ROLE … PASSWORD`) uses a password validated against
`[A-Za-z0-9_-]{12,128}` (dev/test only). Test-DB and restore-DB names are generated locally.
