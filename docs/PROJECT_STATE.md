# Project state — AutoLemon ERP v0.6.31-WMS

Owning module: repository. Last updated: 2026-12-28 (Europe/Lisbon). Archive:
`AutoLemon-ERP-v0.6.31-WMS.zip` (root `autolemon-erp/`); its SHA-256 is in the adjacent
`AutoLemon-ERP-v0.6.31-WMS.zip.sha256` (a file cannot contain its own hash).

## 1. Summary

Continuation of v0.5.0 (nothing restarted). Governing instructions: the product owner's
**Reusable Continuation Prompt v0.7** and **Production Readiness Gate v0.7** (`docs/governance/`,
2026-12-15), which replace the v0.6 "WMS first" versions after the owner decision of 2026-12-02. WMS release gate state: **`WMS_IN_PROGRESS`**
(`docs/WMS_RELEASE_GATE.md`: PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). **Not production-ready.**
The owner chose **Sales (without invoicing)** as the next module on 2026-12-14; its first slice
is in v0.6.26. **Owner decision (2026-12-02):** WMS
code-complete; development of other modules may proceed; environment verification and
independent review deferred until the full system is usable; no production release until the gate
passes.

v0.6.31 (2026-12-28, owner request "do all"): **Sales after the sale** — search → order in
preparation → counter sale; vehicle on the order; customer returns of dispatched goods (WMS
inspection + credit due); customer data export and erasure (RGPD, step-up, audited); vehicle
search retention setting and purge; Sales figures on the dashboard (ADR-0042). Migration 0019.
Also fixes the v0.6.30 Windows build (file names differing only in case).

v0.6.30 (2026-12-28): **housekeeping** — eslint/typescript-eslint upgraded, so the dev-only
minimatch advisories are fixed and their exceptions (expiring 2026-12-31) removed; old
minimum-release-age exclusions removed; web app split into WMS and Sales chunks (main script
504 → 309 kB). No migration, no product change.

v0.6.29 (2026-12-28, owner request): **parts search** — vehicle identification by Portuguese plate
or VIN with a search history (user, customer, query, result), offline VIN decode and a provider
interface with no provider connected (IMT has no open service); cross-references (OEM and
aftermarket equivalents, replaced and obsolete references, chains); technical-attribute filters
(number ranges, text); **cores** — deposit on sale, returns with inspection, credit due, supplier
credits, with the owner's three options (option 1 default; changes apply to future deposits
only); TecDoc and vehicle-data integrations listed as prepared, without connector (ADR-0041).
Migration 0018 (additive).

v0.6.28 (2026-12-15): **governance v0.7** — the owner's continuation prompt and readiness gate
updated for multi-module work and kept in `docs/governance/` (ADR-0040). Documentation only.

v0.6.27 (2026-12-14, owner request): **customer record** — price tables (administrators) instead
of a discount per customer, country / district-region / city / street, salesperson, Fatura (with
payment days) or Fatura-Recibo, plafond, visit log, last purchase and spend per year (ADR-0039).
Migration 0017. Last payment and plafond enforcement wait for invoicing.

v0.6.26 (2026-12-14, owner request): **Sales, first slice** — customers (NIF check, encrypted
contacts, usual discount) and internal sales orders that reserve stock by creating and allocating
a WMS outbound request through the WMS services (ADR-0038). No invoicing and no customer-facing
documents (certified-software rule). Migration 0016. Module optional (`ENABLED_MODULES`).

v0.6.25 (2026-12-14, owner request): **ERP home for administrators** — module menu (Armazém
active, Vendas announced) and a company dashboard with warehouse figures (stock value, minimum
alerts, open work, 14-day flow, throughput, catalogue readiness) and technical figures (API
traffic and response times, database, users, security) via `GET /api/admin/dashboard`
(ADR-0037). The web shell now has an ERP level and the Armazém module; Stock moved to
`#/stock`. No migration.

v0.6.24 (2026-12-03, owner request): complete frontend makeover — clean SaaS standard (Linear /
Stripe craft bar) in the AutoLemon brand; `apps/web/PRODUCT.md` and `DESIGN.md` added. Visual and
interaction only.

v0.6.23 (2026-12-03, owner request): styled dropdowns (customizable select), thin scroll bars,
more hover motion, smaller overall scale and sidebar logo. Visual only.

