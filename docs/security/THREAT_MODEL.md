# Threat model — AutoLemon ERP v0.6.2 (WMS)

Owning module: security. Method: STRIDE per trust boundary + abuse cases. Owner column names the
role accountable for the residual risk (to be assigned to people before any production rollout).
Status values: **Implemented+Tested**, **Implemented (untested)**, **Planned**, **Not deployed**.

## 1. System boundary and assets

```mermaid
flowchart LR
  U[Warehouse staff / Admin<br/>browser + scanner] -->|TB1: Internet → ZTNA/WAF| P[Reverse proxy]
  P -->|TB2: proxy → app (private, TLS)| A[API process]
  A -->|TB3: app → DB (private, TLS)| D[(PostgreSQL)]
  A -->|TB4: app → KMS| K[KMS / secrets vault]
  D -->|TB5: backups → off-site| B[(Object-locked backup store)]
  CI[CI/CD] -->|TB6: build → registry → deploy| A
```

| Asset                                                                                   | Classification                            | Where                   |
| --------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------- |
| Inventory balances, ledger, documents                                                   | Internal-confidential, integrity-critical | DB                      |
| Credentials (password hashes), TOTP seeds, recovery codes, session/CSRF/one-time tokens | Secret                                    | DB (hashed / encrypted) |
| PII (user phone, recipient contacts), future customer data                              | Confidential personal data (GDPR)         | DB (AES-GCM)            |
| Encryption keys (KEK, DEKs)                                                             | Secret                                    | KMS / wrapped in DB     |
| Security audit log                                                                      | Integrity-critical                        | DB (+ off-site in prod) |
| Backups                                                                                 | Confidential                              | Off-site store (prod)   |
| Source, CI secrets, signing keys                                                        | Secret / integrity                        | Git host, CI            |

## 2. STRIDE by boundary

