# Changelog

All notable changes. Owning module: repository. Format: Keep a Changelog; versioning: SemVer.

## [0.6.31-WMS] — 2026-12-28

Owner request ("do all"): the next Sales slice and the pending personal-data items (ADR-0042).
Migration **0019** (additive). Gate state stays **`WMS_IN_PROGRESS`**.

### Added

- **From search to sale:** "Procurar peças para este veículo" (Identificação) and "Adicionar à
  encomenda" (Pesquisa de peças) build an order in preparation that the Encomendas form opens
  with customer, vehicle and lines; **Venda ao balcão** creates and confirms in one step.
- **Vehicle on the order** (`vehicleId`): shown on the order and in the list; orders found by
  plate.
- **Customer returns of goods** from dispatched orders: units go to a WMS inspection node as a
  return (order number as reference); the value with IVA becomes credit due (DVC-<WH>-n).
- **RGPD:** export of everything held about a customer (JSON) and erasure (anonymisation, visits
  deleted, searches/vehicles unlinked; refused while cores, credit or drafts are open) — both
  administrators, step-up, audited. Vehicle-search retention period in Vendas → Definições,
  purged by the retention job (`app_sales_retention_purge`).
- **Dashboard:** Sales section — sold this month, drafts, credit due, cores out, identifications,
  6-month chart and top customers.
- `pnpm lint` refuses files whose names differ only in letter case in one folder.
- Tests: integration `sales-care` (4); e2e counter sale from identification; screenshots.

### Fixed

- v0.6.30 on Windows: `apps/web/src/pages/sales.ts` clashed with `Sales.tsx` (case-insensitive
  file system) and TypeScript failed. Renamed to `sales-pages.ts` / `wms-pages.ts`.

### Changed

- `RetentionService` runs module purge jobs (`moduleJobs`) and audits their counts.
- Docs: API, DATABASE, AUTH_AND_RBAC, THREAT_MODEL, manual 5a, NEXT_TASKS, PROJECT_STATE,
  governance gate (SA-04, SA-08, SA-15).

## [0.6.30-WMS] — 2026-12-28

Housekeeping before the year end. No product change, no migration. Gate state stays
**`WMS_IN_PROGRESS`**.

### Changed

- eslint 10.14.0 → **10.17.0** and typescript-eslint 8.72.1 → **8.77.0** (development only):
  minimatch now resolves to 11.0.28, so the two minimatch advisories are fixed and their audit
  exceptions (due to expire 2026-12-31, SEC-OPEN-009) are removed. `pnpm audit`: no known
  vulnerabilities.
- `pnpm-workspace.yaml`: the minimum-release-age exclusions for the November same-day patches
  are removed (all now past the age limit; SEC-OPEN-011 closed).
- Web app split by module: warehouse and Sales pages load as their own chunks the first time
  they are opened. Main script 504 kB → 309 kB (97 kB gzip); WMS chunk 150 kB, Sales 46 kB.
- Test `audit-policy`: an empty exceptions file is valid.
- Docs: DEPENDENCIES, CI-CD-SECURITY, SECURITY_OPEN_ITEMS, ASVS (V15.2.1), PROJECT_STATE.

## [0.6.29-WMS] — 2026-12-28

Owner request: a vehicle identification form (plate or VIN → make, model, year, engine, VIN;
ready for TecDoc), a search history with the user and the customer, cross-references (OEM →
every aftermarket equivalent, obsolete and replaced references), technical filters (height,
width, amperage…) and full management of cores and their credit (ADR-0041). Migration **0018**
(additive). Gate state stays **`WMS_IN_PROGRESS`**.

### Added

- Vendas → **Identificação**: Portuguese plate (four formats) or VIN; saved vehicles per
  company; offline VIN decode (maker, indicative model year, check digit) pre-fills the manual
  entry; every search recorded (user, customer, query, result) and listed. Provider interface
  `VehicleLookupProvider` — none connected (IMT has no open service; providers are paid).
- Vendas → **Pesquisa de peças**: any reference leads to replaced/obsolete references (chains
  followed to the current article), every OEM and aftermarket equivalent, and the catalogue
  articles with free stock and price; family and attribute filters (number ranges, text).
- WMS article editor: equivalence type (Origem (OEM) / Aftermarket), **Referências antigas**
  (substituída / obsoleta), **Atributos técnicos** values; page panel to define attributes per
  family. Article searches accept `attr` filters and match replaced references.
- Vendas → **Cascos**: deposits opened on confirm, returns with inspection (aceite / parcial /
  rejeitado), credit due, sending to a supplier and recording its credit; core values per article
  (administrators). Customer record shows cores still out and credit due.
- Vendas → **Definições** (administrators): core options 2 (supplier returns) and 3 (partial
  credit / rejection), option 1 always on; changes apply to deposits opened afterwards (each
  deposit keeps its options); audited. Prepared integrations (TecDoc, vehicle data) listed with
  "no connector"; `GET /api/admin/integrations`.
- Tests: integration `parts-search` (7), unit `vehicle` (6), e2e steps for identification, parts
  search, settings, core value and a partial core return (axe on all 7 Vendas screens).
- ADR-0041; seed: an OEM reference, a replaced reference, an attribute and an article with a core.

### Changed

- Sales order totals: `core` (deposit) added; IVA on goods + deposit (to be confirmed by the
  accountant). Cancelling an order cancels its open deposits and is refused once a core came back.
- `/api/sales/w/{wh}/articles`: `q` optional when `familyId` or `attr` is given.
- Test `sales`: an owner-DB query is now scoped to its company (it could see another test's
  order with the same number).
- Docs: API, DATABASE, AUTH_AND_RBAC, THREAT_MODEL, manual 5a, NEXT_TASKS, HANDOVER, README,
  governance status table and gate (SA-12…SA-15).

## [0.6.28-WMS] — 2026-12-15

Documentation release: the owner's governing documents move to v0.7 and into the repository
(ADR-0040). No code or schema change. Gate state stays **`WMS_IN_PROGRESS`**.

### Added

- `docs/governance/AutoLemon_ERP_Reusable_Continuation_Prompt_v0.7.md`: multi-module
  development under owner authorization, WMS-only mode kept, Portuguese invoicing constraints,
  production release still gated, the owner's handover conventions.
- `docs/governance/AutoLemon_ERP_Production_Readiness_Gate_v0.7.md`: WMS items with IDs and the
  current status, module authorization log, Sales (SA-xx) and Invoicing (IN-xx) readiness.
- ADR-0040.

### Changed

- `docs/WMS_RELEASE_STATUS.json` `gateSource` points to v0.7; gate re-rendered.
- PROJECT_STATE, HANDOVER, NEXT_TASKS: removed "the continuation prompt still says WMS only".

## [0.6.27-WMS] — 2026-12-14