v0.6.22 (2026-12-03, owner request): modern, "techy" look — Geist fonts, Lucide icons, eased
hover and entrance motion (reduced motion respected), soft radii, split sign-in screen. Visual
only; three web dependencies added (fonts OFL-1.1, icons ISC).

v0.6.21 (2026-12-03, owner request): design pass within the template — grouped navigation,
clearer Stock results, product window with a key-figures row, pt-PT document states, wider
document lists. Visual only.

v0.6.20 (2026-12-02, owner request, release R4): the interface follows the owner's template —
dark 260 px sidebar with logo and lemon active item, mono breadcrumb, large title with a black
rule, black table headers, white search bar, Arial/Liberation Mono, square corners. Visual only.
The owner's four WMS change releases (R1–R4) are complete.

v0.6.19 (2026-12-02, owner request, release R3): "Stock" and "Pesquisa" merged into one screen
(search as you type, brand/family/availability filters, Reference · Description · Stock ·
Availability) and a product window (data, prices for admins, stock by location with actions,
all warehouses, last entry/exit, equivalences) — ADR-0036. Migration 0015 (read-only function
for per-warehouse totals).

v0.6.18 (2026-12-02, owner request, release R2): costs, suppliers and sale prices (ADR-0035) —
a simple supplier list; unit cost per receipt line (admin, also after receipt); last cost and last
supplier derived from the latest receipt; margin per article as a markup on cost; sale price with
and without IVA 23 %; costs, margins and prices visible to administrators only (enforced in the
API). Migration 0014 (additive).

v0.6.17 (2026-12-02, owner request, release R1 of the article/stock-screen changes): new article
model (ADR-0034) — an article is identified by **Brand + Reference** (unique ignoring case, spaces
and separators), with optional Reference 2 (in-house, unique), TecDoc reference (text only),
weight and family/sub-family; minimum stock per article per warehouse; transitive equivalences
that include references not in stock; search over every reference form with brand and family
filters; scanning accepts a reference written with or without spaces. Migration 0013 (drops
`manufacturer_ref`; existing articles without a brand get `SEM MARCA`). Next: R2 prices and
receiving (done in v0.6.18), R3 merged stock screen and product window, R4 styling.

v0.6.16 (2026-12-02, owner CI report): the CI Trivy image scan failed on 6 HIGH findings in the
base image's Debian packages (linux-pam, zstd, zlib), all with Debian security fixes; the runtime
image now applies Debian security updates at build time. No application change. Not verifiable in
this workspace (no Docker); confirmed by the next CI run.

v0.6.15 (2026-12-02, continuation, S-05 code part): the daily signed audit-digest job
(`pnpm audit:digest run`: create, re-verify every stored digest, record the run) and security
monitor alerts for a missed or failed run (`AUDIT_DIGEST_MAX_AGE_HOURS`, required in production);
migration 0012 (index). Also pinned `cross-spawn` 7.1.2 for a new critical dev-only advisory.
ADR-0033.

v0.6.14 (2026-11-18, owner CI report): `security:scan` failed in CI on a newly published
advisory in development tooling (GHSA-fc5q-39xc-vjpf, picomatch ReDoS, high, no fix released).
Production dependencies are clean. The audit policy is now enforced per advisory from
`docs/security/audit-exceptions.json` (production HIGH/CRITICAL always block; dev-only need a
dated exception, at most 90 days); SEC-OPEN-020 accepted until 2026-12-31. No product change.

v0.6.13 (2026-11-17, continuation, T-11 remainder): reconciliation is now incremental — a
database trigger keeps a running ledger total per position (migration 0010), so the routine check
reads one row per position; `?full=true` still sums the whole ledger. New race tests found three
more deadlocks (pick vs unpick, replenishment vs move, opposite status changes; under sustained
contention they failed with HTTP 500) — fixed with `lockRelocation`; exhausted deadlock retries
now return 503 `BUSY_RETRY`. A new picking load scenario found the order view slow under load
(p95 550 ms) — fixed with order-first queries and migration 0011 (p95 36 ms). ADR-0032.

v0.6.12 (2026-11-17, owner report): after e2e on Windows the API server kept running (only its
`cmd.exe` wrapper was stopped) and logged errors against the dropped test database every 5 s.
e2e now stops the whole process tree (`killTree`, `taskkill /T` on Windows). The owner commits
only releases that pass `pnpm test:all` on the Windows workstation (`docs/HANDOVER.md`).

