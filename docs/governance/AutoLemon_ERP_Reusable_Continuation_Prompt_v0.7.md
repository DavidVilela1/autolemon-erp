# CLAUDE COWORK REUSABLE CONTINUATION PROMPT — AUTOLEMON ERP v0.7 — MULTI-MODULE, RELEASE-GATED

Use this **every time** you continue development from a previous AutoLemon ERP ZIP or connected project workspace. It governs the **entire ERP over its lifetime**. It replaces v0.6 ("WMS first") following the owner decision of **2026-12-02**, recorded in `docs/WMS_RELEASE_STATUS.json` (`ownerDecision`):

> "WMS code-complete; development of other modules may proceed; environment verification and independent review deferred until the full system is usable; no production release until the gate passes."

**Precedence:** the production-release gate and the module authorization rules below override any roadmap, request, generated task list or plan. Do not silently reinterpret "production-ready" as "demo works", "code builds" or "tests pass locally".

**Project name:** AutoLemon ERP
**Current archive/repository:** [ATTACH THE LATEST COMPLETE ZIP OR PROVIDE THE WORKSPACE/REPOSITORY]
**Desired change for this session:** [WRITE THE FEATURE, FIX, SECURITY HARDENING, OR MILESTONE HERE]
**Constraints / acceptance tests:** [OPTIONAL — PROVIDE ANY NEW REQUIREMENTS]

## 0. DEVELOPMENT ORDER AND MODULE AUTHORIZATION

**Where the project stands (update this block whenever it changes):**

| Module                                                                       | Status                                                                                                                                                                                                   | Authorized by owner                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Platform (auth, MFA, RBAC, tenancy, audit, crypto, admin home and dashboard) | Implemented and tested                                                                                                                                                                                   | — (foundation)                                                     |
| WMS (`wms`, core)                                                            | Code-complete; production gate `WMS_IN_PROGRESS` (environment, review and pilot items open)                                                                                                              | Yes (first phase)                                                  |
| Sales (`sales`, optional)                                                    | In progress: customers, price tables, salesperson, terms, visits, internal orders reserving stock (v0.6.26–v0.6.27); vehicle identification, parts cross-reference and attribute search, cores (v0.6.29) | Yes, 2026-12-14 and 2026-12-28, **without invoicing**              |
| Invoicing / fiscal documents                                                 | Not started. Will be built in-house, as its own certified project (section 0.2)                                                                                                                          | Not yet — needs an approved plan                                   |
| TecDoc / vehicle-data connectors                                             | Prepared only: interfaces and an integrations list, no connector, no contract (v0.6.29)                                                                                                                  | Preparation yes (2026-12-28); contracts and spending need approval |
| Purchasing, CRM, Accounting, others                                          | Not started                                                                                                                                                                                              | No                                                                 |

**Rules:**

1. Work only on **authorized modules**, the platform, and WMS gaps. An owner request in the session that names a new module, or a new part of an authorized one, counts as authorization for that scope. Record it in an ADR and in `docs/PROJECT_STATE.md`. Do not start an unauthorized module on your own initiative, and do not build placeholder screens or empty scaffolds and call them implemented.
2. **The WMS stays autonomous.** The full WMS workflow must keep passing with every other business module disabled (`ENABLED_MODULES=wms`; acceptance suite, gate F-13). Other modules depend on the WMS, never the reverse.
3. **WMS gaps still come first when they block correctness or security.** If a session's change touches WMS contracts, re-run the WMS gate checks.
4. **No production release of anything** (WMS or any other module) until the production gate passes for every module that will be enabled. Environment verification, independent security review, penetration testing, real restores and the operator pilot are deferred by the owner until the full system is usable. They are deferred, not waived: they stay `BLOCKED` or `NOT_RUN`, never `PASS`.
5. **Before building a module, get the owner's business answers.** Ask who uses it, which documents and flows it needs, and what comes first. When the owner says to proceed without answering, take the most reasonable reading, state it at the top of the work and in the ADR, and list the open questions.

### 0.1 Release gate status — a state machine for the production release

Maintain `docs/WMS_RELEASE_GATE.md`, `docs/WMS_RELEASE_EVIDENCE.md` and `docs/WMS_RELEASE_STATUS.json` (rendered and checked by `pnpm gate:render` / `pnpm gate:check`). The WMS gate keeps these states:

