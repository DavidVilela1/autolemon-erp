# AutoLemon ERP — Production Readiness Gate v0.7

**Purpose:** no part of AutoLemon ERP goes into production before it is genuinely ready for real operations. This replaces the v0.6 "WMS first" gate after the owner decision of **2026-12-02**:

> "WMS code-complete; development of other modules may proceed; environment verification and independent review deferred until the full system is usable; no production release until the gate passes."

This document is the **tracking template**, not evidence that any item has passed. The source of truth for the WMS items is `docs/WMS_RELEASE_STATUS.json` in the repository (rendered to `docs/WMS_RELEASE_GATE.md`, checked by `pnpm gate:check`). The statuses below are a snapshot of that file.

**Snapshot:** v0.6.31, 2026-12-28. WMS gate state **`WMS_IN_PROGRESS`** — PASS 20, FAIL 3, BLOCKED 10, NOT_RUN 1.

Every item needs PASS/FAIL/BLOCKED/NOT_RUN, verification date, accountable reviewer, source-of-truth evidence and the fix or next action. Missing evidence is NOT_RUN or BLOCKED, never PASS. The complete release decision needs named human approval. Items deferred by the owner stay open; deferring does not waive them.

**Scope of a production release:** the WMS gate below **and** the readiness section of every module that will be enabled in production. A module that is not ready can be released only if it is switched off (`ENABLED_MODULES`) and the WMS-only gate item still passes.

## Module authorization log

| Date          | Module / scope                                                   | Decision                                              | Record                             |
| ------------- | ---------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------- |
| Project start | Platform + WMS                                                   | Build first                                           | Gate v0.6                          |
| 2026-12-02    | Other modules                                                    | May proceed; release still gated                      | `ownerDecision` in the status file |
| 2026-12-14    | ERP home (module menu, admin dashboard)                          | Built                                                 | ADR-0037                           |
| 2026-12-14    | Sales, **without invoicing**                                     | Authorized                                            | ADR-0038, ADR-0039                 |
| 2026-12-28    | Sales parts search and cores; TecDoc / vehicle data **prepared** | Authorized (no connector, no contract)                | ADR-0041                           |
| —             | Invoicing / fiscal documents                                     | Not yet: needs an approved plan (section "Invoicing") | —                                  |
| —             | TecDoc / vehicle-data contracts and connectors                   | Not yet: paid, needs the owner's approval             | —                                  |
| —             | Purchasing, CRM, Accounting                                      | Not authorized                                        | —                                  |

## WMS — functional (must all pass)

- [x] F-01 Company/tenant isolation, MFA and RBAC; one warehouse per staff member; only company Admin may navigate warehouses. — PASS
- [x] F-02 Stock-item master, units and barcodes; multiple positions per SKU within each warehouse. — PASS
- [x] F-03 Configurable storage hierarchies, direct locations, fixed compartments, movable containers. — PASS
- [x] F-04 Inbound expected/unplanned receipts, shortages/overages, partial receipts and inspection. — PASS
- [x] F-05 Putaway and location/container moves with scan verification. — PASS
- [x] F-06 Append-only stock ledger, atomic balance projections, availability, reservations and holds. — PASS
- [x] F-07 WMS-native outbound requests, picking across positions, packing and dispatch. — PASS
- [x] F-08 Inter-warehouse transfers with in-transit custody and independent source/destination roles. — PASS
- [x] F-09 Internal location replenishment and low-stock recommendations (no purchasing dependency). — PASS
- [x] F-10 Returns, quarantines, stock dispositions and adjustment/correction workflows. — PASS
- [x] F-11 Full/cycle/blind counts, recounts, discrepancy approvals and reconciliation. — PASS
- [x] F-12 Operational reports, search/filter/export, barcode/print labels and pt-PT operator UX. — PASS
- [x] F-13 Full workflow proven with all non-WMS ERP business modules absent (acceptance suite runs with `ENABLED_MODULES=wms`; keep it so as modules are added). — PASS