v0.6.11 (2026-11-17, owner report): on Windows `pnpm test:all` passed everything except e2e,
which did not start — the test scripts ran `C:\Program Files\nodejs\node.exe` through the shell
unquoted. All scripts now spawn through `shellSafe` (regression test runs cmd.exe on Windows).
Tooling only.

v0.6.10 (2026-11-16, owner report): the `ledger-growth` reconciliation returned HTTP 500 on the
owner's Windows workstation — it exceeded the API's 15 s statement limit. Reconciliation now
aggregates first, has its own 60 s budget with one run per warehouse (409 otherwise), and every
statement timeout returns 503 `QUERY_TIMEOUT`. New setting `DB_STATEMENT_TIMEOUT_MS`. No
migration.

v0.6.9 session (continuation): the load harness gained the contended write path (create +
allocate outbound orders on the hottest SKUs), which exposed **deadlocks** in allocation and
stock moves, hidden from users by the retry but costing ~1 s each. Fixed with ordered row
locking (ADR-0031) and a regression test that reads PostgreSQL's deadlock counter (verified to
fail without the fix). New `ledger-growth` profile (10 M ledger rows), which found the activity
(ledger) page joining the whole ledger before limiting (4.1 s at 300 000 rows → 2.5 ms after
the fix). No migration.

v0.6.8 session: reproducible load harness (`pnpm test:load`, ADR-0030) with
provisional targets and a measured baseline — representative profile (20 000 SKUs, 100 000
positions, 25 users) met all provisional targets; stress (60 users) degraded without errors.
E-04 stays BLOCKED until the owner agrees the targets. No migration.

v0.6.7 session: control-bypass signals in the audit trail (V16.3.3) and a
recorded identity check for account recovery (V6.4.4) — ADR-0029. S-06 moved to BLOCKED (no
known code-level ASVS L2 gap; DAST/ENV items need an environment). No migration.

v0.6.6 session: requirement-level ASVS 5.0.0 L1+L2 self-assessment as code
(253 requirements, CI-checked; ADR-0028) and the code-level gaps it found: administrator session
controls, step-up for ending other own sessions, top-5000 common passwords, context-word screening,
120-bit recovery codes, Fetch-Metadata on reads, Clear-Site-Data on logout. No migration.

v0.6.5 session: signed audit-chain digests for off-site write-once storage
(SEC-OPEN-008 tooling, ADR-0027) — `pnpm audit:digest keygen|create|verify`; detects consistent
superuser rewrites and deletions that the hash chain alone cannot. No migration.

v0.6.4 session: in-application security monitoring (gate S-05 code part,
ADR-0026, migration 0009) — threshold and event alerts from the audit log, incremental + daily
full audit-chain verification, log + optional signed webhook delivery, Segurança page with
one-way acknowledgement.

v0.6.3 session: transfer reservations at the source (T-26: allocate → pick list →
dispatch consumes reservations; cancel releases; destination close guarded), near-expiry lot
report, offline breached-password corpus (T-04 code part) — ADR-0025, migration 0008.

v0.6.2 session: lots with expiry and FEFO allocation, requested lots, serial-number
uniqueness (database trigger), Node 26 CI job and attested release-candidate job (ADR-0024).

v0.6.1 session: activity export + cross-document search (F-12), operator/admin
manual and runbooks (E-05), replenishment scan prompt, gitleaks in the local security scan, and
a security fix — MFA reset now revokes passkeys.

v0.6.0 session: review of v0.5 (`docs/reviews/REVIEW-2026-11-10-v0.5.md`), passkeys and account
security, the missing WMS operations (quality status, units of measure, lots in transit,
un-pick/un-pack, topology lifecycle, transfer cancel), scan-verified destinations, retention,
module boundaries, route-inventory authorization, failure-injection and migration-upgrade tests,
accessibility sweep, and the release gate as code.

## 2. Status by area