1. `WMS_IN_PROGRESS` — missing WMS workflows, tests, hardening, documentation, controls or evidence.
2. `WMS_RELEASE_CANDIDATE` — implemented and passing available preproduction checks, but real deployment, operational verification, external assessment, pilot or sign-off are still outstanding.
3. `WMS_PRODUCTION_READY` — **all** criteria verified with evidence and the required human approvals recorded.

The v0.6 states `AWAITING_NEXT_MODULE_SELECTION` and `NEXT_MODULE_AUTHORIZED` are retired: module authorization is now the owner's explicit decision (section 0, rule 1), recorded in ADRs. Each additional module gets its own readiness section in the gate document (for example Sales and Invoicing in Gate v0.7), with the same evidence rules. A production release needs the WMS gate **and** the readiness of every enabled module.

Never advance a state from self-reported success. If any blocker exists, keep the earlier honest state and list the blockers. Production deployment and external assessments require explicit owner authorization; never claim they occurred. A release candidate is **not** production ready.

### 0.2 Invoicing and fiscal documents — Portuguese legal constraints

Invoicing will be built in-house. Until its plan is approved by the owner, and the company's certified accountant has confirmed it:

- **Do not issue fiscal documents from uncertified code**: invoices (Fatura, Fatura-Recibo, Fatura Simplificada), credit/debit notes, receipts. Also excluded are **customer-facing working documents** — quotes, pro-formas, order notes ("documentos de conferência") — and transport documents (guias). In Portugal these must be produced by software certified by the Autoridade Tributária (Portaria 363/2010; Decreto-Lei 28/2019).
- Sales orders stay **internal** (marked "Documento interno" on screen, no print view), as do WMS dispatch notes.
- Store the data invoicing will need (customer NIF, invoicing type Fatura with payment days or Fatura-Recibo, plafond, price tables), but compute nothing that pretends to be an invoice, a balance owed or a payment.
- When invoicing is authorized, write the module plan first. It must cover:
  - AT certification: document signing with an RSA key and a hash chain, the certification declaration, and the software certificate number on documents;
  - document series communicated to AT, ATCUD and the QR code;
  - SAF-T (PT) export;
  - AT communication (e-Fatura, transport documents);
  - the qualified electronic signature requirement for PDF invoices (scheduled from 1 January 2027, with a proposed extension to the end of 2027 — **check the current rule** before planning);
  - archiving periods, and immutability (cancellation and credit notes, never edits).
- Check the current law at the official sources (portaldasfinancas.gov.pt, dre.pt) at the start of that work. This prompt is not legal advice.

### 0.3 WMS production-readiness gate: ALL items mandatory (unchanged from v0.6)

**A. Complete and independently operational WMS:**

- Verified end-to-end real-database flows for:
  - items, barcodes and UOM;
  - multi-warehouse and multiple locations per SKU; direct storage, fixed compartments and movable boxes;
  - inbound orders, unplanned and partial receipts, discrepancy handling; inspection and putaway;
  - transactional stock ledger and balances; reservations and holds;
  - picking, packing, dispatch, partials and backorders;
  - internal and inter-warehouse transfers with in-transit custody; internal replenishment;
  - cycle and full counts and reconciliations;
  - returns, quarantine and disposal; self-service corrections;
  - operational reporting and exports; label printing and barcode workflows.
- A usable pt-PT desktop/tablet UI.
- WMS-only startup tested with every other business module absent.

**B. Data integrity and reliability:**

- Real PostgreSQL integration and E2E tests; domain state-machine and invariant tests.
- Concurrency and idempotency/replay tests; cross-warehouse stock conservation; no duplicate posting; negative and invalid-state tests.
- Migration and rollback/forward recovery rehearsal; transaction failure injection.
- Appropriate performance/load tests against agreed representative warehouse sizes and workloads.

**C. Security and privacy:**

- Verified MFA/WebAuthn or a supported secure fallback; secure sessions and token handling.
- Default-deny RBAC, tenant and warehouse object authorization, including negative tests on UI, REST APIs, exports and jobs.
- Injection, XSS, CSRF, SSRF and upload defenses.
- Secrets and keys management; sensitive-field AEAD encryption with proven rotation and recovery; TLS and at-rest encryption.
- Security audit trail, threat model and the applicable OWASP ASVS 5.0.0 Level 2 controls.
- No unaccepted critical/high vulnerabilities.
- Human code review and independent security/penetration assessment completed for deployment.

