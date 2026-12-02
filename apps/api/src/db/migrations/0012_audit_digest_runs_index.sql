-- =============================================================================
-- Migration 0012_audit_digest_runs_index — finds the latest scheduled audit-digest run without
-- scanning the audit log (ADR-0033). Owning module: platform (audit/monitoring). Reviewed: v0.6.15.
--
-- The security monitor (every SECURITY_MONITOR_INTERVAL_SECONDS) reads the newest
-- `audit.digest.created` entry of the pre-authentication chain. With no run recorded yet, the
-- general (occurred_at, action) index would be walked end to end on every pass; this partial
-- index holds only those entries (one per day).
-- Rollback: DROP INDEX security_audit_digest_runs;
-- =============================================================================

CREATE INDEX security_audit_digest_runs ON security_audit_log (occurred_at DESC)
  WHERE action = 'audit.digest.created' AND company_id IS NULL;