| Area                                                                                                                | Status                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Identity: Argon2id, TOTP, **passkeys (WebAuthn)**, recovery codes, sessions, CSRF, throttling, step-up              | Completed & tested (automated); admin passkey policy mandatory in production                                                 |
| Self-service account security (password change, own sessions, passkeys, recovery codes)                             | Completed & tested                                                                                                           |
| RBAC, warehouse scope, tenant isolation, RLS, composite FKs, route-level guard                                      | Completed & tested (every API operation checked)                                                                             |
| Field encryption (AES-256-GCM envelope)                                                                             | Completed & tested with the local dev provider; **external KMS not implemented**                                             |
| Audit log (hash chain) + retention purge + security alerts + signed digests                                         | Completed & tested; digest schedule/write-once storage, log shipping and paging **not deployed**                             |
| WMS operations (see gate F-01…F-13)                                                                                 | Implemented & tested (F-01…F-13 PASS at developer level; pilot sign-off pending)                                             |
| Scan verification of destinations                                                                                   | Server-side check + required in UI for putaway/moves/container moves                                                         |
| Reliability: idempotency, concurrency, failure injection, rollback, upgrade rehearsal                               | Completed & tested                                                                                                           |
| Accessibility                                                                                                       | axe clean on every screen; manual screen-reader pass **not done**                                                            |
| CI workflow                                                                                                         | green on GitHub per owner report (v0.5 code); now also runs `api:check` and `gate:check`; signing/gated deploy **not done**  |
| Production infrastructure (WAF/ZTNA/TLS/private DB/backups/monitoring)                                              | Templates only — **NOT DEPLOYED / UNVERIFIED**                                                                               |
| Load/performance                                                                                                    | **Not run** — targets not agreed                                                                                             |
| Administrator home and dashboard (ADR-0037)                                                                         | Completed & tested (integration, unit, e2e + axe); traffic figures are per API process                                       |
| Sales: customer record, price tables, visits, yearly spend (ADR-0039)                                               | Completed & tested (integration 8, e2e + axe); plafond not enforced and last payment empty until invoicing                   |
| Sales after the sale: counter sale, vehicle on order, returns, RGPD export/erasure, retention, dashboard (ADR-0042) | Completed & tested (integration 4, e2e); credit notes wait for invoicing                                                     |
| Sales parts search: vehicles + history, cross-references, attributes, cores (ADR-0041)                              | Completed & tested (integration 7, unit 6, e2e + axe); no data provider or TecDoc connected; credit notes wait for invoicing |
| Sales slice 1: customers, internal orders reserving stock (ADR-0038)                                                | Completed & tested (integration incl. concurrent confirm, e2e + axe); no invoicing; owner/accountant confirmations pending   |

## 3. Migrations and rollback plan

v0.6.31 adds **`0019_sales_returns_and_privacy.sql`**: `sales_orders.vehicle_id`, `sales_returns`,
`sales_return_lines`, `sales_settings.vehicle_search_days`, `customers.erased_at`, DELETE on
`customer_visits`, `app_sales_retention_purge()`. Additive. Rollback: redeploy v0.6.30 (erased
customers stay anonymised).

v0.6.29 adds **`0018_parts_search_and_cores.sql`**: WMS `sku_equivalences.kind`,
`sku_supersessions`, `sku_attributes`, `sku_attribute_values`; Sales `vehicles`,
`vehicle_searches`, `core_values`, `sales_settings`, `sales_order_lines.core_unit_value`,
`core_deposits`, `core_returns`, `core_supplier_returns` — all with RLS (company or warehouse)
and composite foreign keys. Additive. Upgrade: `pnpm db:migrate`. Rollback: redeploy v0.6.28 (it
ignores the new tables and columns; an order with cores would then show totals without the
deposit).

v0.6.27 adds **`0017_customer_terms.sql`**: `price_tables`, `customer_visits` (RLS by company),
new customer columns (country, region, city, price table, salesperson, credit limit, invoice type
and payment days with a check) and an index for confirmed orders per customer. Existing non-zero
customer discounts become price tables. Additive; `customers.discount_pct` kept unused so that
v0.6.26 still runs after a rollback.

v0.6.26 adds **`0016_sales.sql`**: `customers`, `sales_orders`, `sales_order_lines` with RLS
(company / warehouse) and composite foreign keys to warehouses, articles and WMS outbound
requests. Additive. Rollback: redeploy v0.6.25 (it ignores the new tables; turning the module off
with `ENABLED_MODULES=wms` also hides it). v0.6.25 added no migration.

v0.6.19 adds **`0015_stock_by_warehouse.sql`**: a `SECURITY DEFINER` function returning aggregated
per-warehouse totals of one article for the caller's company (ADR-0036). Additive. Rollback:
redeploy v0.6.18.

