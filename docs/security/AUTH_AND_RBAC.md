# Authentication, MFA, sessions, RBAC and tenant isolation — v0.6.6

Owning module: platform/auth, platform/authz. References: NIST SP 800-63B-4, OWASP ASVS 5.0.0,
OWASP Password Storage / Session Management / CSRF cheat sheets.

## 1. Passwords

- Argon2id via `@node-rs/argon2` 2.2.2, per-hash 16-byte random salt (library), PHC string.
- Defaults **m = 64 MiB, t = 3, p = 1** (above OWASP minimum m=19 MiB,t=2). Measured on the build
  VM: m=19 MiB/t=2 ≈ 11–14 ms per hash; the default is proportionally slower. Tune
  `ARGON2_MEMORY_KIB`/`ARGON2_ITERATIONS` on production hardware (target 100–500 ms).
- `needsRehash()` upgrades stored hashes after a successful login when parameters increase.
- Policy: 12–128 chars (64+ explicitly allowed, checked exactly as typed, never truncated), any
  Unicode, no composition rules, no periodic rotation. Rejected if:
  - in the local common list or the **top 5000 common passwords that fit the policy** (SecLists
    Pwdb top-1M filtered to 12–128 chars, stored as SHA-256 prefixes; ASVS 5.0 V6.2.4);
  - in the optional offline breached corpus `BREACHED_PASSWORD_CORPUS` (ADR-0025);
  - containing the e-mail local part or the application name, or trivially repetitive;
  - **built mostly from context words** (ASVS 5.0 V6.1.2 / V6.2.11): after removing every
    context word, fewer than 8 letters/digits remain. Context words = the documented list below
    - the company code and name + the user's display name and e-mail local part (accents and
      punctuation ignored). Documented list (`CONTEXT_WORDS` in `password.ts`): autolemon, lemon,
      limao, armazem, warehouse, stock, inventario, pecas, autopecas, admin, administrador,
      operador, password, palavrapasse, senha, portugal, lisboa, porto.
- Anti-enumeration: unknown accounts still run one Argon2 verification against a startup-generated
  dummy hash; one generic error for unknown user / wrong password / disabled / not enrolled.
- Never logged: request body fields `password`, `token`, `code`, `recoveryCode` are redacted.

## 2. MFA

| Factor                                          | Status             | Notes                                                                                                                            |
| ----------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| TOTP (RFC 6238, SHA-1, 6 digits, 30 s, ±1 step) | Implemented+Tested | Seed AES-256-GCM encrypted; replay blocked via `last_used_step` (conditional update)                                             |
| Recovery codes (10 × 120-bit since v0.6.6)      | Implemented+Tested | SHA-256 stored (≥ 112 bits, ASVS V6.5.2); single use; use audited as alert; pre-v0.6.6 80-bit codes valid until used/regenerated |
| WebAuthn / passkeys (phishing-resistant)        | Implemented+Tested | Second factor and step-up; admins passkey-only when `ADMIN_PASSKEY_REQUIRED=true` (mandatory in production) — ADR-0019           |
| SMS / e-mail OTP                                | Not offered        | Deliberately excluded                                                                                                            |

MFA is **mandatory** for every account: a user without a confirmed factor cannot log in.
Passkeys are added from _A minha conta_ after a step-up (`account.mfa.change`); challenges are
single-use, purpose-bound (REGISTER/AUTHENTICATE/STEP_UP), expire after 5 minutes and are bound to
`WEB_ORIGIN` and the RP id. Under the admin policy an administrator without a passkey can reach
only `@AccountSecurity()` routes (`PASSKEY_REGISTRATION_REQUIRED`), TOTP is refused once a passkey
exists (`PASSKEY_REQUIRED`) and the last passkey cannot be revoked (`LAST_PASSKEY`).
Enrolment only through a one-time token: INVITATION (72 h) or MFA_RESET (24 h, also requires the
current password). Confirming enrolment revokes all sessions and replaces recovery codes.

