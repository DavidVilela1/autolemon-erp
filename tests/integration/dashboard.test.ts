/**
 * @file Administrator dashboard (ADR-0037): admin-only access, warehouse figures (stock value at
 * last cost, minimum-stock alerts, open work, flow of goods, catalogue readiness), tenant
 * isolation and the technical part. Real HTTP API + PostgreSQL.
 * @module tests/integration
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { node, ok, staff, startApp, tenant, type Tenant, type TestApp } from '../helpers/harness.js';

let t: TestApp;
let A: Tenant;
let B: Tenant;

beforeAll(async () => {
  t = await startApp();
  A = await tenant(t, 'DSH', ['W1', 'W2']);
  B = await tenant(t, 'DSHB', ['W1']);
  const wh = A.wh.W1!;
  const rec = await node(A.admin, wh, 'STAGING', 'DS-REC');
  const sku = ok(
    await A.admin.post('/api/wms/skus', {
      brand: 'Bosch',
      code: 'DS-1',
      description: 'Filtro',
      minStock: [{ warehouseId: wh, minQty: 10 }],
    }),
  ).id;
  ok(await A.admin.post('/api/wms/skus', { brand: 'Bosch', code: 'DS-2', description: 'Vela', marginPct: '25' }));
  const inb = ok(
    await A.admin.post(`/api/wms/w/${wh}/inbound`, { kind: 'EXPECTED', lines: [{ skuId: sku, qtyExpected: 5, unitCost: '10.5' }] }),
  ).id;
  ok(await A.admin.post(`/api/wms/w/${wh}/inbound/${inb}/release`));
  ok(await A.admin.post(`/api/wms/w/${wh}/inbound/${inb}/receive`, { stagingNodeId: rec, lines: [{ skuId: sku, qty: 5 }] }));
});
afterAll(async () => {
  await t?.close();
});

describe('Administrator dashboard', () => {
  it('is refused to staff, whatever their permissions', async () => {
    const clerk = await staff(t, A, A.wh.W1!, ['wms.view', 'wms.report', 'wms.receive']);
    expect((await clerk.get('/api/admin/dashboard')).status).toBe(403);
  });

  it('values stock at the last cost and flags articles under their minimum, per warehouse', async () => {
    const d = ok(await A.admin.get('/api/admin/dashboard'));
    expect(d.modules.map((m: { id: string }) => m.id)).toEqual(['wms', 'sales']);
    const [w1, w2] = d.wms.warehouses;
    // 5 units received at 10,50 € sit in the receiving dock (receipt still open): on hand, valued, not yet free.
    expect(w1).toMatchObject({ code: 'W1', articles: 1, units: '5.000', value: '52.50', withoutCost: 0, low: 0, out: 1 });
    expect(w1).toMatchObject({ inbound: 1, putaway: 1, outbound: 0, incomingTransfers: 0, returns: 0, countsToApprove: 0 });
    expect(w2).toMatchObject({ code: 'W2', articles: 0, units: '0', value: '0.00', low: 0, out: 0, putaway: 0 });
    expect(d.wms.flow).toHaveLength(14);
    expect(d.wms.flow.at(-1)).toMatchObject({ unitsIn: '5.000', unitsOut: '0' });
    expect(d.wms.throughput).toMatchObject({ receiptsClosed: 0, ordersDispatched: 0, avgOrderHours: null });
    expect(d.wms.catalogue).toMatchObject({ articles: 2, withoutCost: 1, withoutMargin: 1 });
  });

  it('shows another company only its own figures', async () => {
    const d = ok(await B.admin.get('/api/admin/dashboard'));
    expect(d.wms.warehouses).toHaveLength(1);
    expect(d.wms.warehouses[0]).toMatchObject({ articles: 0, value: '0.00', putaway: 0 });
    expect(d.wms.catalogue.articles).toBe(0);
    expect(d.wms.flow.every((x: { unitsIn: string }) => x.unitsIn === '0')).toBe(true);
  });

  it('reports the technical state: traffic, database, users and security', async () => {
    const { system } = ok(await A.admin.get('/api/admin/dashboard'));
    expect(system.http.requests).toBeGreaterThan(0);
    expect(system.http.series).toHaveLength(30);
    expect(system.database.pingMs).toBeGreaterThanOrEqual(0);
    expect(system.database.sizeMb).toBeGreaterThan(0);
    expect(system.users).toMatchObject({ admins: 1, invited: 0 });
    expect(system.users.sessions).toBeGreaterThanOrEqual(1);
    expect(system.security.loginSuccess).toBeGreaterThanOrEqual(1);
    expect(system.security.openAlerts).toEqual({ CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 });
  });
});