Owner request: price tables instead of a discount per customer; address as country /
district-region / city / address; a salesperson per customer; last visit, last purchase, last
payment, creation date, spend per year (restarting each 1 January, history kept), plafond, and
invoicing type Fatura (30 days) or Fatura-Recibo (ADR-0039). Migration **0017** (additive).

### Added

- **Price tables** (administrators): name + discount over the sale price; customers link to one;
  new order lines take its discount. Existing per-customer discounts become tables
  "Desconto N %".
- **Customer record**: country (default PT), district/region (list of PT districts and autonomous
  regions), city, street address (encrypted with phone/e-mail), salesperson (admin or `sales.view`
  holder, not disabled; invited counts), price table, Fatura (payment days, default 30) or Fatura-Recibo, plafond,
  creation date.
- **Activity**: last visit, last purchase, spend this year and per past year (confirmed orders
  with IVA, all warehouses), last payment ("none yet" until invoicing).
- **Visits** log per customer (date, what happened, who).
- Customer list: search by city too, filter by salesperson; columns city, salesperson, table.
- Web: Clientes rebuilt (list + record + edit form + visits); Tabelas de preços screen.
- Seed: tables Oficinas 10 % and Revenda 15 %, terms and a visit.
- Tests: `sales.test.ts` 8 (price tables, salesperson rule, terms, visits, yearly spend across
  years), contract tests; e2e creates a table, a customer with terms and a visit.

### Changed

- `discountPct` is no longer accepted on customers (use a price table). `customers.discount_pct`
  stays in the database, unused, for rollback.

## [0.6.26-WMS] — 2026-12-14

Owner request: "keep developing the sales module" (no invoicing). First Sales slice: customers
and **internal** sales orders that reserve stock through the WMS (ADR-0038). Customer-facing
quotes/order notes are deliberately absent: in Portugal they must come from certified software,
like invoices. Migration **0016** (additive). Gate state stays **`WMS_IN_PROGRESS`**.

### Added

- Module `sales` (requires `wms`; on by default, `ENABLED_MODULES=wms,sales`; with `wms` alone
  its routes are absent). Permissions `sales.view`, `sales.manage`.
- **Customers**: number, business/private, NIF with check digit (or EU VAT number), encrypted
  phone/e-mail/address, usual discount, note, active; search by name, number or NIF.
- **Internal orders** per warehouse: article lookup with free stock and price; lines priced from
  the article's sale price (or typed) with the customer's discount by default; net, IVA 23 % and
  totals; draft → confirm → the WMS outbound request is created and stock reserved (idempotent,
  also under concurrent confirms) → cancel releases it. Progress (reserved, dispatched) from the
  WMS on the order.
- Web: Vendas layout (Encomendas, Clientes); module menu and home open it; staff with both
  modules switch in the sidebar. Seed: two customers and one draft order.
- Tests: `sales.test.ts` (5), contract tests (NIF, discount, order), module-boundary rules for
  Sales; e2e creates a customer and an order and confirms it; the accessibility sweep covers
  Vendas.

### Changed

- Acceptance suite runs with `ENABLED_MODULES=wms` (gate F-13: WMS alone).
- `.env.example`: `ENABLED_MODULES=wms,sales`. **Existing `.env` files keep `wms`** — change that
  line to see Vendas in `pnpm dev`.

## [0.6.25-WMS] — 2026-12-14

Owner request: start the multi-module ERP (next module: Sales, without invoicing — invoicing will
be built in-house later, so none of it is implemented now). First step: a main page for
administrators only with a main menu to choose the ERP module, and a dashboard with the important
technical and performance figures of every part of the business (ADR-0037). No migration. Gate
state stays **`WMS_IN_PROGRESS`**.

### Added

- **Início** (administrators' landing screen): module menu (Armazém active with its version and
  key figures; Vendas announced as "Em desenvolvimento", not clickable) and the company dashboard:
  - Armazém: stock value at last cost, articles under their minimum / with no free stock, open
    work, 30-day dispatches and average lead time, 14-day chart of units received vs dispatched,
    a row per warehouse, catalogue readiness (articles without cost or margin).
  - Sistema: API requests, p50/p95/p99 response time, 4xx/5xx, event-loop delay, database
    latency/size/cache/pool, users (incl. active without MFA), open sessions, 24 h security
    summary (sign-ins, denials, open alerts, audit chain, outbox), server.
  - Refreshes every minute; charts have a legend, hover tooltip and a "Ver tabela" view.
- `GET /api/admin/dashboard` (administrators only, 403 for staff). WMS figures come from the
  WMS module (`WmsDashboard`), technical figures from the platform (`SystemOverview`); in-process
  request metrics (`RequestMetrics`, Fastify `onResponse` hook).
- Tests: `tests/integration/dashboard.test.ts` (4), `request-metrics.test.ts` (3 unit); e2e covers
  the home, its accessibility and the module switch; the accessibility sweep covers both menus.

### Changed

- The web shell has two levels: the ERP level (Início + company administration: Administração,
  Auditoria, Segurança, A minha conta) and the Armazém module (with "Menu principal" back for
  administrators). Stock moved from `#/` to `#/stock`; staff still land on Stock.
- Breadcrumb links back to the home and to the module; the logo shows "ERP" at the ERP level.

## [0.6.24-WMS] — 2026-12-03

Owner request: a complete frontend makeover using the impeccable, UI/UX Pro Max and Web Interface
Guidelines skills. Owner's choices: main users are warehouse operators and managers on desktop and
tablet; keep the logo and the lemon/black colours; direction **clean SaaS standard** (Linear /
Stripe Dashboard craft level). Visual and interaction only — no API, data or migration change.
Gate state stays **`WMS_IN_PROGRESS`**.

### Changed

- **Look**: cool neutral ground, white panels with hairline borders and soft layered shadows,
  ink actions, lemon only for "current" (active screen icon and dot, selection, focus halo, chosen
  dropdown option). Sentence-case 22 px page titles with a quiet purpose line and numbered steps;
  the big upper-case title and black rule are gone.
- **Tables**: light header row, roomier rows, hovered rows tint; empty states centred.
- **Controls**: 36 px buttons and fields with subtle press feedback; inputs, selects and dropdown
  lists restyled to match; notices with a full border and a leading icon instead of a side stripe.
- **Sidebar**: quieter navigation (active = soft tint + lemon icon and dot), smaller logo, dark
  warehouse switcher, slimmer account block. **Breadcrumb** is a real navigation landmark.
- **Stock**: 44 px search with a `/` keyboard shortcut and hint, results in a bordered table.
- **Product window**: white header with the reference, "Fechar Esc", key figures in one divided
  strip; Tab stays inside the window, Esc or a click outside closes it, focus returns to the row.
- **Sign-in / activation**: page title above the form card.
- Web Interface Guidelines: browser tab title follows the screen; `theme-color`; `color-scheme`;
  lemon text selection; ink caret; `touch-action: manipulation`; placeholder ends with "…";
  overscroll containment in the window.
