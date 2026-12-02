# Operations — AutoLemon ERP v0.6.20

Owning module: operations. **Production deployment is not configured and not approved.** This
document describes how the system is configured and operated, and what must exist first.

## 1. Configuration (environment variables)

Validated at startup by `apps/api/src/config/env.ts` (invalid ⇒ process exits).

| Variable                                                                        | Default                    | Production rule                                                                                                                                                                     |
| ------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                      | development                | `production`                                                                                                                                                                        |
| `APP_DATABASE_URL`                                                              | —                          | `autolemon_app` role, from secrets manager                                                                                                                                          |
| `DATABASE_URL`                                                                  | —                          | owner role, **only** for the migration job                                                                                                                                          |
| `DB_SSL`, `DB_SSL_CA_FILE`                                                      | disable                    | must be `verify-full` (enforced)                                                                                                                                                    |
| `DB_POOL_MAX`                                                                   | 10                         | size to DB connection budget                                                                                                                                                        |
| `DB_STATEMENT_TIMEOUT_MS`                                                       | 15000                      | per-statement limit of the API pool (ms); a timeout returns 503 `QUERY_TIMEOUT`. Reconciliation has its own 60 s budget (one run per warehouse at a time); `restore:smoke` has none |
| `API_HOST`, `API_PORT`                                                          | 127.0.0.1, 3000            | private interface                                                                                                                                                                   |
| `WEB_ORIGIN`                                                                    | http://localhost:5173      | exact https origin (enforced https)                                                                                                                                                 |
| `TRUST_PROXY`                                                                   | false                      | proxy IPs/CIDRs only; `true` refused                                                                                                                                                |
| `COOKIE_SECURE`                                                                 | true                       | must be true                                                                                                                                                                        |
| `SESSION_IDLE_MINUTES` / `SESSION_ABSOLUTE_HOURS` / `STEP_UP_MINUTES`           | 30 / 12 / 5                | policy                                                                                                                                                                              |
| `WEBAUTHN_RP_ID`                                                                | host of WEB_ORIGIN         | registrable domain of WEB_ORIGIN                                                                                                                                                    |
| `ADMIN_PASSKEY_REQUIRED`                                                        | false                      | must be true (admins: passkey only)                                                                                                                                                 |
| `AUDIT_DIGEST_MAX_AGE_HOURS`                                                    | 0 (off)                    | **required**, e.g. 26 — alert when the daily `pnpm audit:digest run` has not succeeded within this many hours (§6a, ADR-0033)                                                       |
| `KEY_PROVIDER`                                                                  | local-dev                  | `external-kms` (local-dev refused)                                                                                                                                                  |
| `LOCAL_DEV_KEKS`, `CSRF_SECRET`                                                 | generated in dev           | CSRF secret from vault; no dev keyring                                                                                                                                              |
| `ARGON2_MEMORY_KIB` / `ARGON2_ITERATIONS`                                       | 65536 / 3                  | benchmark on target hardware                                                                                                                                                        |
| `ENABLED_MODULES`                                                               | wms                        | unknown modules refused                                                                                                                                                             |
| `LOG_LEVEL`                                                                     | info                       | info                                                                                                                                                                                |
| `AUTH_THROTTLE_ENABLED`                                                         | true                       | must be true                                                                                                                                                                        |
| `RETENTION_COMMAND_LOG_DAYS` / `_SESSION_DAYS` / `_TOKEN_DAYS` / `_OUTBOX_DAYS` | 30 / 30 / 30 / 90          | ≥ 7 each; align with the records of processing (GDPR)                                                                                                                               |
| `BREACHED_PASSWORD_CORPUS`                                                      | unset (built-in list only) | path to the offline SHA-1 corpus built with `scripts/prepare-breached-corpus.mjs` (ADR-0025); read-only to the API user; refresh periodically                                       |
| `SECURITY_MONITOR_INTERVAL_SECONDS`                                             | 300                        | 60–300; security rules, audit-chain checkpoints and alert delivery (ADR-0026)                                                                                                       |
| `ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_SECRET`                                     | unset (log sink only)      | https endpoint of the SIEM/pager bridge (no credentials in the URL); secret ≥ 32 chars from the secrets manager; allow this egress only                                             |

## 2. Deployment outline (when approved)

1. Provision network per `docs/security/NETWORK_AND_ZTNA.md`, DB per `infra/postgres/*`.
2. Create roles out of band: owner (migrations), `autolemon_app` (LOGIN, strong password, no
   superuser/bypassrls), backup role.
3. Run migrations as a one-off job with `DATABASE_URL` (owner); app never receives owner creds.
4. Provision the first tenant with an operator script based on `provisionTenant()`
   (company + warehouses + first admin invitation); deliver the invitation link out of band.
5. Deploy API image (non-root, read-only) and static web build behind the proxy.
6. Post-deploy smoke: `/api/health`, login + MFA with a test account, `/stock/reconciliation`.

## 2a. Data retention

The API runs `app_retention_purge` every 6 hours (ADR-0020). It deletes only: idempotency rows
older than `RETENTION_COMMAND_LOG_DAYS` (the replay window ends there), sessions that ended more
than `RETENTION_SESSION_DAYS` ago, used/expired one-time tokens older than `RETENTION_TOKEN_DAYS`,
outbox events **published** more than `RETENTION_OUTBOX_DAYS` ago, and idle throttle rows. It
never touches inventory history, documents or the security audit log. Each run that deleted rows
writes `system.retention.purge` to the audit log; failures are logged as `retention purge failed`
(alert on it once monitoring exists).