v0.6.18 adds **`0014_costs_and_prices.sql`**: table `suppliers` (RLS), `inbound_orders.supplier_id`,
`inbound_lines.unit_cost` and `last_received_at` (back-filled from the document date for lines
already received), index `inbound_lines_last_receipt`, `skus.margin_pct`. Additive. Upgrade:
`pnpm db:migrate`. Rollback: redeploy v0.6.17 (it ignores the new table and columns).

v0.6.17 adds **`0013_article_model.sql`**: tables `sku_families`, `sku_min_stock`,
`sku_equivalences` (RLS, grants), new `skus` columns (`ref2`, `tecdoc_ref`, `family_id`,
`weight_kg`, generated `*_norm` columns), brand made mandatory (back-filled `SEM MARCA`),
uniqueness changed from `code` to Brand + Reference, **`manufacturer_ref` dropped**. Not purely
additive: v0.6.16 cannot run on the new schema (it would insert articles without a brand).
Upgrade: back up, then `pnpm db:migrate`. Rollback: **restore the pre-upgrade backup** and
redeploy v0.6.16. All data at this point is test data (owner, 2026-12-02).

v0.6.15 adds **`0012_audit_digest_runs_index.sql`** (one partial index on `security_audit_log`;
additive, quick — the matching rows are one per day). Rollback: redeploy v0.6.14 (it ignores the
index and the new setting) or `DROP INDEX security_audit_digest_runs; DELETE FROM schema_migrations
WHERE version = '0012';`.

v0.6.13 adds **`0010_ledger_totals.sql`** (new table `position_ledger_totals`, `SECURITY DEFINER`
trigger on the ledger, back-fill under a ledger write lock) and **`0011_order_lookup_indexes.sql`**
(two indexes). Both additive. Upgrade: `pnpm db:migrate` in a quiet period (OPERATIONS.md,
"Migrations that take locks"). Rehearsed by restoring a **pre-0010 backup** (16 Nov 2026, schema 0009) with `pnpm restore:smoke
<manifest>`: 0010 and 0011 applied, verifier PASSED including the new totals-vs-ledger check (small
dataset: 4 positions); and by the upgrade test (populated v0.5.0 schema → current, totals
back-filled exactly). On the 10.1 M-row ledger the back-fill aggregate took 1.5 s with the data
freshly written and cached; expect more from a cold disk. Rollback: redeploy
v0.6.12 — it does not read the new table and the trigger only maintains it; to remove both
migrations: `DROP TRIGGER inventory_ledger_totals ON inventory_ledger; DROP FUNCTION
inventory_ledger_totals(); DROP TABLE position_ledger_totals; DROP INDEX reservations_outbound_line;
DROP INDEX containers_outbound; DELETE FROM schema_migrations WHERE version IN ('0010','0011');` —
or restore the pre-upgrade backup.

v0.6.9–v0.6.12 add **no migration**. v0.6.10 adds the optional setting `DB_STATEMENT_TIMEOUT_MS`
(ignored by older versions). Rollback: redeploy v0.6.8.

v0.6.8 adds **no migration** and no runtime change (test tooling, CI and docs only). Rollback:
redeploy v0.6.7.

v0.6.7 adds **no migration**. Rollback: redeploy v0.6.6 (the reset endpoints then accept requests
without a verification body again; recorded audit entries stay).

v0.6.6 adds **no migration**. Rollback: redeploy v0.6.5. Recovery codes issued by v0.6.6 (6 groups)
are rejected by v0.6.5's format check — users who enrolled or regenerated codes under v0.6.6 must
regenerate them after a rollback (TOTP and passkeys are unaffected).

v0.6.5 adds **no migration** (tooling only). Rollback: redeploy v0.6.4; existing digest files
stay verifiable with any later version.

v0.6.4 adds **`0009_security_monitoring.sql`** (additive: two new platform tables, one trigger,
one index on `security_audit_log (occurred_at, action)`). Upgrade: `pnpm db:migrate`; rehearsed by
restoring the **v0.6.3 backup** of this session, which applied 0009 and verified. Rollback:
redeploy v0.6.3 (it ignores the new tables; alerts simply stop) or restore the pre-upgrade backup.

