# Next tasks — ordered roadmap (WMS hardening first) — updated v0.6.31

Owning module: architecture. Each task lists dependencies and the acceptance test that closes it.
**Product-owner rule (2026-11-10), relaxed 2026-12-02:** WMS code-complete; development of
other modules may proceed; environment verification and independent review deferred until the
full system is usable; no production release until the gate passes. Status per criterion:
`docs/WMS_RELEASE_GATE.md`.

## Now (owner request 2026-12-14) — Sales module (no invoicing)

- **Done in v0.6.25:** ERP home for administrators — module menu + company dashboard
  (ADR-0037).
- **Done in v0.6.26:** Sales slice 1 — customers and internal orders reserving stock through the
  WMS (ADR-0038).
- **Done in v0.6.27:** price tables, customer address/salesperson/terms/plafond, visits, last
  purchase and yearly spend (ADR-0039). Plafond enforcement and last payment wait for invoicing.
- **Done in v0.6.29:** parts search — plate/VIN identification with search history,
  cross-references (OEM/aftermarket, replaced and obsolete), technical-attribute filters, cores
  with the three company options, prepared TecDoc/vehicle-data integrations (ADR-0041).
- **Done in v0.6.31:** search → order (order in preparation), vehicle on the order, counter sale,
  customer returns of goods (WMS inspection + credit due), customer data export/erasure (RGPD),
  configurable retention of the vehicle search history, Sales figures on the dashboard (ADR-0042).
