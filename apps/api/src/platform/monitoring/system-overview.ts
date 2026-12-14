/**
 * @file Technical part of the administrator dashboard (ADR-0037): API process, HTTP traffic and
 * response times, database health, users and sessions, and the security summary. Admin only.
 * @module platform/monitoring
 */
import { sql } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import { one } from '../../db/database.js';
import { type Actor, requireAdmin } from '../authz/actor.js';
import type { RequestMetrics } from './request-metrics.js';
import type { SecurityMonitor } from './security-monitor.js';

const mb = (bytes: number) => Math.round(bytes / 1024 / 102.4) / 10;

/** Builds the technical overview from in-process metrics and cheap database statistics. */
export class SystemOverview {
  constructor(
    private readonly database: Database,
    private readonly metrics: RequestMetrics,
    private readonly monitor: SecurityMonitor,
  ) {}

  /** Technical and security figures for the caller's company (24 h security window). */
  async overview(actor: Actor) {
    requireAdmin(actor);
    const t0 = performance.now();
    await this.database.systemTx((tx) => one(tx, sql`SELECT 1 AS ok`));
    const pingMs = Math.round((performance.now() - t0) * 10) / 10;
    const db = await this.database.systemTx((tx) =>
      one<{ sizeBytes: string; version: string; connections: number; cacheHitPct: string | null }>(
        tx,
        sql`SELECT pg_database_size(current_database())::text AS "sizeBytes",
              current_setting('server_version') AS version,
              (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections,
              (SELECT round(100.0 * blks_hit / nullif(blks_hit + blks_read, 0), 1)::text
                 FROM pg_stat_database WHERE datname = current_database()) AS "cacheHitPct"`,
      ),
    );
    const people = await this.database.systemTx((tx) =>
      one<{ active: number; admins: number; invited: number; disabled: number; withoutMfa: number; sessions: number }>(
        tx,
        sql`SELECT count(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
              count(*) FILTER (WHERE status = 'ACTIVE' AND role = 'ADMIN')::int AS admins,
              count(*) FILTER (WHERE status = 'INVITED')::int AS invited,
              count(*) FILTER (WHERE status = 'DISABLED')::int AS disabled,
              count(*) FILTER (WHERE status = 'ACTIVE' AND mfa_enrolled_at IS NULL)::int AS "withoutMfa",
              (SELECT count(*)::int FROM sessions s WHERE s.company_id = ${actor.companyId} AND s.state = 'ACTIVE'
                 AND s.revoked_at IS NULL AND s.idle_expires_at > now() AND s.absolute_expires_at > now()) AS sessions
            FROM users WHERE company_id = ${actor.companyId}`,
      ),
    );
    const sec = await this.monitor.overview(actor, 24 * 60);
    const mem = process.memoryUsage();
    return {
      api: {
        node: process.version,
        uptimeSeconds: Math.round(process.uptime()),
        rssMb: mb(mem.rss),
        heapUsedMb: mb(mem.heapUsed),
      },
      http: this.metrics.snapshot(30),
      database: {
        pingMs,
        version: db.version,
        sizeMb: mb(Number(db.sizeBytes)),
        connections: db.connections,
        cacheHitPct: db.cacheHitPct === null ? null : Number(db.cacheHitPct),
        pool: {
          max: this.database.pool.options.max ?? null,
          total: this.database.pool.totalCount,
          idle: this.database.pool.idleCount,
          waiting: this.database.pool.waitingCount,
        },
      },
      users: people,
      security: {
        windowMinutes: sec.windowMinutes,
        loginSuccess: sec.counters.loginSuccess ?? 0,
        loginFailure: sec.counters.loginFailure ?? 0,
        accessDenied: sec.counters.accessDenied ?? 0,
        openAlerts: sec.openAlerts,
        auditChain: sec.auditChain,
        outbox: sec.outbox,
      },
    };
  }
}
