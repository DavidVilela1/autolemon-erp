# Handover — how to continue AutoLemon ERP

Owning module: repository. A continuation developer should be able to start from the ZIP and
`docs/PROJECT_STATE.md` alone.

## 1. First hour

1. Follow `README-LOCAL-TESTING.md` until `pnpm test:all` is green on your machine.
2. Read, in order: `docs/ARCHITECTURE.md` → `docs/WMS_STATE_MACHINES.md` → `docs/DATABASE.md` →
   `docs/security/THREAT_MODEL.md` → `docs/security/AUTH_AND_RBAC.md` → ADRs.
3. Open `apps/api/src/wms/inventory/engine.ts` and `apps/api/src/wms/runner.ts`: every stock
   change and every WMS command goes through these two files.

## 2. Rules you must keep

- Never write stock tables outside the engine; never update/delete ledger or audit rows.
- Every WMS service method goes through `WmsRunner.read/command` (permission → warehouse scope →
  RLS tx → idempotency). New platform methods call `requirePermission` first.
- New SQL: `sql` template only; `sql.raw` requires adding the file to the allowlist in
  `scripts/security-scan.mjs` with a reason, and a review.
- Migrations are forward-only and never edited after merge (checksum guard).
- Strict Zod DTOs for every input; quantities as decimal strings.
- No secrets in code, comments, logs, URLs, browser storage; dev secrets are generated into `.env`.
- Keep docs current: PROJECT_STATE, NEXT_TASKS, CHANGELOG, ADRs, SECURITY_OPEN_ITEMS and
  `WMS_RELEASE_GATE.md` at each milestone; regenerate OpenAPI
  (`pnpm --filter @autolemon/api openapi`) — the route-inventory security test reads it, so a new
  route is automatically checked for authentication, CSRF and warehouse/admin scope.
- Operator/admin manual: `docs/MANUAL_OPERADOR_E_ADMIN.md`; incident and maintenance runbooks:
  `docs/runbooks/RUNBOOKS.md` — keep both in sync with UI labels when screens change.
- Any new receipt-like stock path must call `registerLot()` (lot required for tracked SKUs,
  expiry master, serial in-transit check); the serial trigger then guards every writer (ADR-0024).
- New account-security routes that must stay reachable for an admin without a passkey need
  `@AccountSecurity()`; everything else is blocked for them under `ADMIN_PASSKEY_REQUIRED`.
- **Product-owner rule:** no Sales/Purchasing/CRM/Accounting/other ERP module until the WMS is
  production-ready, independently verified and approved. The gate lives in
  `docs/WMS_RELEASE_STATUS.json`; after changing it run `pnpm gate:render`. `pnpm gate:check`
  refuses any state the evidence does not support (ADR-0021). Governing instructions: the
  product owner's _Reusable Continuation Prompt v0.7_ and _Production Readiness Gate v0.7_
  (`docs/governance/`; v0.6 was "WMS first").
- New security-relevant audit actions: add them to a rule or an overview group in
  `platform/monitoring/security-monitor.ts` with a test (ADR-0026).
- Security-relevant changes update `docs/security/asvs/assessment.json` and `pnpm asvs:render`
  in the same commit (ADR-0028); `asvs-assessment.test.ts` fails if the report is stale.
- **Stock locking (ADR-0031/0032):** code that relocates stock must lock with `lockRelocation`
  (sources + existing targets, ascending); allocation uses `lockAllocationCandidates`. New
  concurrent paths get a race in `tests/integration/lock-ordering.test.ts` (deadlock counter).
- **Queries under RLS (ADR-0031/0032):** start from the selective side (the document's lines, a
  page of ledger ids) — the planner's estimates for RLS-protected tables are unreliable.
- Never commit `*.pem` or `audit-digest-*.json` (ignored and excluded from the archive; ADR-0027).
- **Commit messages (product-owner rule):** a full message, never just a title. First line
  `vX.Y.Z: <summary>`, blank line, then a context paragraph (session, gate state) and sections
  for each feature (what changed, routes, migrations, UI), tests with counts and results, docs
  touched, rollback and what remains open. ASCII only, wrapped at about 80 columns. **No
  `Co-Authored-By` or other attribution trailers.** Hand them over as a PowerShell here-string
  written to a file and committed with `git commit -F`.
- **The owner commits only what passes `pnpm test:all` on the Windows workstation.** A release
  that fails there is not committed, so the next commit message must cover every change since the
  owner's last passing commit, and must be used only after `pnpm test:all` passes. Never hand
  over code (ZIP or snippet) that has not passed the full suite in the workspace first.

## 3. Documentation standard (enforced partly by `pnpm lint`)

Every source file starts with `@file` + owning module; every exported symbol has TSDoc; complex
algorithms, state transitions, crypto, authorization branches, inventory corrections and
migrations carry "what and why" comments. The automated gate checks headers and exported-symbol
TSDoc presence (last run: see `docs/PROJECT_STATE.md` §4); comment quality needs human review.

## 4. Where to start next

**Owner decision (2026-12-02):** WMS code-complete; development of other modules may proceed;
environment verification and independent review deferred until the full system is usable; no
production release until the gate passes. The v0.7 prompt and gate (`docs/governance/`, ADR-0040)
encode this: work on authorized modules, WMS-only mode kept, no invoicing until its plan is
approved, no production release until the gate passes for every enabled module.

Current work (v0.6.25–v0.6.29): ERP home, then the **Sales** module without invoicing —
customers, price tables, internal orders, and in v0.6.29 the parts search (vehicles, cross-
references, attributes, cores; ADR-0041). Open owner decisions are in `docs/NEXT_TASKS.md`.

Earlier work: the owner's WMS article/stock-screen changes, in releases — R1 article model
(v0.6.17, done, ADR-0034), R2 prices and receiving (v0.6.18, done, ADR-0035), R3 merged stock screen and product window (v0.6.19, done, ADR-0036),
R4 styling to the owner's SVG template (v0.6.20, done). Details in `docs/PROJECT_STATE.md` §7. After that, the
gate items in `docs/WMS_RELEASE_GATE.md` and the infrastructure block (T-03, T-05…T-07, T-13),
which needs the product owner's authorisation, when the full system is usable.

## 5. Release procedure

```bash
pnpm test:all && pnpm security:scan && pnpm restore:smoke
pnpm release:zip            # artifacts/AutoLemon-ERP-v<version>-WMS.zip + .sha256 + manifest
pnpm verify:handover        # checks docs, placeholders, secrets, archive integrity/exclusions
```

Then extract the ZIP into an empty directory and repeat the README-LOCAL-TESTING flow (clean room)
and record the results in `docs/PROJECT_STATE.md`. Bump versions in all `package.json` files and
the archive name together.