- Docs: `apps/web/PRODUCT.md` (product truth), `apps/web/DESIGN.md` (rules),
  `docs/DESIGN_SYSTEM.md` (tokens and measured contrast).

## [0.6.23-WMS] — 2026-12-03

Owner requests: more hover motion, styled dropdowns and scroll bars, smaller logo and an overall
smaller, cleaner scale. Visual only. Gate state stays **`WMS_IN_PROGRESS`**.

### Changed

- **Dropdowns**: on Chrome/Edge 135+ every `<select>` opens a styled list (rounded, shadowed,
  slides in; hovered option shifts right; the chosen one is lemon) and its chevron turns as it
  opens. Other browsers keep their native list with the same closed look. Still real `<select>`
  elements, so keyboard, screen readers and tests work as before.
- **Hover motion**: clickable rows get an ink edge, their reference underline draws in and the
  availability dot grows; primary buttons get a lemon sheen; menu icons tilt and grow; the search
  icon grows on focus; "Sair" nudges its icon. Reduced motion still turns all of it off.
- **Scroll bars**: thin and quiet (light grey on light screens, faint white on the menu).
- **Scale**: base text 14 px (was 15), page titles 36 px, search bar 48 px, key figures 36 px;
  sidebar 232 px with a smaller logo and "ERP · ARMAZÉM"; compact menu — all sections now fit on
  a 900 px-high screen.

## [0.6.22-WMS] — 2026-12-03

Owner request: "more modern and fluid, icons, modern fonts, hover animations — modern and
techy". Visual only — no API, data or migration change. Gate state stays **`WMS_IN_PROGRESS`**.

### Changed

- **Fonts**: Geist and Geist Mono (variable, self-hosted through the build — no external font
  requests, CSP `font-src 'self'` unchanged), replacing Arial / Liberation Mono.
- **Icons** (Lucide) on every menu item, the search bar, the product window (close, key figures,
  section titles) and "Sair". Icons are decorative; labels still name everything.
- **Motion**: screens rise in on navigation, panels ease in, the product window pops in over a
  blurred backdrop, the title rule draws in; buttons lift slightly on hover, menu items slide and
  their icon turns lemon, the active item glows; inputs get a lemon focus halo in addition to the
  ink outline. Everything respects "reduce motion" (no animation at all).
- **Shape**: soft radii (6–16 px) on panels, inputs, buttons, tables, pills and the dialog.
- Workflow steps shown as numbered chips; availability dots are round.
- **Sign-in and activation screens**: split layout with the logo, a short description and a
  dotted lemon grid on the dark side.
- Fixed: the product window is now rendered at page level, so animated screens cannot offset it;
  list/detail screens no longer overflow to the right.

- E2E runs with `reducedMotion: 'reduce'`, so the axe accessibility checks see the settled
  screen instead of sampling a fade-in (a fast machine flagged colour contrast mid-animation).

### Dependencies

- Added `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` 5.3.0 (OFL-1.1) and
  `lucide-react` 1.87.0 (ISC). `pnpm security:scan` passes (no advisories, no copyleft).

## [0.6.21-WMS] — 2026-12-03

Owner request: improve the interface design within the template. Visual and wording only — no
API, data or migration change. Gate state stays **`WMS_IN_PROGRESS`**.

### Changed

- **Navigation** grouped into Stock, Operações, Análise and Configuração; more compact items; the
  account link moved under the user's name next to "Sair"; smaller logo so more fits on screen.
- **Stock screen**: result count ("4 artigos", with a note at the 100-result limit), the
  reference as a bold monospace link with the brand under it, larger stock figure, availability as
  a square colour marker plus text, white row highlight on hover.
- **Product window**: dark header with the reference in large monospace and brand — description;
  a top row of key figures (free here with availability and minimum, free in all warehouses, sale
  price with IVA for administrators); sections titled Artigo, Custos e preços, Stock em …, Todos
  os armazéns, Equivalências; "Ver por localização (n)".
- **Document states in pt-PT** everywhere (Rascunho, Aberta, Em receção, Alocada, Em curso, Em
  trânsito, Fechada, Anulada, …) instead of the internal codes (CLOSED, DRAFT, …).
- Receção, Saídas, Transferências and Contagens: the document list column is wider (2:3) and
  document numbers no longer break across lines.

## [0.6.20-WMS] — 2026-12-02

Owner request, release R4 of the WMS article and stock-screen changes: the interface follows the
owner's template (`product-interface-example.svg`). Visual only — no API, data or migration
change. Gate state stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1).

### Changed

- Colours: background #F8F7F2, ink #101218 (text, sidebar, table headers, primary buttons),
  secondary text #5A606A, dividers #D5D8D5, lemon #E9FF36 as the only accent.
- Fonts: Arial for text, Liberation Mono for references, breadcrumb and "ERP". Square corners.
- Layout: 260 px dark sidebar with the AutoLemon logo, "ERP" and navigation (active item filled
  lemon); warehouse, user and "Sair" at its bottom (the top bar is gone); breadcrumb
  `AUTOLEMON ERP / ARMAZÉM / <ECRÃ>` and "ERP · ARMAZÉM" under the logo, so the module is always named; large upper-case page title over a black rule; tables with a black
  header row; the Stock screen has the template's large white search bar.
- `docs/DESIGN_SYSTEM.md`: new tokens and measured contrast (all text pairs ≥ 4.5:1).

## [0.6.19-WMS] — 2026-12-02

Owner request, release R3 of the WMS article and stock-screen changes: one stock/search screen
and the product window (ADR-0036). Gate state stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 ·
BLOCKED 10 · NOT_RUN 1). One migration (0015, a read-only function).

### Changed

- **"Stock" and "Pesquisa" are one screen** (Stock): search as you type over every article
  reference, barcode and description, filters Marca / Família / Disponibilidade, results
  Referência · Descrição · Stock · Disponibilidade ("Sem stock", "Stock baixo" at or below the
  warehouse minimum, "Em stock"). Documents, locations and boxes appear under "Outros
  resultados". The separate "Pesquisa" screen is removed.
- Dropdowns show the screen's own empty choice ("Todas", "— sem família —") instead of a generic
  "— escolher —" next to it.

### Added

- **Product window** (click an article): article data, last supplier, last entry and last exit,
  cost and sale price with and without IVA (administrators), stock here with the total expandable
  per location (with Move and quality-status actions), totals in all warehouses, equivalences
  with their free stock here.
- API: `GET /api/wms/w/:wh/stock/articles` and `GET /api/wms/w/:wh/stock/articles/:skuId`.
- Migration 0015: `wms_sku_stock_by_warehouse(sku)` — aggregated per-warehouse totals of one
  article for the caller's company, so staff see other warehouses' quantities without wider access.
- Tests: `tests/integration/stock-screen.test.ts` (4); acceptance test checks the last exit;
  e2e opens the product window, changes a quality status there and searches on the same screen.

## [0.6.18-WMS] — 2026-12-02