## 3. Monitoring

**In the application (v0.6.4, ADR-0026):** the security monitor raises alerts from the audit log
(login/MFA failure bursts, access-denied spikes, recovery-code use, MFA resets, PII-read and
export bursts, key rotation, broken audit chain, stuck outbox, failed retention/outbox jobs). Every
new alert is one `warn` log line with `securityAlert: true` — route that to paging — and,
optionally, a signed webhook. Administrators see and acknowledge alerts in **Segurança**.

**Still to deploy (owner-side, gate O-05):** the items below, log shipping, paging/on-call.

Metrics: request rate/latency/error by route, 401/403/429 rates, DB pool saturation, outbox
backlog (`SELECT count(*) FROM domain_outbox WHERE published_at IS NULL`), last backup age, WAL
archive lag, reconciliation mismatches (must be 0). Alerts per `AUDIT_LOGGING.md` §5.

## 4. Log policy

Structured JSON (pino via Fastify) with redaction of cookies, authorization, CSRF and
idempotency headers, and body secret fields; request logs contain method, path (no query string),
status, request id. No stack traces in responses. Ship to central store; retention 90 days.

## 5. Patching

Weekly base-image rebuild; monthly dependency review; emergency path for critical advisories
(72 h). Re-run `pnpm test:all` + `security:scan` + restore smoke before every release.

## 6a. Signed audit digests (ADR-0027, ADR-0033)

**One-time**, on the job host or operator workstation (not the API host), outside the repository:

```bash
pnpm audit:digest keygen --out-dir /secure/autolemon-digest-keys
```

Keep the `*.private.pem` in the secrets manager of the digest job; give the `*.public.pem` to the
auditor and store it next to the digests.

**Daily: the scheduled job.** One command creates the digest, re-verifies every digest already in
the folder against the database, and records the run in the audit log (`audit.digest.created`)
so the API can alert when it stops running. It uses the API's database variables (read-only use
of `APP_DATABASE_URL`, plus one audit entry). Exit codes: 0 OK, 1 verification problem (SEV-1),
2 usage/configuration error.

```bash
pnpm audit:digest run --key /secure/autolemon-digest-keys/audit-digest-<id>.private.pem --out-dir /var/lib/autolemon/digests
# then copy the new file to write-once storage (object lock in compliance mode, separate account)
```

Schedule it once a day, for example at 02:15:

- **Linux cron**: `15 2 * * * cd /opt/autolemon-erp && pnpm audit:digest run --key … --out-dir … >> /var/log/autolemon-digest.log 2>&1`
- **systemd**: a `oneshot` service running the command above (`WorkingDirectory=` the repository)
  plus a timer with `OnCalendar=*-*-* 02:15:00` and `Persistent=true`.
- **Windows Task Scheduler** (PowerShell, as the job account):

  ```powershell
  $a = New-ScheduledTaskAction -Execute 'pnpm.cmd' -WorkingDirectory 'C:\autolemon-erp' `
       -Argument 'audit:digest run --key C:\secure\keys\audit-digest-<id>.private.pem --out-dir D:\autolemon\digests'
  Register-ScheduledTask -TaskName 'AutoLemon audit digest' -Action $a -Trigger (New-ScheduledTaskTrigger -Daily -At 02:15)
  ```

Set **`AUDIT_DIGEST_MAX_AGE_HOURS=26`** on the API (required in production). The security monitor
then raises `audit.digest_overdue` (HIGH) when no run was recorded within 26 hours, and
`audit.digest_verification_failed` (CRITICAL) when the latest run found a problem. Both go to the
alert channels (log, signed webhook).

**Weekly and during any incident**, from the write-once copy, with the public key only:

```bash
pnpm audit:digest verify --pub audit-digest-<id>.public.pem /path/to/digests
```

Exit 1 (`HASH_MISMATCH`, `ENTRIES_MISSING`, `CHAIN_BROKEN`) is a SEV-1 (RUNBOOKS §4).

## 6. Incident handling (outline)

Detect (alerts, audit verify failure) → triage (severity, scope via audit/ledger) → contain
(end sessions: Administração → _Terminar sessões_ per user or Segurança → _Terminar todas as sessões_, both audited; disable users; block at ZTNA/WAF) →
eradicate → recover (restore per BACKUP_AND_DR) → post-incident review; GDPR breach assessment
with DPO within 72 h.

## 7. Upgrades and rollback

- Migrations are forward-only; every release must be compatible with the previous app version
  for one deploy (expand → migrate → contract pattern).
- Rollback = redeploy previous image; never edit applied migrations (checksum guard aborts).
- **Migrations that take locks.** 0010 (v0.6.13) back-fills the per-position ledger totals while
  holding a lock that blocks ledger writes — roughly 10 s per 10 million ledger rows; 0011 builds
  two indexes, blocking writes to `reservations` and `containers` for seconds. Run the migration
  job in a quiet period; reads are not blocked.
- Before upgrade: backup + restore smoke; after: reconciliation endpoint must return empty lists.

## 8. Useful operator queries

```sql
-- Ledger reconciliation (must return 0 rows)
SELECT p.id FROM stock_positions p LEFT JOIN inventory_ledger l ON l.position_id = p.id
GROUP BY p.id HAVING p.qty_on_hand <> coalesce(sum(l.qty_delta), 0);
-- Active sessions per user
SELECT user_id, count(*) FROM sessions WHERE revoked_at IS NULL AND absolute_expires_at > now() GROUP BY 1;
```