| #   | Threat                                           | Boundary      | Mitigation                                                                                                                                                                                                                                                                                                                                     | Status                                                                                            |
| --- | ------------------------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| S1  | Stolen password                                  | TB1           | Mandatory TOTP MFA for every account; password-only session has no access; throttling + backoff; Argon2id                                                                                                                                                                                                                                      | Implemented+Tested                                                                                |
| S2  | Phishing of TOTP                                 | TB1           | Passkeys (origin-bound WebAuthn) for login and step-up; admins passkey-only in production (`ADMIN_PASSKEY_REQUIRED`); TOTP remains for staff; wrong-origin/RP-id assertions rejected (tested)                                                                                                                                                  | **Implemented+Tested**                                                                            |
| S3  | Session theft / fixation                         | TB1           | Opaque 256-bit tokens, SHA-256 at rest, HttpOnly+Secure+SameSite=Strict `__Host-` cookie, rotation after MFA, idle 30 min / absolute 12 h, revoke on logout/reset/deactivation/permission change                                                                                                                                               | Implemented+Tested                                                                                |
| S4  | MFA enrolment hijack with stolen password        | TB1           | Enrolment only via admin-issued one-time token; MFA reset needs token **and** current password                                                                                                                                                                                                                                                 | Implemented+Tested                                                                                |
| T1  | Forged warehouse movements (direct API)          | TB1/TB2       | Default-deny permissions, object-level warehouse scope, barcode verification, state machines, strict DTOs                                                                                                                                                                                                                                      | Implemented+Tested                                                                                |
| T2  | Ledger/audit tampering by insider with DB access | TB3           | Append-only triggers + no grants; hash-chained audit; off-site WORM shipping; per-position ledger totals written only by a trigger, checked against the ledger by the deep reconciliation and the restore verifier (ADR-0032); daily signed-digest job re-verifies all stored digests and the monitor alerts on a missed/failed run (ADR-0033) | Triggers/chain Implemented+Tested; off-site **Not deployed**                                      |
| T3  | Mass assignment                                  | TB2           | `.strict()` DTOs, server-owned fields never accepted                                                                                                                                                                                                                                                                                           | Implemented+Tested                                                                                |
| T4  | Duplicate/replayed commands                      | TB2           | Idempotency keys, conditional updates, row locks                                                                                                                                                                                                                                                                                               | Implemented+Tested                                                                                |
| R1  | Repudiation of adjustments/approvals             | TB2           | Audit log with actor, request id, IP; four-eyes count approval                                                                                                                                                                                                                                                                                 | Implemented+Tested                                                                                |
| I1  | IDOR/BOLA across warehouses                      | TB2           | `warehouseScope()` on every WMS call; 404 for out-of-scope; RLS defence in depth                                                                                                                                                                                                                                                               | Implemented+Tested                                                                                |
| I2  | Multi-tenant leak                                | TB2/TB3       | company from session only; composite FKs; RLS; tests with two tenants                                                                                                                                                                                                                                                                          | Implemented+Tested                                                                                |
| I3  | SQL injection                                    | TB3           | Parameterised Drizzle `sql`; raw SQL allowlist gate in `security:scan`                                                                                                                                                                                                                                                                         | Implemented+Tested                                                                                |
| I4  | XSS (stored hostile text)                        | TB1           | React escaping, no `dangerouslySetInnerHTML` (lint + scan), strict CSP, JSON API with `default-src 'none'`                                                                                                                                                                                                                                     | Implemented+Tested (e2e)                                                                          |
| I5  | Sensitive data in logs/exports/errors            | all           | Log redaction paths, minimal req serialiser, audit key redaction, no stack traces, exports exclude encrypted fields                                                                                                                                                                                                                            | Implemented+Tested (partially: log content reviewed manually)                                     |
| I6  | Decryption by unauthorised users                 | TB2           | `pii.read` + step-up + audit; recipient masked without `wms.dispatch`; AAD binds tenant/record/field                                                                                                                                                                                                                                           | Implemented+Tested                                                                                |
| I7  | Backup theft                                     | TB5           | Encrypted backups (local demo AES-GCM; prod pgBackRest repo cipher + object lock), keys in separate path                                                                                                                                                                                                                                       | Local Implemented+Tested; prod **Not deployed**                                                   |
| D1  | Login brute force / credential stuffing          | TB1           | Per-email and per-IP DB throttles with exponential backoff, anti-enumeration timing                                                                                                                                                                                                                                                            | Implemented+Tested                                                                                |
| D2  | Resource exhaustion                              | TB2           | Body 256 KB (CSV 1 MB), row/col limits, pagination caps, statement timeout 15 s (`DB_STATEMENT_TIMEOUT_MS`; timeout → 503 `QUERY_TIMEOUT`), whole-ledger reconciliation limited to one run per warehouse with a 60 s budget (ADR-0031), per-IP limiter                                                                                         | Implemented; load-tested on 2 vCPU up to 10 M ledger rows (ADR-0030/0031), not on target hardware |
| E1  | Staff escalating to admin                        | TB2           | Admin-only permissions stripped for STAFF (service + auth), role change requires step-up                                                                                                                                                                                                                                                       | Implemented+Tested                                                                                |
| E2  | CSRF                                             | TB1           | Synchronizer token + Origin/Fetch-Metadata + custom header + SameSite=Strict                                                                                                                                                                                                                                                                   | Implemented+Tested                                                                                |
| E3  | SSRF                                             | TB2           | No outbound HTTP from the API; no URL-fetching features                                                                                                                                                                                                                                                                                        | N/A by design (re-review when integrations arrive)                                                |
| E4  | Path traversal / malicious uploads               | TB2           | Only CSV text import, parsed in memory, no files written; NUL/size/row/col/formula checks                                                                                                                                                                                                                                                      | Implemented+Tested                                                                                |
| E5  | Vulnerable dependency / compromised package      | TB6           | Exact pins, lockfile, pnpm supply-chain policy, `pnpm audit`, SBOM, license gate                                                                                                                                                                                                                                                               | Implemented (local); Trivy/CodeQL in CI **untested**                                              |
| E6  | Compromised CI                                   | TB6           | SHA-pinned actions, read-only default token, no deploy job, no long-lived cloud secrets                                                                                                                                                                                                                                                        | Config written; **not executed**                                                                  |
| E7  | Ransomware                                       | TB3/TB5       | Immutable off-site backups, isolated backup identity, restore drills                                                                                                                                                                                                                                                                           | **Not deployed**; procedures documented                                                           |
| E8  | Insecure deserialisation / prototype pollution   | TB2           | JSON only, Fastify `onProtoPoisoning: 'error'`                                                                                                                                                                                                                                                                                                 | Implemented+Tested                                                                                |
| E9  | Open redirect                                    | TB1           | No redirect endpoints; `redirect: 'error'` in client                                                                                                                                                                                                                                                                                           | N/A                                                                                               |
| E10 | CSV formula injection                            | export/import | Export quoting + apostrophe prefix; import rejects formula cells                                                                                                                                                                                                                                                                               | Implemented+Tested                                                                                |

## 3. Abuse cases (tested unless stated)