Owner request, release R2 of the WMS article and stock-screen changes: costs, suppliers and sale
prices (ADR-0035). Gate state stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 · BLOCKED 10 ·
NOT_RUN 1). One additive migration (0014).

### Added

- **Suppliers**: simple company list (`GET/POST /api/wms/suppliers`); an inbound document may
  name its supplier. Receção: "Fornecedor" on a new entry and "Novo fornecedor".
- **Unit cost per receipt line** (EUR without IVA, up to 4 decimals), set by an administrator on
  a new entry or later with `PUT /api/wms/w/:wh/inbound/:id/costs` (also changes the supplier; any
  state but cancelled).
- **Last cost and last supplier** of each article, from its most recent receipt (a cost added
  later is picked up automatically).
- **Margin per article** = markup on cost (owner's answer): sale price without IVA = last cost ×
  (1 + margin), rounded to cents; with IVA 23 % on the rounded net. No margin or no cost → no
  sale price.
- Artigos: "Últ. fornecedor" for everyone; "Custo", "Margem", "PVP s/ IVA", "PVP c/ IVA" and the
  margin field for administrators only. Receção: cost column and "Guardar custos" for
  administrators; lines show reference and brand.
- Seed: a supplier, margins and one costed delivery in Porto.
- Tests: `tests/integration/prices.test.ts` (5); unit tests for cost/margin input; e2e adds a
  supplier, a cost and checks the price with IVA.

### Security

- Costs, margins and prices are **administrator-only in the API**: staff responses omit the
  fields; staff sending a cost or a margin get 403.

## [0.6.17-WMS] — 2026-12-02

Owner request, release R1 of the WMS article and stock-screen changes. Gate state stays
**`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). One migration (0013).

### Decision recorded

- **Owner decision (2026-12-02):** WMS code-complete; development of other modules may proceed;
  environment verification and independent review deferred until the full system is usable; no
  production release until the gate passes. Shown in the gate (`ownerDecision` in
  `WMS_RELEASE_STATUS.json`).

### Changed

- **Article identity is Brand + Reference** (ADR-0034): unique per company ignoring case, spaces
  and separators (`0 986 494 123` = `0986494123` for the same brand; another brand may use the
  same reference). Brand is mandatory; references may contain single inner spaces.
  `manufacturer_ref` is removed. Selects and labels show `Reference · Brand · Description`.
- **Scanning** a reference compares letters and digits only; scan payloads may contain inner
  spaces. An unplanned scan of a reference that two brands share is refused (not guessed).
- CSV import columns: `code, brand, description` (required), `base_uom, ref2, tecdoc_ref,
weight_kg, barcode`.

### Added

- Article fields: **Reference 2** (in-house, unique), **TecDoc reference** (text only, no
  catalogue integration), **weight** (kg), **family / sub-family**.
- **Families** (two levels, created by users with `wms.sku.manage`): create, rename, remove when
  unused. Filtering by a family includes its sub-families.
- **Minimum stock per article per warehouse** (optional; staff only for their own warehouse).
- **Equivalences** between an article and any brand reference, in stock or not; transitive
  (linking merges groups); removable.
- **Search** over reference, Reference 2, TecDoc and equivalent references (normalised), exact
  barcode and description, with brand and family filters; exact and prefix matches first.
- API: `GET /api/wms/skus/:id`, `PUT /api/wms/skus/:id`, `PUT /api/wms/skus/:id/min-stock`,
  `POST /api/wms/skus/:id/equivalences`, `POST /api/wms/skus/:id/equivalences/:eq/remove`,
  `GET /api/wms/brands`, `GET|POST /api/wms/families`, `PUT /api/wms/families/:id`,
  `POST /api/wms/families/:id/remove`.
- UI (Artigos): filters, edit panel (data, minimum stock for the active warehouse,
  equivalences), families panel. Seed: example families, weights, minimums and one equivalence.
- Artigos shows weight and minimum stock like other quantities (`2`, `1,25`), not `2.000`; the
  edit fields show `2`, not `2.000` (owner report, same day).
- Tests: `tests/integration/articles.test.ts` (9 tests); e2e covers family creation, article edit
  and an equivalence.

## [0.6.16-WMS] — 2026-12-02

Fix for the owner's CI run of v0.6.15: the `container` job's Trivy image scan failed. Gate state
stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). No application code, no
migration.

### Fixed

- **Base-image OS packages with published fixes.** Trivy found 6 HIGH findings in Debian 12.15
  packages of `node:22-bookworm-slim`, all fixed in Debian security updates the base tag had not
  picked up yet: CVE-2025-6020 (linux-pam: `libpam-modules`, `libpam-modules-bin`,
  `libpam-runtime`, `libpam0g` → 1.5.2-6+deb12u3), CVE-2026-124851 (`libzstd1` →
  1.5.4+dfsg2-5+deb12u1), CVE-2026-85091 (`zlib1g` → 1:1.2.13.dfsg-1+deb12u1). The runtime stage
  now runs `apt-get update && apt-get upgrade -y` (lists removed afterwards) in the same layer
  that removes npm/corepack. All application npm packages in the image were clean.

## [0.6.15-WMS] — 2026-12-02

Continuation (gate S-05, code part). Gate state stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 ·
BLOCKED 10 · NOT_RUN 1); S-05 stays FAIL until the job runs in the target environment with
write-once storage. One migration (0012, an index).

### Added

- **Daily audit-digest job** `pnpm audit:digest run --key … --out-dir … [--chain …]` (ADR-0033):
  creates the signed digest, re-verifies every digest already in the folder against the database
  and records the run (`audit.digest.created`, verified true/false). Exit 0/1/2. The signing key
  stays off the API host (ADR-0027).
- **Missed/failed-run alerts**: with `AUDIT_DIGEST_MAX_AGE_HOURS` (required in production, e.g. 26) the security monitor raises `audit.digest_overdue` (HIGH) and
  `audit.digest_verification_failed` (CRITICAL).
- Migration 0012: partial index for the newest run. Scheduling recipes (cron, systemd, Windows
  Task Scheduler) in OPERATIONS §6a.

### Fixed

- **New critical advisory in development tooling**: GHSA-ghv9-86vm-4v8m, `cross-spawn` <7.1.0
  (command injection on Windows when spawning batch files), via ESLint. Pinned to 7.1.2 with
  `overrides` in `pnpm-workspace.yaml` (ESLint's range accepts it). Production dependencies were
  not affected.
- The picomatch advisory (GHSA-fc5q-39xc-vjpf) is no longer reported by `pnpm audit`: exception
  removed, SEC-OPEN-020 closed. A second dev-only minimatch moderate (GHSA-c859-jr93-m5j4) is
  recorded under SEC-OPEN-009 (non-blocking).

### Tests

- `audit-digests.test.ts`: the `run` job (create, re-verify, run record; a rewrite makes the next
  run exit 1 with `verified: false`; usage errors exit 2) and the monitor rule (off by default;
  one CRITICAL alert per failed run; OVERDUE when the last run is too old).
- `env.test.ts`: `AUDIT_DIGEST_MAX_AGE_HOURS` required in production, bounded, off in development.

## [0.6.14-WMS] — 2026-11-18

Fix for the owner's CI run of v0.6.13: `pnpm security:scan` failed because a new advisory was
published against a development dependency. Gate state stays **`WMS_IN_PROGRESS`** (PASS 20 ·
FAIL 3 · BLOCKED 10 · NOT_RUN 1). No product code, no migration.

### Fixed

- **Dependency audit blocked CI on a development-only advisory with no fix available.**
  GHSA-fc5q-39xc-vjpf (picomatch <=4.0.7, ReDoS through crafted extglobs, high) is reached only
  through ESLint/typescript-eslint and Vite/Vitest, which match patterns written by the
  developers; production dependencies are clean (`pnpm audit --prod`). No patched picomatch
  exists yet. Recorded as SEC-OPEN-020 with a dated exception until 2026-12-31.

### Changed

- **Audit policy is now enforced from a file, per advisory.** `security:scan` runs the audit for
  all dependencies and for production only (`evaluateAudit` in `scripts/lib.mjs`):
  HIGH/CRITICAL in production always blocks; development-only ones block unless the exact
  advisory is excepted in `docs/security/audit-exceptions.json` (reason, open item, expiry at most
  90 days); expired exceptions block; stale ones warn. Previously every HIGH blocked and the one
  accepted moderate was documented only in prose.
- `scripts/lib.d.mts` types the helpers for TypeScript tests.

### Tests

- `tests/security/audit-policy.test.ts` (5): production findings cannot be excepted, dev-only
  needs a valid exception, expired/over-long exceptions block, stale ones warn, the repository
  exceptions file is well formed. ASVS V15.2.1 moves from I to I+T (I+T 94 · I 66).

## [0.6.13-WMS] — 2026-11-17

Continuation (T-11 remainder). Gate state stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 ·
BLOCKED 10 · NOT_RUN 1). Two migrations (0010, 0011). Race tests and a picking load scenario
found three more deadlocks and a slow order view; all fixed and covered by tests (ADR-0032).

### Added

- **Incremental reconciliation** (migration 0010): `position_ledger_totals`, maintained by an
  `AFTER INSERT` trigger on the append-only ledger, back-filled under a ledger write lock. The
  routine reconciliation compares each balance with its total (one row per position, flat as the
  ledger grows); `GET …/stock/reconciliation?full=true` also sums the whole ledger and checks the
  totals themselves (60 s budget, one per warehouse). The restore verifier checks totals too.
- **Picking load scenario** `order_pick`: order → allocate → read → pick every line into one
  shared packing node, half unpicked back to a bin (provisional p95 target 1 000 ms).
- Load one-offs `reconciliation` (routine, target 2 s) and `reconciliation_full` (deep, 60 s);
  the ledger-growth run also times the migration-0010 back-fill aggregate.
- Migration 0011: indexes for active reservations by order line and packages by order.

### Fixed

- **Deadlocks in pick vs unpick, replenishment vs move, and opposite status changes.** These
  relocations locked the source first and the target later. Under sustained contention all three
  retries could deadlock and the request failed with HTTP 500. New `lockRelocation()` locks
  sources and existing targets together, ascending; used by pick, unpick, replenishment, status
  change, return disposition and putaway (moves already did this since v0.6.9).
- **A deadlock that survives the retries returns 503 `BUSY_RETRY`**, not 500.
- **Order view slow under load** (p50 172 ms, p95 550 ms): the planner started from every active
  reservation. The order and transfer pick lists now start from the document's lines (migration
  0011 indexes): p50 23 ms, p95 36 ms.
- `lockPositions` lower-cases ids before sorting so its order matches PostgreSQL's uuid order.
- Reservation reconciliation aggregates active reservations first (history no longer slows it).

### Tests

- `tests/security/ledger-totals.test.ts` (5): totals exact after real operations; routine and
  deep checks catch a tampered balance or total; runtime role cannot write totals; RLS.
- `lock-ordering.test.ts`: three new races; each fails on v0.6.12 and passes now.
- Upgrade test back-fills totals on a populated v0.5.0 database.
- `apps/api/src/common/errors.test.ts`: 40P01/40001 → 503 `BUSY_RETRY`, 57014 → 503.

## [0.6.12-WMS] — 2026-11-17

Follow-up to v0.6.11 from the owner's Windows run. Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). Test tooling only; no product code or migration.

### Fixed

- **e2e left the API server running on Windows.** After e2e, the API kept logging "database
  … does not exist" every 5 s: the script stopped only the `cmd.exe` wrapper, and `tsx` runs the
  server in a child Node process, so the server survived and its jobs hit the dropped test
  database. New `startTree()` / `killTree()` in `scripts/dev-env.mjs` stop the whole process
  tree (`taskkill /T /F` on Windows, process group on POSIX); `e2e-inner.mjs` uses them, also on
  Ctrl+C.
- **`script-spawn.test.ts` flagged the helper file itself** (the new `killTree` checks the
  platform); `dev-env.mjs` is exempt from that guard.
- **Typed import instead of a suppression:** new `scripts/dev-env.d.mts` declares the helpers, so
  the test imports them with real types (no `@ts-expect-error`).

## [0.6.11-WMS] — 2026-11-17

Fix found by the owner running `pnpm test:all` (v0.6.10) on Windows: every check passed except
e2e, which did not start (`'C:\Program' is not recognized as an internal or external command`).
Gate state stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). Test tooling
only; no product code or migration.

### Fixed

- **Repository scripts on Windows when a path contains a space.** The scripts use a shell on
  Windows (the `pnpm`/`tsx`/`vitest` shims are `.cmd` files), and Node joins command and arguments
  unquoted, so `C:\Program Files\nodejs\node.exe` (passed by `run-e2e.mjs`) broke at the space.
  This bug dates back to the v0.5.0 baseline. The same pattern would also break `restore:smoke`, `security:scan` (e.g. `GITLEAKS_BIN`
  under Program Files) and every disposable-DB test run for a repository under a folder with a
  space (`C:\Users\Ana Silva\…`). New `shellSafe()` in `scripts/dev-env.mjs` quotes command and
  arguments on Windows and uses no shell elsewhere; all 13 spawn sites in `with-test-db`,
  `e2e-inner`, `restore-smoke`, `security-scan` and `dev` use it.

### Added

- `tests/security/script-spawn.test.ts`: runs a script in a folder with a space through the real
  shell (cmd.exe on Windows), shows the old unquoted form fails, and fails if any script spawns a
  Windows shell without `shellSafe`.

## [0.6.10-WMS] — 2026-11-16

Fix found by the owner running the v0.6.9 `ledger-growth` profile on a Windows workstation. Gate
state stays **`WMS_IN_PROGRESS`** (PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). No migration.

### Fixed

- **Reconciliation returned HTTP 500 at 10 M ledger rows** (ADR-0031 addendum): it exceeded the
  API's 15 s statement limit on slower hardware, and the cancelled statement surfaced as
  "Erro interno". Reconciliation now aggregates the ledger first (1.7× faster at 2 M rows; 11.2 → 9.6 s at 10 M), runs with its own
  60 s budget, and allows one run per warehouse at a time (409 `RECONCILIATION_RUNNING`).
- **Any statement timeout now returns 503 `QUERY_TIMEOUT`** with a clear message instead of 500.

### Added

- `DB_STATEMENT_TIMEOUT_MS` (default 15 000) — the pool's per-statement limit, previously
  hard-coded. The restore verifier runs without a limit and uses the aggregate-first query.
- `tests/integration/query-limits.test.ts` (fails on v0.6.9, passes now).

## [0.6.9-WMS] — 2026-11-16

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). Extending the load harness to the contended write
path and to a 10 M-row ledger found two real defects (deadlocks; a ledger query that grew with
history); both are fixed and covered by tests. E-04 stays BLOCKED
(targets not agreed; no production-equivalent hardware).

### Fixed

- **Deadlocks in allocation and stock moves** (ADR-0031). Outbound and transfer allocation
  locked candidate positions line by line, and a move locked source before target, so
  concurrent orders with SKUs in opposite order, or opposite moves between two positions,
  deadlocked. The API's retry hid the errors; each cost ~1 s (`deadlock_timeout`), seen as a 2–3 s
  allocation tail. Positions are now always locked in ascending id order in one statement:
  `lockAllocationCandidates` (all candidates of the document's SKUs, before the line loop) and
  `lockMoveSourceAndTarget` (source + existing target together; `CONCURRENT_CHANGE` 409 if the
  source changed in between). Smoke: 10 deadlocks → 0; slowest allocation 2.1 s → 113 ms.
- **Activity (ledger) page and CSV export slowed down linearly with history** (ADR-0031). The
  RLS predicates defeat the planner's row estimates, so it joined the whole ledger before
  keeping the newest 50 rows (4.1 s with 300 000 history rows). Both queries now select the
  ledger page first and join only those rows: 4 146 ms → 2.5 ms on the same data. No migration.

### Added

- `tests/integration/lock-ordering.test.ts`: concurrent opposite-order outbound and transfer
  allocations plus opposite moves; asserts PostgreSQL's `pg_stat_database.deadlocks` is
  unchanged, stock conserved and reconciliation clean. Verified to fail without the fix.
- `reports-search.test.ts`: ledger page ordering and SKU/type/period/limit filters (passes on
  the old and the new query, so the rewrite returns the same rows).
- Load harness: `order_allocate` scenario (create + allocate an order on the 20 hottest SKUs,
  half cancelled) with per-step timings; deadlock count per run (non-zero fails the run);
  `overReserved` invariant; one-off timings (reconciliation, CSV export of the run window,
  over-cap export refused with 409, ledger by SKU).
- `ledger-growth` profile: representative dataset plus 10 000 000 synthetic ledger rows.

## [0.6.8-WMS] — 2026-11-16

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1). E-04 now has a harness and a measured baseline;
it stays BLOCKED until the owner agrees the targets and the run is repeated on
production-equivalent hardware.

### Added

- **Load/performance harness** (ADR-0030): `pnpm test:load [-- --profile smoke|representative|stress]`
  on a disposable database; dataset seeded through the real opening-stock command; weighted
  operator mix (stock by SKU, SKU search, global search, ledger page, stock move) through the full
  HTTP stack; stock conservation and reconciliation checked after every run; JSON results in
  `artifacts/perf/`, generated reports in `docs/perf/LAST_RUN_*.md`.
- **Provisional targets** in `docs/perf/targets.json` for the owner to confirm.
- Baseline (2 vCPU, generator on the same machine): representative 20 000 SKUs / 100 000
  positions / 25 users — 275 req/s, 0 errors, p95 101–156 ms (all targets met); stress 60 users —
  250 req/s, 0 errors, p95 283–328 ms (degrades, invariants hold).
- CI `verify` job runs `pnpm asvs:check` and the load smoke profile; uploads `artifacts/perf/`.

## [0.6.7-WMS] — 2026-11-13

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 3 · BLOCKED 10 · NOT_RUN 1): S-06 moved from FAIL to BLOCKED — no code-level ASVS
L2 gap is known; DAST and environment items need a staging environment, then independent review.

### Added

- **Control-bypass signals in the audit trail** (ASVS V16.3.3, ADR-0029): every 400/413/415/429
  is recorded as `security.input_rejected` / `security.rate_limited` — first event per source and
  5-minute window plus a summary, bounded memory, no request contents. Monitor rules
  `security.probing` and `security.unauthenticated_probing`; overview counter `controlBypass`.
- **Recorded identity check for account recovery** (V6.4.4): MFA and password resets require a
  verification method and reference (audited); self-recovery refused
  (`409 SELF_RECOVERY_FORBIDDEN`); form in Administração.
- Tests: `recovery-and-signals` (7, incl. the first end-to-end test of the administrator-issued
  password reset), `security-signals` unit (3).

### Changed

- **Breaking (API):** `POST /api/admin/users/{id}/mfa-reset` and `…/password-reset` require a
  body (the bundled UI is updated).
- OpenAPI now documents the request bodies of the reset and alert-acknowledgement endpoints.
- ASVS assessment v0.6.7: I+T 93 · I 67 · P 2 · O 0 · ENV 13 · N/A 78. V6.4.3 had been marked I+T
  without a dedicated test — corrected with the new test; V3.4.6 and V16.5.1 got explicit tests.

## [0.6.6-WMS] — 2026-11-12

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 4 · BLOCKED 9 · NOT_RUN 1). S-06 code-level review done (ADR-0028).

### Added

- **Requirement-level ASVS 5.0.0 L1+L2 self-assessment as code**: canonical 253 ids from the
  official CSV, `assessment.json` with status/evidence/note, `pnpm asvs:render` / `asvs:check`,
  generated `ASVS_L2_ASSESSMENT.md`, test that fails on stale or invalid assessments. Result:
  I+T 91 · I 67 · P 4 · O 0 · ENV 13 · N/A 78.
- **Administrator session controls** (V7.4.5): `POST /api/admin/users/{id}/sessions/revoke` and
  `POST /api/admin/sessions/revoke-all` (admin.security + step-up, audited, caller's session
  kept); buttons _Terminar sessões_ (Administração) and _Terminar todas as sessões_ (Segurança).
- **Top 5000 policy-length common passwords** (V6.2.4) as SHA-256 prefixes, generated by
  `scripts/build-common-passwords.mjs` from SecLists (MIT).
- **Context-word screening** (V6.1.2/V6.2.11): documented list + company code/name + display
  name.
- Docs: crypto inventory and key lifecycle, concurrent-session policy, authentication pathways.
- Tests: `session-controls` (7), `asvs-assessment` (2), password/env/totp unit additions.

### Changed

- Ending another own session or all other sessions now needs step-up (V7.5.2).
- `Sec-Fetch-Site: cross-site` refused on every API request, reads included (V3.5.3).
- Logout sends `Clear-Site-Data: "cache", "storage"` (V14.3.1).
- New recovery codes carry 120 bits (6 × 4 base32, V6.5.2); legacy 80-bit codes stay valid
  until used or regenerated.
- Runbook §1 and OPERATIONS §6 use the new session controls instead of SQL.

## [0.6.5-WMS] — 2026-11-12

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 4 · BLOCKED 9 · NOT_RUN 1); SEC-OPEN-008 tooling done (storage/schedule open).

### Added

- **Signed audit-chain digests** (ADR-0027): `pnpm audit:digest keygen|create|verify`. Ed25519
  signatures over each chain head; `verify` walks each chain once and reports `HASH_MISMATCH`
  (consistent superuser rewrite), `ENTRIES_MISSING` (deleted entries) and `CHAIN_BROKEN`; optional
  `--chain` scope; exit codes 0/1/2. Keys refused inside the repository, private key 0600 and never
  printed, digest files written once and read-only.
- `*.pem` and `audit-digest-*.json` ignored by git, excluded from the archive and rejected by
  `verify:handover`.
- Tests: `audit-digests` (5).

### Changed

- `computeEntryHash()` exported from the audit service (single source of the hash formula).
- The security-monitoring test no longer assumes it is the only file tampering with chains in
  the shared test database (files now pass in shuffled order).

### Fixed (re-issued archive, same version)

- `audit-digests` CLI test failed on Windows (status `null`): it spawned the `node_modules/.bin/tsx`
  shim, which is a `.cmd` file there. It now runs tsx's JS entry with the current Node, surfaces
  spawn errors, and skips the POSIX 0600 check on Windows (no permission bits; use NTFS ACLs).
- Removed a leftover debug `console.log` (`DBG …`) from the security-monitoring test (since v0.6.4).

## [0.6.4-WMS] — 2026-11-12

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 4 · BLOCKED 9 · NOT_RUN 1); S-05 code part done (deployment still open).

### Added

- **Security monitoring** (ADR-0026, migration 0009): rules over the audit log (login/MFA failure
  bursts, unknown-account spraying, access-denied spikes, recovery-code use, MFA resets, PII-read
  and export bursts, key rotation), event alerts (broken audit chain, stuck outbox, failed
  retention/outbox jobs), one open alert per company and rule, incremental audit-chain
  verification with a daily full pass, delivery to the log (`securityAlert: true`) and an
  optional HMAC-signed webhook with bounded retries.
- Admin API `GET /api/admin/security/overview`, `GET /api/admin/security/alerts`,
  `POST /api/admin/security/alerts/{id}/ack` (step-up, audited, one-way) and the **Segurança**
  page.
- Configuration `SECURITY_MONITOR_INTERVAL_SECONDS`, `ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_SECRET`
  (unsafe webhook settings refused at start-up).
- Tests: `security-monitoring` (12).

### Changed

- Audit-chain verification reads in pages (`verifyRange`), so memory stays bounded.
- Retention/outbox job failures now raise system alerts in addition to the error log.

## [0.6.3-WMS] — 2026-11-12

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 4 · BLOCKED 9 · NOT_RUN 1); F-07/F-08 open action (T-26) closed; S-06 open
items narrowed (breached-password corpus).

### Added

- **Transfer reservations at the source** (ADR-0025, migration 0008): _Reservar stock_ reserves
  the open quantity of each line (FEFO, expired lots excluded) so outbound allocation cannot
  take it; pick list per reserved position with _Expedir daqui_; dispatch consumes reservations
  first; fully shipped lines and cancel release them; destination close refused while the
  source holds reservations (`409 TRANSFER_RESERVED`). New route
  `POST /api/wms/w/{wh}/transfers/{id}/allocate`; lines expose `qtyReserved`.
- **Near-expiry report** `GET /api/wms/w/{wh}/reports/expiry?days=` and the Relatórios panel
  "Validades a expirar" (expired lots flagged).
- **Offline breached-password corpus** (`BREACHED_PASSWORD_CORPUS`,
  `scripts/prepare-breached-corpus.mjs`): binary search over a fixed-width SHA-1 file built from
  the HIBP download; applied at enrolment, password change and reset completion.
- Tests: `transfer-reservations` (6, incl. a concurrent-allocation race and conservation across
  warehouses), corpus unit test.

### Changed

- Outbound and transfer allocation share one candidate query (`allocationCandidates()` in the
  inventory engine).

## [0.6.2-WMS] — 2026-11-10

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 4 · BLOCKED 9 · NOT_RUN 1); F-07 open action narrowed, O-02 progressed.

### Added

- **Lots with expiry and FEFO allocation** (ADR-0024, migration 0007): company-wide lot master
  (`sku_lots`), expiry captured on receipt/opening/return/found stock, allocation by earliest
  expiry → lot code → fullest position, **expired lots never allocated** (flagged "Expirado" in
  Stock), optional requested lot per outbound line, lot shown on the pick list.
- **Serial-number uniqueness** enforced by a database trigger for every writer (1 unit per
  serial, one on-hand position per company, advisory lock against concurrent receipts) plus an
  in-transit check; errors `SERIAL_QTY` / `SERIAL_DUPLICATE`.
- Receipt screen: lot/serial and expiry fields; outbound creation: optional requested lot.
- CI: `node-next` job (Node 26: typecheck, unit tests, build) and `release-candidate` job on
  `main` (release ZIP + `verify:handover` + SLSA build-provenance attestation, 90-day
  retention); branch-protection instructions in `docs/security/CI-CD-SECURITY.md`.
- Tests: `lots-serials` (7, incl. a concurrency race).

### Changed

- LOT/SERIAL-tracked SKUs now require a lot on opening stock, returns and found stock too (was
  only enforced on inbound receipts).

## [0.6.1-WMS] — 2026-11-10

Continuation (Reusable Continuation Prompt v0.6). Gate state stays **`WMS_IN_PROGRESS`**
(PASS 20 · FAIL 4 · BLOCKED 9 · NOT_RUN 1).

### Added

- **Pesquisa** screen and `GET …/search`: documents by number or external reference (transfers
  from either side), SKUs by code/description/barcode, locations, containers (ADR-0023).
- **Activity CSV export** for a period (`GET …/reports/ledger.csv`, step-up + audit, ≤ 366 days,
  refused above 100 000 rows) with the document number on each line; export form in Histórico.
- Replenishment screen asks for the destination label scan (F-05 complete in the UI).
- `pnpm security:scan` runs **gitleaks 8.24.3 with the CI rules** over the authored files when
  the binary is available (`GITLEAKS_BIN`/PATH); otherwise reports `WARN … NOT RUN`.
- `docs/runbooks/RUNBOOKS.md` (incident response, lost device, break-glass, audit-chain failure,
  reconciliation mismatch, stuck documents, jobs, maintenance) and
  `docs/MANUAL_OPERADOR_E_ADMIN.md` (pt-PT operator and administrator manual).
- README-LOCAL-TESTING: running without Docker on a native PostgreSQL (Windows and macOS/Linux).
- Tests: `reports-search` (5), MFA-reset-revokes-passkeys, e2e search step.

### Fixed

- **Security:** an administrator's MFA reset now also revokes the user's passkeys (previously a
  lost/stolen passkey stayed valid after the reset).
- CI gitleaks false positive in `tests/integration/reliability.test.ts` (variable renamed).
- CSV export: plain negative quantities are no longer prefixed with `'` (they stayed text in
  spreadsheets); formula-like cells are still neutralised.