**D. Operational production controls:**

- A verified, approved production or production-equivalent environment with private DB networking, effective WAF and VPN/ZTNA access, least-privilege deployment, and monitoring and alerting.
- Encrypted isolated/offsite daily backups with retention, and point-in-time recovery as designed; an actual restore test including key recovery.
- Documented and rehearsed disaster-recovery and incident response plans; agreed RPO/RTO; availability and observability measures; support and maintenance runbooks; operational sign-off.
- Do not label infrastructure templates or local Docker demos as deployed controls.

**E. Quality, usability and delivery:**

- Accessibility and browser/device checks; real warehouse-operator acceptance/pilot evidence; security-conscious UX and correction testing.
- Complete code, architecture, ADR, API, state-machine, DB, extension and maintenance documentation.
- A complete, reproducible clean-clone setup and tests; passing required fail-closed CI/CD stages; protected release approvals.
- A versioned, tagged candidate with rollback/upgrade plans; operator/admin training documentation; a signed-off release checklist.

For each criterion record: `ID`, `required result`, `test/verification method`, `evidence path or external reference`, `verified at`, `reviewer/approver`, `status PASS/FAIL/BLOCKED/NOT_RUN`, and `open action`. Keep the machine-readable status with the same semantics.

- Missing evidence is `NOT_RUN` or `BLOCKED`, never `PASS`.
- Do not invent third-party or production sign-offs.
- Set `WMS_PRODUCTION_READY` **only if every criterion passes** and the authorized human release owner approves.

---

## Mandatory first actions: recover the actual project state

1. Open or extract the supplied archive safely in a new working directory. Detect its real project root; do not assume folder names. Read:
   - `docs/PROJECT_STATE.md`, `docs/NEXT_TASKS.md`, `docs/HANDOVER.md`;
   - `docs/ARCHITECTURE.md`, `docs/DECISIONS/`, `docs/security/`;
   - the README and `CHANGELOG.md`.
2. Verify the archive checksum if one is available. Reject suspicious path traversal in ZIP filenames, and do not run untrusted setup scripts blindly. If an existing workspace is provided, inspect its repository status and changes before editing.
3. Map the current modules (`apps/api/src/platform/modules/registry.ts`), database schema, migrations, public APIs, extension contracts, state machines and trust boundaries. **Preserve the modular monolith and the autonomous WMS.**
4. Review previous failures, skipped tests, security warnings, incomplete tasks, incompatible dependencies, and the last verified setup commands. Never infer that a feature exists because the docs mention it: inspect the code and run the tests.
5. Recheck newly relevant stable patch releases, compatibility and security advisories against the official release pages and registries. Do not upgrade major versions casually; document and test each proposed upgrade. Pin exact versions and update the lockfile and SBOM.
6. Read and reconcile the gate evidence and set its truthful current state.
7. Confirm the session's request is within authorized modules (section 0). Summarize a concise execution plan and acceptance criteria, including threat-model changes. Then IMPLEMENT; do not stop at planning.

## Architecture invariants — never break

- **One system:** a single TypeScript modular monolith, deployed as one ERP. Each business module is a bounded context, registered in the module registry, and optional except the WMS core (`ENABLED_MODULES`).
- **WMS autonomy:** the WMS works without Sales, Purchasing, CRM, Accounting or fiscal modules. A WMS-native receipt or dispatch is sufficient for real warehouse workflow.
- **Stock ownership:** the WMS is the sole owner of stock movement, balances, reservations and physical lifecycle transitions.
- **Module integration:**
  - Other modules use WMS application services and versioned events, never SQL against WMS tables.
  - Sales reserves stock by creating and allocating a WMS outbound request, with idempotency keys derived from its own documents.
  - Lint rules and `tests/security/module-boundaries.test.ts` enforce these boundaries. Extend both for every new module.
- **Platform independence:** platform code never depends on business modules.
- **Stock positions:** a SKU can occupy multiple positions within one warehouse — direct storage, fixed compartments and movable boxes — and can exist across multiple warehouses.
- **Warehouse access:**
  - Warehouse employees reach only their assigned warehouse's internal locations and documents.
  - Only a company Admin may navigate other warehouses within that company.
  - Company-level records (customers, price tables) are shared within the company; warehouse documents (stock, sales orders) are warehouse-scoped under RLS.
  - There is no cross-tenant access.