v0.6.3 adds **`0008_transfer_reservations.sql`** (additive: nullable `reservations.transfer_line_id`
with composite FK, `outbound_line_id` relaxed to nullable, CHECK "exactly one demand line" — true
for every existing row —, partial index, `transfer_lines.qty_reserved` default 0). Upgrade:
`pnpm db:migrate`; rehearsed by restoring a **v0.6.2 backup** (`restore:smoke <manifest>`), which
applied 0008 and verified. Rollback: first cancel or dispatch transfers that hold reservations
(v0.6.2 code cannot consume or release transfer reservations, so that stock would stay
reserved), then redeploy v0.6.2; or restore the pre-upgrade backup.

v0.6.2 adds **`0007_lots_and_serials.sql`** (additive: new table, nullable column, trigger;
existing lots back-filled without expiry). Rollback: redeploy v0.6.1 — it ignores the new table
and column, but the serial trigger stays active (it only refuses states that were already
invalid). To remove it, restore the pre-upgrade backup.

New: `0004_passkeys_and_account.sql`, `0005_wms_completion.sql`, `0006_retention.sql` — all
additive (new tables/columns with defaults, widened CHECK, back-fill of lots in transit, a
SECURITY DEFINER purge function). Upgrade: `pnpm db:migrate`. Rehearsed by
`tests/integration/reliability.test.ts` (v0.5 schema + data → current) and by `pnpm restore:smoke`
restoring a real v0.5 backup and upgrading it. Rollback: redeploy the previous application (the
schema change is backward compatible) or restore the pre-upgrade backup; no down migrations
(`docs/DATABASE.md` §1a).

## 4. Last verified command outputs (workspace, 2026-12-28; representative/ledger-growth 2026-11-17)

Environment: Ubuntu 24.04, Node **22.23.5**, pnpm **12.18.0**, PostgreSQL **16.15** (disposable
local cluster), 2 vCPU / 7.8 GB, Google Chrome for Testing for Playwright. Docker, PostgreSQL 18
and Node 26 were not available here.

| Command                                                    | Result                                                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check` / `lint` / `typecheck`                 | clean; documentation gate 185 files, 498 exported symbols; no file names differing only in case                                                     |
| `pnpm api:check`                                           | OpenAPI matches code (154 paths)                                                                                                                    |
| `pnpm gate:check`                                          | `WMS_IN_PROGRESS`; PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1; owner decision shown                                                                  |
| `pnpm test:all`                                            | exit 0 — unit 69, integration 100 (incl. `sales-care` 4, `parts-search` 7), security 122, e2e 2 (axe on 7 Vendas screens); no API/Vite process left |
| `pnpm db:migrate` + `pnpm db:seed` on a **fresh** database | 19 migrations; seed OK                                                                                                                              |
| `pnpm test:load` (smoke)                                   | PASSED — 180.6 req/s, 0 errors (v0.6.31)                                                                                                            |
| `pnpm test:load -- --profile representative`               | **FAILED** one provisional target (v0.6.10 run) — 25 users: 125 req/s, 0 errors, 0 deadlocks, `order_pick` p95 1 017 ms (> 1 000)                   |
| `pnpm test:load -- --profile ledger-growth`                | PASSED (v0.6.10 run) — 10.1 M ledger rows: 130 req/s, 0 errors, 0 deadlocks; routine reconciliation 467 ms, deep 11.1 s                             |
| `pnpm security:scan`                                       | all PASS incl. **gitleaks 8.24.3**; production audit clean; SBOM 125 components; `pnpm audit` no known vulnerabilities, no exceptions               |
| `pnpm backup:local` / `restore:smoke`                      | written (off-site NOT CONFIGURED) / PASSED (2.3 s)                                                                                                  |
| `pnpm build`                                               | contracts + API + web (main 311 kB / 97 kB gzip; WMS chunk 150 kB, Sales chunk 53 kB)                                                               |

Not run here: Docker Compose stack, PostgreSQL 18, Node 26, CodeQL/Trivy (CI only), DAST, the
stress profile (last run v0.6.8), load on production-equivalent hardware or over a network,
availability/soak tests, screen-reader testing, the owner's Windows run of v0.6.13, any
production control.

## 5. Clean-room verification from the ZIP

Run 2026-12-28 on the v0.6.30 archive: copied only the ZIP + `.sha256` into an empty directory
**whose path contains a space** (`/tmp/cr 37`) and followed `README-LOCAL-TESTING.md` "Without
Docker (native PostgreSQL)" (local PostgreSQL 16.15, fresh database). Linux only; the Docker
image build and Trivy image scan run only in CI (no Docker in this workspace).

| Step                                                        | Result                                                                                                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sha256sum -c`                                              | OK                                                                                                                                                  |
| extract → `autolemon-erp/`                                  | OK — no `.env`, `node_modules`, `.git`, `invitations-dev.txt`, backups, artifacts, `*.pem` or dumps                                                 |
| `pnpm install --frozen-lockfile`                            | OK (Node 22.23.5, pnpm 12.18.0)                                                                                                                     |
| `cp .env.example .env` → `pnpm db:migrate` → `pnpm db:seed` | 18 migrations applied (0001…0018); seed OK                                                                                                          |
| `pnpm test:all`                                             | exit 0 — unit 69, integration 100 (incl. `sales-care` 4, `parts-search` 7), security 122, e2e 2 (axe on 7 Vendas screens); no API/Vite process left |
| `pnpm security:scan` (as the CI verify job)                 | exit 0                                                                                                                                              |
| `pnpm backup:local` → `pnpm restore:smoke`                  | PASSED (2.2 s)                                                                                                                                      |
| `pnpm build`                                                | contracts + API + web (main 311 kB / 97 kB gzip; WMS chunk 150 kB, Sales chunk 53 kB)                                                               |