- **Open decisions from v0.6.29 (owner):**
  - vehicle-data provider and contract (plate → vehicle); TecDoc licence (TecAlliance) — both
    paid, no spending without approval;
  - IVA on core deposits (modelled as taxable) — confirm with the accountant before invoicing;
  - retention period for the vehicle search history (the setting and the purge exist since
    v0.6.31; the period is the company's choice) and the privacy notice;
  - whether returned cores enter WMS stock (a "cores" stock status or location);
  - "subscribe and activate" design for integrations (billing, per-company credentials in the
    secrets store, connector refresh).
- **Next (owner input needed):** customer types (garages, counter, other shops, online) and
  which flows come next — counter sale (order confirmed and dispatched in one go), delivery
  status back to the order, returns linked to orders, Sales figures on the home dashboard.
  Confirm with the accountant that internal orders are not handed to customers, and confirm that
  sales staff may see sale prices. **No invoicing or customer-facing documents** until the
  in-house certified invoicing module is planned as its own project (gate v0.7, section
  "Invoicing").

## Earlier (owner request 2026-12-02) — WMS article and stock-screen changes

- R1 article model — **done in v0.6.17** (ADR-0034).
- R2 prices and receiving — **done in v0.6.18** (ADR-0035; margin = markup on cost, per article;
  no margin → no price).
- R3 merged stock/search screen + product window — **done in v0.6.19** (ADR-0036).
- R4 styling to the owner's SVG template — **done in v0.6.20**.

Done in v0.6.0: T-01 (passkeys), T-08 (module boundaries), T-09 (self-approval and consumed-stock
reversal tests; replenishment over-target is reported, not refused), T-10 (axe on every screen —
manual screen-reader pass still open), T-12 (retention), T-21 (units of measure), T-22 (un-pick,
un-pack), T-24 (rename/deactivate; moving subtrees still unsupported), lots through transfers
(part of T-20).

## Next three WMS tasks (gate order) — after v0.6.8

1. **O-02** — owner reports the `node-next` and `release-candidate` results of the v0.6.3–v0.6.8
   pushes; then container image signing (cosign keyless) and a deployment workflow gated on
   manual approval (no deployment).
2. **E-04 sign-off** — owner confirms or changes `docs/perf/targets.json` (status AGREED); then
   the representative profile is repeated on staging hardware.
3. **Staging readiness pack (T-05)** — reviewed checklist + scripts for a private staging
   environment on the owner's chosen provider (no spending without approval), to verify DAST,
   ENV items, KMS, monitoring/digests, O-01…O-05 and the load profile on real hardware.

Owner-side, in parallel: push v0.6.8; branch protection; KMS choice; staging environment;
breached-password corpus; penetration test (S-07); warehouse pilot (O-06).

Done in v0.6.15: S-05 code part — daily `audit:digest run` job and missed/failed-run alerts (ADR-0033).

Done in v0.6.13: T-11 picking contention, relocation lock ordering, incremental reconciliation, order-view fix (ADR-0032).

Done in v0.6.10: reconciliation budget/timeout fix found on the owner's workstation (ADR-0031).

Done in v0.6.9: T-11 allocation contention + ledger growth to 10 M rows; deadlock fix (ADR-0031).

Done in v0.6.8: T-11 load harness and baseline (ADR-0030).

Done in v0.6.7: ASVS V16.3.3 and V6.4.4 (ADR-0029); S-06 now has no known code-level gap.

Done in v0.6.6: S-06 requirement-level ASVS review and its code-level gaps (ADR-0028).

Done in v0.6.5: SEC-OPEN-008 tooling (signed audit digests, ADR-0027).

Done in v0.6.4: S-05 code part (security monitoring and alerts, ADR-0026).
Done in v0.6.3: T-26 (transfer reservations, near-expiry report), T-04 code part (offline corpus).
Done in v0.6.2: T-20 (FEFO, requested lots, serial uniqueness); O-02 workflow parts.
Done in v0.6.1: F-12 (T-27), E-05 (T-31), F-05 replenishment scan prompt, local gitleaks.

## A. Security and production-readiness (release blockers)

| Id       | Task                                                                                                                                                                                                                                                                                                                                                                                            | Depends on | Acceptance                                                                                                                                  |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| ~~T-01~~ | ✅ v0.6.0 — WebAuthn/passkeys (`@simplewebauthn/server` 14.x + browser 14.x): registration with step-up, login as second factor, admin policy "passkey required", credential list/revoke                                                                                                                                                                                                        | —          | Playwright virtual-authenticator e2e (register, login, revoke); TOTP fallback still works; admins without passkey blocked from admin routes |
| T-02     | Run CI on a protected GitHub repo (Node 26 + PG 18 matrix), branch protection, CODEOWNERS                                                                                                                                                                                                                                                                                                       | —          | All jobs green incl. CodeQL/Trivy/gitleaks; evidence linked in PROJECT_STATE                                                                |
| T-03     | External KMS provider (AWS KMS / Azure Key Vault / Vault Transit) behind `KeyProvider`                                                                                                                                                                                                                                                                                                          | T-02       | Integration test against a KMS emulator; rewrap job; app refuses start without KMS in production                                            |
| T-04     | ✅ code v0.6.3 (provisioning open) — Breached-password corpus (offline k-anonymity range files or HIBP via egress proxy)                                                                                                                                                                                                                                                                        | —          | Unit tests with known-breached samples                                                                                                      |
| T-05     | Staging deployment per NETWORK_AND_ZTNA (WAF, ZTNA, TLS 1.3, private DB, egress deny)                                                                                                                                                                                                                                                                                                           | T-02, T-03 | Verification checklist all ✔ with evidence                                                                                                  |
| T-06     | Off-site immutable backups (pgBackRest + object lock), WAL PITR, alerting; first quarterly restore exercise with measured RPO/RTO                                                                                                                                                                                                                                                               | T-05       | Signed exercise log                                                                                                                         |
| T-07     | DAST (ZAP baseline + authenticated full scan) in staging; fix findings                                                                                                                                                                                                                                                                                                                          | T-05       | Report with no high/critical                                                                                                                |
| ~~T-08~~ | ✅ v0.6.0 — Lint-enforced module boundaries (no imports from wms → other modules' internals; only engine writes stock tables)                                                                                                                                                                                                                                                                   | —          | ESLint rule + failing fixture test                                                                                                          |
| ~~T-09~~ | ✅ v0.6.0 — Negative test: counter self-approval; reversal of already-consumed stock; replenishment over-target                                                                                                                                                                                                                                                                                 | —          | New tests pass                                                                                                                              |
| T-10     | 🟡 axe done in v0.6.0 — axe checks on every screen; manual screen-reader pass (NVDA/VoiceOver); keyboard-only walkthrough                                                                                                                                                                                                                                                                       | —          | No violations; findings documented in DESIGN_SYSTEM                                                                                         |
| T-11     | ◐ v0.6.8: harness + baseline (ADR-0030); v0.6.9: allocation contention, 10 M-row ledger growth, deadlock + ledger-query fixes (ADR-0031). v0.6.13: picking contention, relocation lock ordering, incremental reconciliation (ADR-0032). Open: 50 pickers on target hardware (E-04) — Load/concurrency benchmarks (k6): 50 concurrent pickers, allocation contention, ledger growth to 10 M rows | T-02       | p95 targets documented; indexes tuned                                                                                                       |
| ~~T-12~~ | ✅ v0.6.0 — Retention jobs: command_log (90 d), expired sessions/tokens, outbox (published > 30 d)                                                                                                                                                                                                                                                                                              | —          | Scheduled job + tests                                                                                                                       |
| T-13     | Independent pentest + human security review sign-off                                                                                                                                                                                                                                                                                                                                            | T-01…T-07  | Report, all high/critical closed                                                                                                            |

## B. WMS functional hardening

| Id       | Task                                                                                                         | Acceptance                               |
| -------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| ~~T-20~~ | ✅ v0.6.2 — Lot/serial end-to-end (FEFO allocation, serial uniqueness, lot on pick/pack)                     | Acceptance flow with LOT and SERIAL SKUs |
| ~~T-21~~ | ✅ v0.6.0 — Unit-of-measure conversions on receipt/pick (box of 10 ⇒ base units via barcode `qty_per_uom`)   | Scan box barcode receives 10             |
| ~~T-22~~ | ✅ v0.6.0 — "Unpick" (return PICKED stock to shelf) and package re-open                                      | Close order after unpick                 |
| T-23     | Nested containers (pallet → boxes) with explicit rules, or keep unsupported                                  | ADR + tests                              |
| T-24     | 🟡 rename/deactivate done in v0.6.0 — Topology editing: deactivate nodes, rename, move empty subtrees safely | Tests: cannot deactivate with stock      |
| T-25     | Printing: ZPL/PDF label templates, scanner-mode full-screen picking UI for tablets                           | Field test on a real scanner             |
| ~~T-26~~ | ✅ v0.6.3 — Transfer pick lists with reservations at source (allocation before dispatch)                     | Concurrency test with outbound           |
| ~~T-27~~ | ✅ v0.6.1 (saved reports still open) — Activity search across documents; saved reports; CSV export of ledger | Tests                                    |
| T-28     | Event consumers SDK (typed event schemas, versioning policy, replay tool)                                    | Contract tests                           |

## B2. Added by the v0.6.0 session

| Id   | Task                                                                                            | Acceptance                                       |
| ---- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| T-29 | Re-map `docs/WMS_RELEASE_GATE.md` to the product owner's v0.6 checklist when provided           | Every checklist line has a status and evidence   |
| T-30 | Admin break-glass procedure for single-admin tenants (SEC-OPEN-018)                             | Runbook + staging exercise                       |
| T-31 | Operator manual (pt-PT) for warehouse staff, including scanner workflows and exception handling | Reviewed by warehouse staff                      |
| T-32 | CI: add Node 26 to the matrix; branch protection and CODEOWNERS on the GitHub repository        | Green run on Node 22 + 26 / PostgreSQL 18 linked |

## C. Later business domains (only after A, B and product-owner approval)

1. Automotive catalogue / fitment (TecDoc integration) as an extension module (relational tables).
2. Commercial: customers (encrypted PII), quotes, sales orders → creates WMS outbound requests via service API.
3. Procurement: suppliers, purchase orders → WMS expected inbound documents.
4. Certified invoicing + SAF-T (PT) + AT transport document communication (legal review mandatory).
5. Finance/accounting integration.