- Step-up message mentions passkeys; `invitations-dev.txt` is git-ignored and can never be
  packaged.

## [0.6.0-WMS] — 2026-11-10

Continuation of v0.5.0 (no restart). Priority rule from the product owner: complete the
autonomous WMS before any other ERP module. Review: `docs/reviews/REVIEW-2026-11-10-v0.5.md`;
evidence register: `docs/WMS_RELEASE_GATE.md`.

### Added

- **Passkeys (WebAuthn)** as second factor and for step-up (`@simplewebauthn/server` 14.1.0,
  `@simplewebauthn/browser` 14.0.0); `ADMIN_PASSKEY_REQUIRED` policy (mandatory in production);
  login button "Usar chave de acesso"; step-up dialog offers the passkey (ADR-0019).
- **A minha conta**: passkeys (register/list/remove), password change (revokes other sessions),
  own sessions (list, end one, end all others), recovery-code regeneration.
- WMS: quality status change (`/stock/status`: block, audited release with step-up); barcode
  units of measure applied on receive/pick/pack; lots carried through transfers
  (`transfer_line_lots`, per-lot receipt and loss); un-pick and un-pack; cancel after un-picking;
  empty packages closed with their order; node rename/deactivate/reactivate; container close;
  source-side cancel of draft transfers; UI for all of these.