## 3. Sessions

- Cookie `__Host-al_sid` (when `COOKIE_SECURE=true`): HttpOnly, Secure, SameSite=Strict, Path=/,
  no Domain, session-scoped. Value: 256-bit random token; DB stores SHA-256 only.
- States: `MFA_PENDING` (5 min, only `/auth/mfa/verify`), `ACTIVE`.
- Rotation: the pending session is revoked and a new token issued after MFA.
- Expiry: idle 30 min (sliding, written at most once/minute), absolute 12 h.
- Revocation: logout, password reset, MFA enrolment/reset, deactivation, permission change,
  warehouse re-assignment, 5 failed MFA attempts.
- CSRF: `X-CSRF-Token` = HMAC-SHA256(`CSRF_SECRET`, session id), compared in constant time
  against the stored hash; plus Origin must equal `WEB_ORIGIN`, `Sec-Fetch-Site: cross-site`
  rejected, `X-Requested-With: autolemon` required. No CORS is enabled at all.
- Step-up: `POST /api/auth/step-up` (fresh TOTP) or `POST /api/auth/step-up/passkey` stamps the
  session; valid 5 min for: role change (admin creation), warehouse re-assignment, MFA reset,
  password reset, key rotation, CSV export, inventory adjustment, reversal, release of blocked
  stock, count approval, PII read, passkey registration/removal, recovery-code regeneration,
  customer personal-data export and erasure (`customer.export` / `customer.erase`, administrators
  only, v0.6.31).
