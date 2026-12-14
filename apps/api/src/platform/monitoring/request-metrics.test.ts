/**
 * @file Unit tests for the in-process request metrics (dashboard, ADR-0037).
 * @module platform/monitoring
 */
import { describe, expect, it } from 'vitest';
import { METRICS_WINDOW_MINUTES, percentile, RequestMetrics } from './request-metrics.js';

describe('percentile', () => {
  it('uses the nearest rank and is 0 for no samples', () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 50)).toBe(50);
    expect(percentile(xs, 95)).toBe(95);
    expect(percentile(xs, 100)).toBe(100);
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([], 95)).toBe(0);
  });
});

describe('RequestMetrics', () => {
  it('counts requests and errors per minute and fills missing minutes with zeros', () => {
    let now = Date.UTC(2026, 11, 14, 10, 0, 30);
    const m = new RequestMetrics(() => now);
    m.record(10, 200);
    m.record(30, 404);
    now += 2 * 60_000; // two minutes later; the minute in between had no traffic
    m.record(20, 503);
    const s = m.snapshot(5);
    expect(s).toMatchObject({ requests: 3, clientErrors: 1, serverErrors: 1, perMinute: 0.6, p50Ms: 20, p95Ms: 30 });
    expect(s.series.map((x) => x.requests)).toEqual([0, 0, 2, 0, 1]);
    expect(s.series.at(-1)).toMatchObject({ at: '2026-12-14T10:02:00.000Z', serverErrors: 1, p95Ms: 20 });
  });

  it('forgets minutes older than the window', () => {
    let now = 0;
    const m = new RequestMetrics(() => now);
    m.record(5, 200);
    now += (METRICS_WINDOW_MINUTES + 1) * 60_000;
    m.record(5, 200);
    expect(m.snapshot(METRICS_WINDOW_MINUTES).requests).toBe(1);
  });
});