- Data-retention purge (`app_retention_purge`, every 6 h, bounded windows, audited; ADR-0020).
- Lint-enforced module boundaries (`no-restricted-imports`) with a test proving they fire.
- Tests: `passkeys-account` (17), `wms-completion` (16), `reliability` (5), `route-inventory`
  (5, all 108 API operations), `retention` (2), `module-boundaries` (4), `release-gate` (3); e2e
  passkey flow with a Chrome DevTools virtual authenticator; axe sweep over every screen. Totals:
  unit 37, integration 34, security 73, e2e 2.
- Migrations 0004 (passkeys/account), 0005 (WMS completion), 0006 (retention).
- **WMS release gate as code** (product owner's Readiness Gate v0.6): `docs/WMS_RELEASE_STATUS.json`
  (source of truth), generated `docs/WMS_RELEASE_GATE.md`, `docs/WMS_RELEASE_EVIDENCE.md`,
  `pnpm gate:check` / `gate:render` (fail-closed state machine, in `test:all` and CI; ADR-0021).
- **Scan-verified destinations** for putaway, stock moves, container moves and replenishment
  (`scan` field, `SCAN_MISMATCH`; required in the UI; ADR-0022).
- Reliability tests: failure injection mid-command (full rollback, same-key retry, replay),
  migration upgrade rehearsal from the v0.5.0 schema, FULL count with recount.
- `pnpm restore:smoke` upgrades a backup taken by an older build forward before verifying it.

### Changed

- `AuthGuard` now refuses `/api/admin/**` for non-admins and cross-warehouse `:wh` routes for staff
  **before** request bodies are parsed (previously a 400 validation error could precede the 403/404).
- Transaction reversal now requires step-up, like the equivalent adjustment.
- Session refresh no longer unmounts the current screen (kept success messages/new codes visible).
- Native checkboxes are 24×24 px (WCAG 2.5.8); wide tables and the location tree are keyboard
  scrollable (WCAG 2.1.1).

### Known gaps

Gate state **`WMS_IN_PROGRESS`** (PASS 18 · FAIL 6 · BLOCKED 9 · NOT_RUN 1). Code-level FAILs:
activity export/search (F-12), runbooks/operator manual (E-05), external KMS (S-03), monitoring
(S-05), ASVS open items (S-06), signed artifacts/gated deployment (O-02). Also open: FEFO/serials,
transfer reservations, load tests (targets to be agreed), manual screen-reader pass. **Not
production-ready.**

## [0.5.0-WMS] — 2026-11-09

First implementation (greenfield; no prior code in the workspace).

### Added

- Monorepo (pnpm 12.18.0): `apps/api` (NestJS 12 + Fastify 5), `apps/web` (React 19 + Vite 8 +
  Tailwind 4, pt-PT), `packages/contracts` (Zod 4 DTOs + permission catalogue).
- PostgreSQL schema (3 migrations): tenants, identity, sessions, MFA, key registry, hash-chained
  audit log, idempotency log, outbox; full WMS model with composite tenant FKs, triggers and RLS.
- Authentication: Argon2id, mandatory TOTP MFA with replay protection, recovery codes,
  invitation/MFA-reset/password-reset one-time tokens, opaque sessions with rotation and
  timeouts, HMAC CSRF tokens, throttling with backoff, step-up for high-risk actions.
- Authorization: default-deny permission catalogue, object-level warehouse scope, admin-only
  permissions, field masking, audited denials.
- Encryption: AES-256-GCM field encryption with per-tenant envelope DEKs, KEK provider
  abstraction (local-dev provider refused in production), DEK rotation and KEK rewrap.
- WMS: topology (nodes with validated nesting, movable containers), SKU master + barcodes + CSV
  import, opening stock, moves, audited adjustments, reversals, inbound (expected/unplanned,
  partial, shortage/excess, damaged), putaway with suggestions, outbound (allocation, scanner
  picking, short picks, packing, partial dispatch, backorders, internal dispatch note),
  inter-warehouse transfers, returns with disposition, counts (blind, recount, segregated
  approval), replenishment + purchase suggestions, reports, CSV export, labels.
- Tests: 35 unit/property, 13 integration (12 acceptance + DB property test), 42 security,
  1 browser e2e with axe — all on real PostgreSQL.
- Tooling: `security:scan` (secrets, SAST-lite, raw-SQL gate, audit, SBOM, licenses),
  `backup:local`, `restore:smoke`, `verify:handover`, `release:zip`, documentation gate,
  generated OpenAPI with drift check, SHA-pinned CI workflow, infra templates.
- Documentation set (architecture, database, state machines, API, security, operations, ADRs).

### Known gaps

See `docs/security/SECURITY_OPEN_ITEMS.md` and `docs/NEXT_TASKS.md` (WebAuthn, KMS, deployment
controls, CI execution, pentest).
