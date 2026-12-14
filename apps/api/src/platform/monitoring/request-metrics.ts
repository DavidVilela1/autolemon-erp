/**
 * @file In-process HTTP request metrics for the administrator dashboard: per-minute request and
 * error counts, response-time percentiles and event-loop delay (ADR-0037).
 * @module platform/monitoring
 *
 * shortcut: numbers are per API process and reset on restart; with several instances or for
 * history/alerting, export to a real metrics stack (Prometheus/OpenTelemetry, gate O-05).
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';

/** Minutes kept in memory. */
export const METRICS_WINDOW_MINUTES = 60;
/** Response-time samples kept per minute (bounds memory under load; counts stay exact). */
const SAMPLES_PER_MINUTE = 2000;

interface Bucket {
  minute: number;
  requests: number;
  clientErrors: number;
  serverErrors: number;
  durations: number[];
}

/** Value at percentile `p` (0–100) of an ascending array; 0 when empty (nearest-rank). */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]!;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Collects request outcomes; one instance per process. */
export class RequestMetrics {
  private readonly buckets: Bucket[] = [];
  private readonly loop = monitorEventLoopDelay({ resolution: 20 });
  readonly startedAt = Date.now();

  constructor(private readonly now: () => number = Date.now) {
    this.loop.enable();
  }

  /** Records one finished request. */
  record(durationMs: number, statusCode: number): void {
    const minute = Math.floor(this.now() / 60_000);
    let b = this.buckets.at(-1);
    if (!b || b.minute !== minute) {
      b = { minute, requests: 0, clientErrors: 0, serverErrors: 0, durations: [] };
      this.buckets.push(b);
      while (this.buckets.length > 0 && this.buckets[0]!.minute <= minute - METRICS_WINDOW_MINUTES) this.buckets.shift();
    }
    b.requests++;
    if (statusCode >= 500) b.serverErrors++;
    else if (statusCode >= 400) b.clientErrors++;
    if (b.durations.length < SAMPLES_PER_MINUTE) b.durations.push(durationMs);
  }

  /**
   * Totals and percentiles over the last `minutes` complete-or-current minutes, plus a
   * per-minute series (oldest first, missing minutes as zeros).
   */
  snapshot(minutes = 15) {
    const current = Math.floor(this.now() / 60_000);
    const recent = this.buckets.filter((b) => b.minute > current - minutes);
    const durations = recent.flatMap((b) => b.durations).sort((a, b) => a - b);
    const requests = recent.reduce((s, b) => s + b.requests, 0);
    const series = Array.from({ length: minutes }, (_, i) => {
      const minute = current - minutes + 1 + i;
      const b = recent.find((x) => x.minute === minute);
      const d = [...(b?.durations ?? [])].sort((x, y) => x - y);
      return {
        at: new Date(minute * 60_000).toISOString(),
        requests: b?.requests ?? 0,
        serverErrors: b?.serverErrors ?? 0,
        p95Ms: round1(percentile(d, 95)),
      };
    });
    return {
      windowMinutes: minutes,
      requests,
      perMinute: round1(requests / minutes),
      clientErrors: recent.reduce((s, b) => s + b.clientErrors, 0),
      serverErrors: recent.reduce((s, b) => s + b.serverErrors, 0),
      p50Ms: round1(percentile(durations, 50)),
      p95Ms: round1(percentile(durations, 95)),
      p99Ms: round1(percentile(durations, 99)),
      eventLoopP99Ms: round1(this.loop.percentile(99) / 1e6),
      series,
    };
  }
}