1. Porto operator edits the URL to Lisboa's warehouse id → 404 + `authz.denied` audit.
2. Company B admin replays Company A's ids in reads and writes → 404.
3. Operator scans a different product during picking → 409 `BARCODE_MISMATCH`.
4. Double-click / network retry on dispatch → same Idempotency-Key ⇒ applied once.
5. Two clerks allocate the last units simultaneously → total reserved never exceeds free stock.
6. Counter approves own count → 409 `SEGREGATION_OF_DUTIES`.
7. Insider with superuser edits an audit row → chain verification reports the broken sequence
   (but a superuser could rewrite the whole chain ⇒ off-site digests required).
8. Attacker with password only → cannot reach any WMS data; 5 wrong codes revoke the pending session.
9. Malicious CSV with `=HYPERLINK(…)` → import rejected, nothing written.

## 4. Residual risks and owners

| Risk                                           | Residual                                        | Owner (role)      | Treatment                                                                        |
| ---------------------------------------------- | ----------------------------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| Staff may still use TOTP (phishable)           | Medium (staff permissions are warehouse-scoped) | Security lead     | Encourage passkeys for staff; consider extending the policy after field feedback |
| No independent pentest / DAST executed         | High                                            | Security lead     | Mandatory release gate                                                           |
| WAF/ZTNA/KMS/TLS/off-site backups not deployed | High                                            | Platform/ops lead | Deploy + verify per NETWORK_AND_ZTNA / BACKUP_AND_DR                             |
| Superuser can rewrite DB history               | Medium                                          | DBA + security    | Off-site WORM audit digests, separation of duties                                |
| Local dev key provider                         | Low (refused in production config)              | Platform lead     | External KMS provider implementation (T-03)                                      |
| Performance/DoS on target hardware untested    | Medium                                          | Engineering       | Repeat load profiles on staging (T-11, E-04)                                     |
| Breached-password corpus is a small local list | Medium                                          | Security lead     | HIBP k-anonymity via egress proxy or offline corpus (SEC-OPEN-004)               |

## v0.6.1 changes to the attack surface

- **Search** (`…/search`): new read path over documents/SKUs/locations. Threats: cross-warehouse
  enumeration (mitigated: route guard + warehouse predicates in every branch, tested), wildcard
  abuse/expensive scans (literal matching, 2–64 chars, 10 rows per kind), injection (bound
  parameters). PII is not searchable.
- **Activity export**: bulk exfiltration (wms.export + step-up + audit with filters and row
  count, ≤ 366 days, 100 000-row cap), CSV formula injection (cell neutralisation; plain numbers
  only are left numeric).
- **MFA reset** now revokes passkeys — closes the "stolen passkey survives reset" path.

## v0.6.2 changes

- New SECURITY DEFINER trigger `wms_serial_guard`: it bypasses RLS to see all warehouses of the
  company, so it is restricted to reads of rows with the same `company_id`, has a fixed
  `search_path`, `EXECUTE` revoked from PUBLIC, and only raises errors (no writes).
- `sku_lots`: company-scoped RLS; runtime role can only insert and fill a missing expiry.
- CI release job gets `id-token: write` + `attestations: write` only in that job, only on `main`,
  only after every other job passed; no deployment credentials exist.

## v0.6.3 changes

- Transfer reservations (`POST …/transfers/{id}/allocate`): source-warehouse only; the
  destination sees reserved quantities but not source positions (RLS); concurrent allocations are
  serialised by row locks in id order (no over-reservation; tested).
- Offline breached-password corpus: local file, no network; malformed files refuse start-up.

## v0.6.4 changes (security monitoring, ADR-0026)

- New egress (optional): alert webhook. Threats: SSRF (URL from configuration only, never from a
  request), credential leakage (credentials in the URL refused; stored errors are URL-free),
  spoofed alerts at the receiver (HMAC signature + timestamp), data leakage (payload has no
  PII), slow receiver (5 s timeout, no redirects, bounded retries).
- Alert tampering by a compromised admin session: acknowledging needs `admin.security` + step-up,
  is audited, one-way (trigger) and cannot delete alerts; the raise itself is in the audit chain.
- Alert flooding / audit flooding: one open alert per (company, rule); job failures at most one
  new alert and one audit entry per job per hour.
- Detection gap for old tampered entries: closed by the daily full pass from the genesis.
- Residual: a database superuser can still rewrite the chain consistently and the checkpoints
  (SEC-OPEN-008 — off-site digests).

## v0.6.5 changes (signed audit digests, ADR-0027)

- New offline tool `pnpm audit:digest`. Assets: the Ed25519 signing key (operator-held, never
  read by the API, refused inside the repository, 0600, not printed, `*.pem` ignored and excluded
  from archives) and the digest files (no audit contents; read-only; to write-once storage).