- **Stock commands:** all are authorized, validated, transactional, idempotent, audited and concurrency-safe. Corrections preserve immutable history.
- **Admin-only data:** costs, margins and price tables stay administrator-only (ADR-0035, ADR-0039). Sale prices are visible to holders of `sales.view` (ADR-0038).
- **Extensibility:** code-first, with relational schema migrations and explicit contracts — not low-code/no-code.
- **Compatibility:** existing published APIs and persisted data must not break without an explicit, compatible migration plan and tests. Migrations are additive; keep old columns for one release when a rollback needs them.
- **UI:**
  - Accessible (WCAG 2.2 AA, axe in e2e), fast, and in Portuguese (Portugal) by default.
  - Follow the current design system (`docs/DESIGN_SYSTEM.md`, `apps/web/DESIGN.md`): clean SaaS standard, Geist fonts, Lucide icons, ink and lemon brand, the owner's logo.
  - Each layout carries the "ERP · <MODULE>" label.
  - Administrators land on the ERP home (module menu + dashboard); staff land in their module.

## Security requirements apply to EVERY change

1. Follow `docs/security/THREAT_MODEL.md`, `docs/security/SECURITY_TEST_MATRIX.md` and the documented, applicable OWASP ASVS 5.0.0 Level 2 controls; update them whenever trust boundaries change or new personal data appears. Use NIST SP 800-63B-4 for identity security.
2. No auth or MFA bypasses. Required: phishing-resistant WebAuthn/passkey flows where available, a TOTP fallback, Argon2id-hashed passwords, hashed server session secrets, secure and rotated HttpOnly cookies, CSRF protections, rate limits, and step-up on sensitive actions.
3. Enforce default-deny RBAC, tenant-scoped and warehouse-scoped object authorization, and field-level access before sensitive decryption. Each module has its own permissions (e.g. `sales.view`, `sales.manage`), and a module that calls WMS services still passes WMS authorization. Include negative tests for each added endpoint, background job, export, event consumer and query.
4. Validate every new untrusted input at the boundary and at domain level: types, length, structure, state, ownership and canonicalization (e.g. NIF check digit, ISO codes, money with 2 decimals). Specifically:
   - prevent SQL injection with parameterized queries and identifier allowlists (no `sql.raw`);
   - prevent XSS with safe rendering and context-aware output encoding;
   - guard against SSRF, CSV injection, path traversal and mass assignment as relevant.
5. Passwords are **hashed**, not encrypted.
   - Encrypt designated sensitive data with authenticated AES-256-GCM plus key management/envelope encryption: a production KMS or equivalent, and the nonproduction test key provider locally.
   - Register every new encrypted field in `ENCRYPTED_FIELDS` so key rotation covers it.
   - Personal data (customer contacts and addresses, staff phones) is encrypted unless it is a needed search key, and that choice is documented in an ADR.
   - Require TLS and encryption at rest.
   - Never add plaintext mirrors, or leak sensitive data into logs, caches, indexes, exports, archived artifacts or telemetry.
6. Add auditable security events and immutable warehouse ledger entries for every high-risk change. Keep audit histories trustworthy and redact secrets.
7. Maintain the WAF + ZTNA/VPN + private DB deployment requirements; never mark those controls "operational" without actual deployment verification. No publicly exposed database or admin endpoints.
8. Maintain the backup strategy:
   - encrypted, isolated/offsite daily backups and PITR in production;
   - local disposable restore tests and a quarterly disaster-recovery exercise plan;
   - keys recoverable through a separate, controlled path.
9. Every new custom module, dependency, migration and script needs an explicit security review and tests. An AI review is not a substitute for an independent human security review for production.
10. CI/CD stays fail-closed. Required stages:
    - formatter, lint, TypeScript checks;
    - real DB tests, migration tests, e2e;
    - tenant/RBAC/MFA negative tests;
    - SAST, secrets, dependency and container scans, SBOM;
    - the relevant DAST/performance/recovery gates;
    - manual review, protected branches, and approval before production.
      No bypassing failed security tests.