## WMS — engineering integrity (must all pass)

- [x] E-01 PostgreSQL integration and E2E tests; real workflow state machine/invariant tests. — PASS
- [x] E-02 Concurrency, retry, idempotency, transaction rollback and failure-injection tests. — PASS
- [x] E-03 Validated migration upgrade/rollback or documented forward-recovery plan. — PASS
- [ ] E-04 Representative load, stress, availability and performance targets agreed and met. — **BLOCKED** (targets to be agreed by the owner; deferred)
- [x] E-05 Full API docs, ERD, ADRs, comments, onboarding, maintenance and incident runbooks. — PASS
- [x] E-06 Clean-room installation (migrate, seed on an empty database, full suite), local commands and full source ZIP verified. — PASS

## WMS — security and privacy (must all pass)

- [x] S-01 Authentication/session/MFA flows verified; default-deny tenant/warehouse permissions. — PASS
- [x] S-02 Input/schema validation, parametrized SQL, output encoding, upload/CSV/SSRF safeguards. — PASS
- [ ] S-03 Managed encryption keys, AEAD for classified sensitive fields, rotation/restore test. — **FAIL** (no production KMS yet; deferred)
- [ ] S-04 Data-at-rest and TLS/in-transit encryption verified in target production environment. — **BLOCKED** (no environment)
- [ ] S-05 Audit logs, retention, tamper resistance and security monitoring verified. — **FAIL** (in-app controls exist; production monitoring not deployed)
- [ ] S-06 Applicable ASVS Level 2 controls and security negative tests have evidence. — **BLOCKED** (needs the independent review)
- [ ] S-07 Human security code review and independent penetration assessment completed. — **BLOCKED** (deferred until the full system is usable)
- [ ] S-08 No unaccepted critical/high-risk findings. — **NOT_RUN** (depends on S-07)

## WMS — operations and handover (must all pass)

- [ ] O-01 Production network controls: WAF, VPN/ZTNA, isolated DB, least-privilege infrastructure. — **BLOCKED**
- [ ] O-02 Fail-closed CI/CD, artifact signatures and gated deployments demonstrated. — **FAIL** (branch protection and signing not set up; deferred)
- [ ] O-03 Daily encrypted, offsite/isolated backups, retention and key recovery verified. — **BLOCKED**
- [ ] O-04 Real restore rehearsal, RPO/RTO, incident and disaster-recovery playbooks tested. — **BLOCKED**
- [ ] O-05 Monitoring/alerting, on-call/support ownership and operational playbooks demonstrated. — **BLOCKED** (the admin dashboard is per-process and does not count)
- [ ] O-06 Real warehouse-operator pilot / acceptance testing signed off. — **BLOCKED**
- [ ] O-07 Release owner has approved production-readiness evidence and residual risk. — **BLOCKED**

## Sales — readiness (must all pass before Sales is enabled in production)

Not yet tracked in the status file. Move these into it (IDs `SA-xx`) when Sales approaches release.

Functional:

- [ ] SA-01 Customers: NIF validation, encrypted contacts and street address, country/district/city, salesperson, price table, invoicing type and payment days, plafond, visits, activity. — Built and tested (v0.6.27); **owner review pending**
- [ ] SA-02 Price tables administered by administrators only; order lines default to the customer's table. — Built and tested; owner review pending
- [ ] SA-03 Internal orders reserve stock only through WMS services; idempotent and concurrency-safe confirm; cancel releases the reservation. — Built and tested; owner review pending
- [ ] SA-12 Parts search: plate/VIN identification with search history (user, customer, result); cross-references (OEM/aftermarket, replaced, obsolete); attribute filters; cores with the three company options, each deposit keeping the options it was sold under. — Built and tested (v0.6.29); **owner review pending**
- [ ] SA-04 Next flows agreed and built. — Counter sale, vehicle on order, customer returns, Sales dashboard built (v0.6.31); **owner review pending** Owner answers needed:
  - which customer types (garages, counter, other shops, online);
  - whether there is a one-step counter sale;
  - whether delivery status flows back to the order;
  - whether returns are linked to orders. — **NOT_RUN**

