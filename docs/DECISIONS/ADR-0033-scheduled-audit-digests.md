# ADR-0033 — Scheduled audit-digest job and missed-run alerting

Status: Accepted (v0.6.15). Owning module: platform (audit, monitoring). Gate S-05; SEC-OPEN-008.
Builds on ADR-0027 (signed digests) and ADR-0026 (security monitor).

**Context.** ADR-0027 delivered the digest tooling (`create`, `verify`) and left the daily
schedule and write-once storage to the operator. Two gaps remained: (1) nothing checked, between
the weekly manual verifications, that the chain still matches the digests already stored; (2) a
scheduled task that silently stops (expired password, moved folder, full disk) would go unnoticed,
and the exposure window would grow from one day to "since the last digest someone noticed". The
signing key must still never be on the API host (ADR-0027).

**Decision.**

- **`pnpm audit:digest run --key <private.pem> --out-dir <dir> [--chain <id>]…`** is the daily job.
  In one invocation it creates a signed digest (written once, read-only, as `create`), then
  re-verifies **every** digest in `--out-dir` against the database (the public key is derived from
  the private key), then records the run as an audit entry `audit.digest.created` in the
  pre-authentication chain with `verified`, key id and counts (no audit contents, no key
  material). Exit 0 / 1 (problem) / 2 (usage). The next digest covers that entry as well.
- **Security monitor rule** (every `SECURITY_MONITOR_INTERVAL_SECONDS`), enabled by
  `AUDIT_DIGEST_MAX_AGE_HOURS` (0 = off; **required in production**, e.g. 26):
  `audit.digest_overdue` (HIGH) when the newest run is older than the limit or there is none;
  `audit.digest_verification_failed` (CRITICAL) when the newest run failed. One alert per missed
  period / failed run (dedupe key), delivered through the existing channels.
- Migration 0012: partial index `security_audit_digest_runs` so finding the newest run never
  scans the audit log, even before the first run.
- Scheduling recipes (cron, systemd timer, Windows Task Scheduler) in OPERATIONS §6a.

**Alternatives.** Signing inside the API on a timer (rejected in ADR-0027: key on the most exposed
host); a separate heartbeat table (another place an attacker could write, and one more migration;
the audit log is already append-only and hash-chained); verifying only the newest digest (cheaper,
but a rewrite between older digests would wait for the weekly check).

**Consequences.**

- The run record lives in the database the digests protect: someone with database write access
  can insert a fake `audit.digest.created` entry and silence the overdue alert. That does not hide
  tampering — the digests in write-once storage and `verify` are the evidence — but it can delay
  noticing that the job stopped. The write-once store's own listing (one file per day) is the
  independent check; OPERATIONS §6a weekly verification reads from it.
- Re-verification walks each chain from its genesis, so the daily job's time grows with the audit
  log (the monitor's incremental verification does not). Acceptable at one run per day; revisit if
  the job approaches its schedule interval.
- **Still owner-side** (gate S-05 stays FAIL): running the job in the target environment, the
  write-once storage, the weekly verification from it, log shipping and on-call (O-05), and an
  independent review.