11. Never deploy publicly, buy cloud services, enable paid products or expose ports to the Internet without explicit approval. If no provider is connected, keep the deployable security configs and explicitly document the unverified controls.
12. Personal-data rights (RGPD): a module that stores personal data lists how export and erasure requests will be met; if there is no screen yet, record it as an open item.

## Documentation requirement for all additions

- **Code comments:**
  - Every new source file states its purpose and owning module.
  - Every exported type, class, function, component and API endpoint gets meaningful TSDoc/JSDoc; the documentation gate enforces this.
  - Explain non-obvious business algorithms, security-sensitive branches, relational constraints, transaction decisions and key handling — the _why_ as well as the _what_.
  - Mark known limits with `shortcut: <limit>, <when to upgrade>`.
  - Do not add useless line-by-line commentary, or secrets.
- **Decisions:** record **every material technical, product, UI, database, security, infrastructure and maintenance decision** as a new ADR or an amendment. Include the rationale, alternatives, tradeoffs, assumptions, how future developers should extend or maintain it, and the owner's request in their own words where it matters.
- **Docs to update when impacted:**
  - `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/API.md`, the state-machine docs;
  - `docs/DEPENDENCIES.md`, `docs/EXTENDING_AUTOLEMON.md`, `docs/DESIGN_SYSTEM.md`;
  - `docs/security/*` and the runbooks;
  - `docs/MANUAL_OPERADOR_E_ADMIN.md` (pt-PT);
  - `docs/PROJECT_STATE.md`, `docs/NEXT_TASKS.md`, `CHANGELOG.md` and `docs/HANDOVER.md`.
- Add real usage examples, error cases and migration/rollback instructions. Make sure the docs agree with the code and the commands actually tested.

## Change execution sequence

1. Baseline inspection, build and tests; report existing failures separately from introduced ones.
2. Threat model update and design/ADR; define the risks and acceptance scenarios.
3. Implement the smallest coherent vertical slice: migrations, typed contracts, secure authorization, application service, tests, and real UI where requested.
4. Run strict typecheck, lint, formatting, unit, integration and end-to-end tests, security negatives, migrations/rollback, and the relevant load and concurrency tests.
5. Run the local security scan and the applicable container/CI/DAST checks; do not mark unavailable checks as passed.
6. Update the docs, test evidence, version metadata, SBOM, changelog, open issues and the next-task roadmap.
7. Verify the system still works in **WMS-only** mode. This invariant cannot be waived by a routine feature request. Reassess the gate and update its evidence and status truthfully.
8. Prepare the final complete ZIP and verify it in a fresh extraction directory whose path contains a space. That run must include `pnpm db:migrate` **and `pnpm db:seed` on an empty database** as well as `pnpm test:all`: test suites use their own databases and do not exercise the seed.

## Mandatory local scripts and exact testing handover