Decisions and rules:

- [ ] SA-05 Owner confirms that holders of `sales.view` may see sale prices (ADR-0038). — **NOT_RUN**
- [ ] SA-06 Owner confirms that "plafond" means a credit limit and not a store-credit balance (ADR-0039). — **NOT_RUN**
- [ ] SA-07 Certified accountant confirms that internal orders are not customer documents, and nothing customer-facing is printed or sent. — **NOT_RUN**
- [ ] SA-13 Certified accountant confirms the IVA treatment of core deposits (modelled as taxable with the goods) and how core credit is issued (credit note from the invoicing module). — **NOT_RUN**
- [ ] SA-14 Vehicle-data provider and TecDoc licence chosen and contracted by the owner; connectors built and tested against them. — **NOT_RUN** (paid; approval needed)

Privacy and security:

- [ ] SA-08 RGPD: export and erasure of a customer's personal data is possible. — Built and tested (v0.6.31, ADR-0042); **legal/DPO review NOT_RUN**
- [ ] SA-15 RGPD: retention period for the vehicle search history decided, purge implemented, privacy notice updated. — Purge and setting built (v0.6.31); **period and privacy notice NOT_RUN** (owner/DPO)
- [ ] SA-09 Sales covered by the human security review and penetration test (with S-07). — **BLOCKED**

Release:

- [ ] SA-10 Sales operator acceptance with real users. — **BLOCKED**
- [ ] SA-11 Plafond enforcement and last payment, once invoicing exists. — **BLOCKED** (depends on Invoicing)

## Invoicing — readiness (planning gate; nothing may be built until the plan is approved)

Invoicing will be built in-house. In Portugal it must be produced by software certified by the Autoridade Tributária. This list is engineering guidance, not legal advice: confirm every item with the certified accountant and the official sources (portaldasfinancas.gov.pt, dre.pt) when the work starts.

Planning:

- [ ] IN-01 Owner approves an invoicing module plan; the accountant reviews it. — **NOT_RUN**
- [ ] IN-02 Document types defined: Fatura, Fatura-Recibo, Fatura Simplificada, notas de crédito/débito, recibos. Also decided: whether customer-facing quotes/pro-formas/order notes and transport documents are in scope (they are fiscally relevant too). — **NOT_RUN**

Technical requirements:

- [ ] IN-03 Signature and hash chain per Portaria 363/2010 (RSA key, chained hashes, immutable documents, cancellation and credit notes instead of edits). — **NOT_RUN**
- [ ] IN-04 Document series communicated to AT; ATCUD and QR code on every document. — **NOT_RUN**
- [ ] IN-05 SAF-T (PT) export validated; AT communication (e-Fatura; transport documents if in scope). — **NOT_RUN**
- [ ] IN-06 Qualified electronic signature for PDF invoices. Scheduled from 1 January 2027, with a proposed extension to the end of 2027 — check the rule in force. — **NOT_RUN**
- [ ] IN-07 Archiving and retention periods met; documents reproducible. — **NOT_RUN**

Certification and release:

- [ ] IN-08 AT software certification obtained, with the certificate number shown on documents. — **NOT_RUN**
- [ ] IN-09 Security review of key handling for document signing (production KMS or HSM). — **NOT_RUN**

## Release decision

Only when **every** WMS item and every readiness item of the enabled modules is truly verified and approved:

1. Mark `WMS_PRODUCTION_READY` (and record each module's readiness) with evidence. Export and attach the complete project ZIP, checksum, evidence, security reports and release dossier.
2. The named release owner signs off the evidence and the residual risk.
3. Deploy only with the owner's explicit authorization, to the approved environment.
4. Keep the standalone WMS contract: the system must still run with `ENABLED_MODULES=wms`.

**Do not equate a release candidate with a production-ready product.**