- Self-service (`/api/auth/password/change`, `/sessions`, `/sessions/:id/revoke`,
  `/sessions/revoke-others`, `/recovery-codes/regenerate`, `/passkeys…`): password change needs
  the current password, is throttled (5 failures) and revokes every other session; users list
  and revoke only their own sessions (others' ids → 404).
- Retention: ended sessions, used tokens and old idempotency rows are purged by
  `app_retention_purge` (ADR-0020); vehicle searches older than the company's chosen period by
  `app_sales_retention_purge` (ADR-0042).
- No JWT, no bearer tokens in browser storage (ADR-0003).
- **Concurrent sessions (ASVS 5.0 V7.1.2):** no fixed maximum — warehouse staff legitimately use a
  desktop and a hand-held/tablet at the same time. Compensating controls: every session is
  listed to its owner (_A minha conta_), ending another session needs step-up (V7.5.2),
  administrators can end all sessions of a user or of the whole company (step-up, audited,
  V7.4.5), and bursts of logins/failures raise security alerts (ADR-0026).
- **Administrator session controls (v0.6.6):** `POST /api/admin/users/{id}/sessions/revoke` and
  `POST /api/admin/sessions/revoke-all` (`admin.security` + step-up `users.sessions.revoke`;
  the caller's current session is kept). Logout also sends `Clear-Site-Data: "cache", "storage"`.
- **Fetch Metadata:** `Sec-Fetch-Site: cross-site` is refused on every API request, reads included.

## 3a. Authentication pathways (ASVS 5.0 V6.1.3 / V6.3.4)

| Pathway                          | Factors                                                                  | Throttling                               | Result                       |
| -------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------- | ---------------------------- |
| Login                            | password + TOTP, or password + passkey                                   | per account + per IP (DB), per-IP global | ACTIVE session after factor  |
| Login with recovery code         | password + single-use recovery code                                      | same as login                            | ACTIVE session, alert raised |
| Invitation / MFA-reset enrolment | one-time token (+ current password for reset) + new TOTP                 | per IP                                   | all sessions revoked         |
| Administrator password reset     | one-time token (60 min) + new password; MFA still required at next login | per IP                                   | all sessions revoked         |
| Step-up                          | fresh TOTP or passkey on an ACTIVE session                               | MFA attempt counter                      | 5-minute window              |

There are no other pathways: the route-inventory test fails if a new public route appears.

## 4. Authorization model (default deny)

Roles: `ADMIN` (company administrator — all permissions, may switch among own-company
warehouses) and `STAFF` (exactly one warehouse, explicit permission list).

| Permission                                              | Allows                                                                                                                                                                                                                                                                                                            | Staff-grantable     |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| wms.view                                                | read stock, nodes, documents of own warehouse                                                                                                                                                                                                                                                                     | yes                 |
| wms.receive                                             | receive, close receipts                                                                                                                                                                                                                                                                                           | yes                 |
| wms.putaway                                             | putaway, internal moves, container moves                                                                                                                                                                                                                                                                          | yes                 |
| wms.pick / wms.pack / wms.dispatch                      | outbound execution; dispatch also decrypts recipient contact                                                                                                                                                                                                                                                      | yes                 |
| wms.transfer.dispatch / wms.transfer.receive            | source / destination side of transfers                                                                                                                                                                                                                                                                            | yes                 |
| wms.returns                                             | returns and disposition                                                                                                                                                                                                                                                                                           | yes                 |
| wms.count                                               | open/record/submit counts (blind)                                                                                                                                                                                                                                                                                 | yes                 |
| wms.count.approve                                       | approve counts (+step-up, not own count)                                                                                                                                                                                                                                                                          | yes                 |
| wms.adjust                                              | opening stock, adjustments, reversals and stock release (+step-up); blocking stock                                                                                                                                                                                                                                | yes                 |
| wms.replenish                                           | rules and replenishment moves                                                                                                                                                                                                                                                                                     | yes                 |
| wms.topology.manage / wms.sku.manage                    | structure / SKU master and CSV import                                                                                                                                                                                                                                                                             | yes                 |
| wms.inbound.manage / wms.outbound.manage                | create/edit/cancel documents, allocate, close                                                                                                                                                                                                                                                                     | yes                 |
| wms.report / wms.export                                 | reports / CSV export (+step-up, audited)                                                                                                                                                                                                                                                                          | yes                 |
| sales.view / sales.manage                               | Sales: customers (incl. decrypted contacts), visits and internal orders, with sale prices (ADR-0038/0039); vehicle identification and its history, cores and their returns (ADR-0041); confirming/cancelling also needs wms.outbound.manage; price tables, core values and core options are written by ADMIN only | yes                 |
| pii.read, admin.users, admin.security, admin.audit.read | administration                                                                                                                                                                                                                                                                                                    | **no (ADMIN only)** |

Enforcement points:

0. `AuthGuard` (before any body parsing): `/api/admin/**` requires `ADMIN`; routes with `:wh`
   refuse staff of another warehouse (404). Proven for every route by
   `tests/security/route-inventory.test.ts`.
1. `requirePermission()` in every service method (`WmsRunner` for WMS).
2. `warehouseScope()` — object-level: staff ⇒ path warehouse must equal assigned warehouse;
   admin ⇒ warehouse must belong to the admin's company and be active. Failures are 404 and
   audited (`authz.denied`, reason `warehouse_scope`).
3. Every query additionally filters by `warehouse_id`/`company_id`.
4. RLS (transaction-local context) as defence in depth; composite FKs for physical integrity.
5. Background jobs (outbox dispatcher) process each tenant inside that tenant's RLS context.

Cross-warehouse transfers: the source acts in the source scope, the destination in its own
scope; transfer documents expose only warehouse codes/names and SKU quantities.

## 5. Tests

See `docs/security/SECURITY_TEST_MATRIX.md` (auth: `tests/security/attacks.test.ts`,
`tests/security/passkeys-account.test.ts`; isolation: `tests/security/isolation.test.ts`; route
inventory: `tests/security/route-inventory.test.ts`; retention: `tests/security/retention.test.ts`;
acceptance: `tests/integration/acceptance.test.ts`, `tests/integration/wms-completion.test.ts`).