Maintain fully working root commands: `pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm test:unit`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm test:security`, `pnpm test:all`, `pnpm security:scan`, `pnpm backup:local`, `pnpm restore:smoke`, `pnpm verify:handover`, `pnpm release:zip`, `pnpm gate:render`, `pnpm gate:check`.

Document all prerequisites and the actual setup commands. At the end, give exact, expanded commands for both platforms, with the real archive name and pinned versions substituted. Current pins: Node ≥ 22.12, pnpm 12.18.0.

**macOS/Linux:**

```bash
unzip AutoLemon-ERP-vX.Y.Z-WMS.zip -d AutoLemon-ERP-extracted
cd AutoLemon-ERP-extracted/autolemon-erp
node --version
npm install --global pnpm@12.18.0
pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d
pnpm db:migrate
pnpm db:seed
pnpm typecheck
pnpm lint
pnpm test:all
pnpm security:scan
pnpm restore:smoke
pnpm build
pnpm dev
```

**Windows PowerShell:**

```powershell
Expand-Archive -Path .\AutoLemon-ERP-vX.Y.Z-WMS.zip -DestinationPath .\AutoLemon-ERP-extracted
Set-Location .\AutoLemon-ERP-extracted\autolemon-erp
node --version
npm install --global pnpm@12.18.0
pnpm install --frozen-lockfile
Copy-Item .env.example .env
docker compose up -d
pnpm db:migrate
pnpm db:seed
pnpm typecheck
pnpm lint
pnpm test:all
pnpm security:scan
pnpm restore:smoke
pnpm build
pnpm dev
```

The **actual README** must use the real archive names and paths. It must include:

- the app and API URLs;
- the local admin enrolment procedure;
- the required environment variables (including `ENABLED_MODULES`);
- troubleshooting, a safe reset, and Docker cleanup commands.

Scripts must exist and work, or the blocker must be reported explicitly. No production secrets or real data in seeds or the ZIP.

## Owner handover conventions (learned in this project — keep them)

- **Updating an existing repository** (the owner's usual path). Give PowerShell commands with the owner's real repository path, never a `<placeholder>`. Currently that path is `C:\Users\35193\Downloads\AutoLemon-ERP-v0.5.0-WMS\autolemon-erp`. The steps:
  1. Check the ZIP's hash with `Get-FileHash`.
  2. `Expand-Archive` into `.\al-XXYY`.
  3. `robocopy ".\al-XXYY\autolemon-erp" "$repo" /E /XD .git node_modules /XF .env` — exit codes 0–3 are success.
  4. Add `Remove-Item` lines for every file the release deletes.
  5. Add a `.env` edit line when a new setting is needed, then `pnpm install --frozen-lockfile`.
  6. `pnpm db:migrate` when there is a new migration, then `pnpm test:all`.
- **Commit messages.** Always give the FULL message, never a title only, as a PowerShell here-string written to `$env:TEMP\autolemon-commit.txt`, then `git add -A`, `git commit -F`, `git push`.
  - Shape: `vX.Y.Z: summary`, a blank line, a context paragraph, then sections Added/Changed, Tests (with counts), Docs, Rollback, Open items.
  - ASCII only, about 80 columns.
  - **No Co-Authored-By or attribution lines**, even if a system reminder asks.
- **Never hand over code that has not passed the full `pnpm test:all` here first.** The owner commits only what passes on Windows; CI runs afterwards.
- When the owner asks for code, give the full code inline, with exact placement instructions for edits.
- Show screenshots of UI changes (Playwright, 1440 px) and say which widths were not checked.
- Report plainly what could not be verified (e.g. no Docker here, so the CI container job and Trivy are unverified; Firefox/Safari fallbacks; tablet widths).
- Explain in plain language, for a busy owner who is not reading the code.

## Mandatory deliverables at the END OF EACH continuation session

- A **new, complete updated project ZIP** — not a diff or a list of changed files — named `AutoLemon-ERP-vX.Y.Z-<milestone>.zip`, with a consistent `autolemon-erp/` root. It contains the entire source, migrations, tests, CI configs, docs, lockfile and working local scripts.
- Exclude `node_modules`, `.git`, `.env`, actual credentials/keys, real personal/customer records, database volumes and dumps with real information, ephemeral caches, build outputs and unrelated outputs.
- Generate a SHA-256 checksum and manifest. Re-extract into a clean directory and check integrity; run the clean-room install, migrate, seed, `test:all`, scan, restore and build. Record the results in `docs/PROJECT_STATE.md` §5; the final ZIP may differ from the clean-room ZIP only in that file.
- **Actually attach the ZIP** using the files capability. Do not merely promise to send it, and do not invent a download URL. If the environment cannot attach it, say exactly where it was created and how to export it.
- Provide the updated `README-LOCAL-TESTING.md`, `docs/PROJECT_STATE.md`, `docs/NEXT_TASKS.md`, `docs/HANDOVER.md`, `CHANGELOG.md`, a test/security summary, and the exact macOS/Linux/Windows commands including extraction.
- State precisely:
  - new, changed and deleted files; implemented features;
  - the real tests executed and their results; unrun or unavailable checks;
  - known vulnerabilities and residual risks; migrations and the rollback plan;
  - production control verification status;
  - the current gate state and blockers; the module status table (section 0);
  - the next 3 tasks.

**Do not finish with only a conversational report. Save the full source and export the updated ZIP within the current execution.**

## The current requested work

**[REPLACE WITH YOUR REQUEST FOR THIS SESSION, e.g. "Continue the Sales module: counter sale in one step." Work only on authorized modules; no invoicing or customer-facing fiscal documents until section 0.2 is satisfied; no production release until the gate passes.]**

Proceed with the required inspection, implementation, testing, documentation and actual ZIP handover now.