- Closes "superuser rewrites the chain consistently" for entries at or before the last stored
  digest (`HASH_MISMATCH`) and "entries deleted" (`ENTRIES_MISSING`). Residual: the window after
  the last digest; a compromised digest job host could sign a digest of an already-rewritten
  chain (keep the job off the database host; compare digest series over time).
- Untrusted input: digest files are size-bounded (16 MB) and strictly schema-validated before
  their signature is checked.

## v0.6.6 changes (ASVS L2 review, ADR-0028)

- New admin endpoints that end sessions: abuse by a hijacked admin session is limited by
  `admin.security` + step-up, audit entries and the caller keeping only their own session; a
  mass revocation is visible to every user (forced re-login) and in the audit trail.
- Users need a fresh factor to end their other sessions, so a stolen session cannot lock out
  the legitimate user.
- Cross-site reads refused by Fetch Metadata (defence in depth on top of SameSite=Strict).
- Password screening now rejects the top 5000 policy-length common passwords and
  context-dominated passwords; recovery codes 120 bits.

## v0.6.7 changes (ADR-0029)

- Audit flooding via rejected requests: bounded by per-source windows, a 10 000-key cap and an
  overflow summary; payloads are never stored (no log injection, no PII from bodies).
- Social engineering of account recovery: a verification method and reference are mandatory and
  audited; self-recovery is refused, so a hijacked admin session cannot silently re-enrol its own
  second factor.

## v0.6.25–v0.6.26 changes (ADR-0037, ADR-0038)

- **Administrator dashboard** (`GET /api/admin/dashboard`): admin-only (403 for staff, audited as
  a denial); shows stock value (costs are admin-only) and technical figures. No new data leaves
  the company; traffic figures are in-process.
- **Sales module**: new personal data — customers' NIF (clear, it is the search key) and
  phone/e-mail/address (AES-256-GCM, tenant-bound, rotated with the other fields). Customers are
  company-wide; orders are warehouse-scoped under RLS (staff only their warehouse, 404 otherwise).
  Sales reaches the WMS only through its services, so stock changes keep the WMS invariants,
  idempotency and audit; confirm/cancel keys are derived from the order, so a replayed or
  concurrent confirm cannot create two reservations (tested). Sale prices become visible to
  holders of `sales.view` (owner to confirm; costs and margins stay admin-only).
- Not addressed: customer data export/erasure requests (RGPD) — no screen yet; customer-facing
  documents are deliberately absent (certified-software rule).
- v0.6.27 (ADR-0039): country/region/city in clear (search, grouping), street still encrypted;
  visit notes are free text in clear (users told not to record sensitive data); price tables are
  admin-only writes; a salesperson must be an active seller of the same company (service check +
  composite FK); customer totals are aggregated across warehouses (numbers and dates only).

## v0.6.29 changes (ADR-0041)

- **Vehicle identification**: new personal data — plates and VINs (clear: they are the search
  key) and a search history tying user, customer and vehicle. Company RLS; `sales.view` to read,
  `sales.manage` to add or correct a vehicle. Only the user who made a NOT_FOUND search can mark
  it ADDED. No external call is made (no provider connected); the provider interface catches
  failures so a down or slow provider cannot block the counter, and nothing it returns is
  trusted beyond the vehicle fields (stored as data, rendered as text). Open: retention period
  for `vehicle_searches` (owner/DPO), privacy notice.
- **Cross-references and attributes**: article-master writes stay with `wms.sku.manage`; the
  attribute filter is parsed by a strict schema (UUID + decimal or bounded text, at most five)
  and bound as SQL parameters.
- **Cores**: credit amounts are computed by the server (ACCEPTED = full, REJECTED = 0, PARTIAL
  strictly between), with database checks (`credit_due` ≤ qty × value, returns ≤ sold). Deposit
  rows are locked while a return is recorded. Option changes are admin-only and audited
  (`sales.settings.update`); each deposit keeps the options it was sold under, so a later change
  cannot alter cores in progress (tested). `core_returns` is insert-only for the runtime role.
- **Integrations**: listed only; no credentials, no outbound connection, activation disabled.

## v0.6.31 changes (ADR-0042)

- **Personal-data export** returns decrypted contact data: administrators only, fresh step-up
  (`customer.export`), audited each time; the file is built in the browser, never stored on the
  server. **Erasure** is irreversible: administrator, step-up (`customer.erase`), the customer
  number typed as confirmation, audited with counts; refused while money is owed to the customer.
- **Retention purge** runs as a SECURITY DEFINER function that deletes from one table only,
  per company setting bounded 30–3650 days by a check constraint.
- **Customer returns** create WMS stock movements: they need `sales.manage` and the WMS
  `wms.returns` permission; quantities are bounded by what was dispatched and earlier returns
  (two-transaction race accepted and marked in code).