The final archive differs from the clean-room archive only in this section.

## 6. Known vulnerabilities and residual risks

- `pnpm audit`: no known vulnerabilities (2026-12-28); no exceptions; the critical cross-spawn
  advisory stays fixed by an override (7.1.2).
- Release blockers: SEC-OPEN-002/003/004 (corpus to be provisioned)/005/007/008/010/012/013/018 (see
  `docs/security/SECURITY_OPEN_ITEMS.md`).
- Residual: staff may still use TOTP (phishable); API clients may omit the destination scan;
  same-company idempotency-key existence is observable (accepted, SEC-OPEN-019); transfer
  reservations do not expire on their own (a forgotten transfer keeps stock reserved until it is
  dispatched or cancelled — visible in the transfer's "Reservado" column); security alert
  thresholds are per company, not per user/IP; with several API replicas a new alert can be
  delivered twice (receivers de-duplicate on `alert.id`); consistent audit rewrites after the
  latest stored digest are not detected until compared with the next one (digest interval =
  exposure window); ASVS partial items V12.3.1, V13.2.4 and 13 environment items (ADR-0028/0029); control-bypass
  signal counts are per API process; parser-level rejections carry no actor; load
  baseline measured on 2 vCPU with the generator on the same machine, targets provisional;
  allocation now locks all candidate positions of the document's SKUs up front, so two orders for
  the same hot SKU serialise for the whole allocation (ADR-0031); stock relocations lock source and
  target together (ADR-0032); pack/unpack rely on the order lock (reviewed, not race-tested);
  the deep reconciliation (`?full=true`) is still linear in ledger size (60 s budget, one per
  warehouse) — the routine check is not; every ledger insert also updates one totals row;
  migrations 0010/0011 block writes while they run (ledger back-fill; two indexes); no fixed cap on concurrent sessions per user (documented compensating controls); the
  dashboard's traffic and response-time figures are per API process and reset on restart (not a
  monitoring system, ADR-0037), and its queries scan the company's stock positions on every
  load (fine at the measured sizes; to be revisited with the representative profile); the
  vehicle search history (personal data) has no retention purge yet and the core-deposit IVA
  treatment is unconfirmed (ADR-0041); the reference search uses substring LIKE without trigram
  indexes (fine below ~50 k articles).

## 7. Next three tasks

1. **Owner decisions from v0.6.29**: vehicle-data provider and TecDoc licence (paid — approval
   needed), IVA on core deposits (accountant), retention of the vehicle search history, whether
   returned cores enter WMS stock. Then: **Sales, next slice** (customer types; counter sale in
   one step; delivery status back to the order; returns; Sales figures on the dashboard). No
   invoicing.
2. Owner review of Sales, the ERP home/dashboard and R1–R4 with real-looking data; accountant
   confirms that internal orders are not customer documents; owner confirms that sales staff may
   see sale prices.
3. Re-run the representative load profile (new stock screen, article search, dashboard).

Deferred by the owner until the full system is usable: O-02, E-04, S-03, staging (T-05).
