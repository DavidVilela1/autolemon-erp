/**
 * @file Sales after the sale (ADR-0042): vehicle on the order, customer returns of dispatched
 * goods (WMS return + credit due), personal-data export and erasure (step-up, audit, refusal
 * while credit is owed), search-history retention, and the dashboard Sales figures.
 * Real HTTP API + PostgreSQL.
 * @module tests/integration
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, node, ok, staff, startApp, tenant, type Tenant, type TestApp } from '../helpers/harness.js';

let t: TestApp;
let A: Tenant;
let w1: string;
let seller: Client;
let art: string;
let inspection: string;
let pack: string;

beforeAll(async () => {
  t = await startApp();
  A = await tenant(t, 'CARE', ['W1']);
  w1 = A.wh.W1!;
  const shelf = await node(A.admin, w1, 'LOCATION', 'CA-A', await node(A.admin, w1, 'ZONE', 'CA'));
  const rec = await node(A.admin, w1, 'STAGING', 'CA-REC');
  inspection = await node(A.admin, w1, 'INSPECTION', 'CA-INSP');
  pack = await node(A.admin, w1, 'DISPATCH', 'CA-EXP');
  art = ok(await A.admin.post('/api/wms/skus', { brand: 'Bosch', code: 'FLT-CARE', description: 'Filtro', marginPct: '25' })).id;
  const inb = ok(
    await A.admin.post(`/api/wms/w/${w1}/inbound`, { kind: 'EXPECTED', lines: [{ skuId: art, qtyExpected: 1, unitCost: '8' }] }),
  ).id;
  ok(await A.admin.post(`/api/wms/w/${w1}/inbound/${inb}/release`));
  ok(await A.admin.post(`/api/wms/w/${w1}/inbound/${inb}/receive`, { stagingNodeId: rec, lines: [{ skuId: art, qty: 1 }] }));
  ok(await A.admin.post(`/api/wms/w/${w1}/stock/opening`, { lines: [{ skuId: art, qty: 20, to: { nodeId: shelf } }] }));
  seller = await staff(t, A, w1, [
    'sales.view',
    'sales.manage',
    'wms.view',
    'wms.outbound.manage',
    'wms.pick',
    'wms.pack',
    'wms.dispatch',
    'wms.returns',
  ]);
});
afterAll(async () => {
  await t?.close();
});

/** Confirms an order and dispatches `qty` of its single line through the WMS. */
async function sellAndDispatch(customerId: string, qty: number, dispatch: number, vehicleId?: string) {
  const o = ok(
    await seller.post(`/api/sales/w/${w1}/orders`, { customerId, lines: [{ skuId: art, qty }], ...(vehicleId ? { vehicleId } : {}) }),
  );
  ok(await seller.post(`/api/sales/w/${w1}/orders/${o.id}/confirm`));
  const doc = ok(await seller.get(`/api/sales/w/${w1}/orders/${o.id}`));
  const out = ok(await seller.get(`/api/wms/w/${w1}/outbound/${doc.outboundId}`));
  for (const r of out.pickList) {
    ok(
      await seller.post(`/api/wms/w/${w1}/outbound/${doc.outboundId}/pick`, {
        reservationId: r.reservationId,
        qty: dispatch,
        barcode: 'FLT-CARE',
        packingNodeId: pack,
      }),
    );
  }
  const p = ok(
    await seller.post(`/api/wms/w/${w1}/outbound/${doc.outboundId}/packages`, { code: `VOL-${o.number}`, nodeId: pack }),
  ).packageId;
  ok(
    await seller.post(`/api/wms/w/${w1}/outbound/${doc.outboundId}/pack`, {
      packageId: p,
      lineId: out.lines[0].id,
      qty: dispatch,
      barcode: 'FLT-CARE',
    }),
  );
  ok(await seller.post(`/api/wms/w/${w1}/outbound/${doc.outboundId}/dispatch`, { packageIds: [p] }));
  return o as { id: string; number: string };
}

describe('Orders for a vehicle and customer returns', () => {
  it('keeps the vehicle on the order, finds orders by plate, and returns dispatched goods as credit due', async () => {
    const c = ok(await seller.post('/api/sales/customers', { kind: 'PRIVATE', name: 'Maria Teste', taxId: '123456789' }));
    const v = ok(await seller.post('/api/sales/vehicles', { plate: '12-AB-34', make: 'Renault', model: 'Clio', year: 2004 }));
    const o = await sellAndDispatch(c.id, 3, 2, v.id);
    const doc = ok(await seller.get(`/api/sales/w/${w1}/orders/${o.id}`));
    expect(doc.vehicle).toMatchObject({ plate: '12-AB-34', make: 'Renault' });
    expect(ok(await seller.get(`/api/sales/w/${w1}/orders?q=12ab34`)).map((r: { id: string }) => r.id)).toEqual([o.id]);
    expect(
      (await seller.post(`/api/sales/w/${w1}/orders`, { customerId: c.id, vehicleId: c.id, lines: [{ skuId: art, qty: 1 }] })).status,
    ).toBe(404);

    // Line total with IVA: 3 × 10,00 € (cost 8 + 25 %) = 30,00 + 6,90 IVA = 36,90 → 12,30 per unit.
    const body = (qty: number) => ({ inspectionNodeId: inspection, lines: [{ lineNo: 1, qty }] });
    expect((await seller.post(`/api/sales/w/${w1}/orders/${o.id}/returns`, body(3))).status).toBe(400); // only 2 dispatched
    expect((await seller.post(`/api/sales/w/${w1}/orders/${o.id}/returns`, { ...body(1), lines: [{ lineNo: 9, qty: 1 }] })).status).toBe(
      400,
    );
    const r1 = ok(await seller.post(`/api/sales/w/${w1}/orders/${o.id}/returns`, { ...body(1), note: 'Peça errada' }));
    expect(r1).toMatchObject({ creditDue: '12.30' });
    expect(r1.number).toMatch(/^DVC-W1-\d{6}$/);
    ok(await seller.post(`/api/sales/w/${w1}/orders/${o.id}/returns`, body(1)));
    expect((await seller.post(`/api/sales/w/${w1}/orders/${o.id}/returns`, body(1))).status).toBe(400); // both dispatched units back
    const list = ok(await seller.get(`/api/sales/w/${w1}/orders/${o.id}/returns`));
    expect(list.map((r: { creditDue: string; wmsStatus: string }) => [r.creditDue, r.wmsStatus])).toEqual([
      ['12.30', 'INSPECTION'],
      ['12.30', 'INSPECTION'],
    ]);
    // The units are in the WMS inspection area, under the order number.
    const wmsReturns = ok(await seller.get(`/api/wms/w/${w1}/returns`)) as Array<{ externalRef: string }>;
    expect(wmsReturns.filter((r) => r.externalRef === o.number)).toHaveLength(2);
    expect(ok(await seller.get(`/api/sales/customers/${c.id}`)).returnsCreditDue).toBe('24.60');
    // A draft cannot take returns.
    const draft = ok(await seller.post(`/api/sales/w/${w1}/orders`, { customerId: c.id, lines: [{ skuId: art, qty: 1 }] }));
    expect((await seller.post(`/api/sales/w/${w1}/orders/${draft.id}/returns`, body(1))).status).toBe(409);
  });
});

describe('Personal data (RGPD)', () => {
  it('exports and erases only for administrators with a recent step-up; refuses while credit is owed', async () => {
    const c = ok(
      await seller.post('/api/sales/customers', {
        kind: 'PRIVATE',
        name: 'João Apagar',
        taxId: '501964843',
        contact: { phone: '912345678' },
      }),
    );
    ok(await seller.post(`/api/sales/customers/${c.id}/visits`, { visitedOn: '2026-12-01', note: 'Visitou a loja' }));
    const v = ok(await seller.post('/api/sales/vehicles', { plate: 'AA-11-BB', make: 'Fiat' }));
    ok(await seller.post('/api/sales/vehicles/identify', { query: 'AA-11-BB', customerId: c.id }));
    const o = await sellAndDispatch(c.id, 1, 1, v.id);

    expect((await seller.get(`/api/sales/customers/${c.id}/export`)).status).toBe(403);
    const noStep = await A.admin.get(`/api/sales/customers/${c.id}/export`);
    expect(noStep.body.error.code).toBe('STEP_UP_REQUIRED');
    await A.admin.stepUp();
    const data = ok(await A.admin.get(`/api/sales/customers/${c.id}/export`));
    expect(data.customer).toMatchObject({ name: 'João Apagar', taxId: '501964843', contact: { phone: '912345678' } });
    expect(data.visits).toHaveLength(1);
    expect(data.orders).toMatchObject([{ number: o.number, plate: 'AA-11-BB' }]);
    expect(data.vehicleSearches).toMatchObject([{ query: 'AA-11-BB', make: 'Fiat' }]);

    // A returned unit is credit owed to the customer: erasure is refused.
    ok(await seller.post(`/api/sales/w/${w1}/orders/${o.id}/returns`, { inspectionNodeId: inspection, lines: [{ lineNo: 1, qty: 1 }] }));
    expect((await A.admin.post(`/api/sales/customers/${c.id}/erase`)).body.error.code).toBe('CUSTOMER_HAS_OPEN_ITEMS');

    const c2 = ok(
      await seller.post('/api/sales/customers', {
        kind: 'PRIVATE',
        name: 'Ana Apagar',
        taxId: '299999998',
        contact: { email: 'ana@example.test' },
      }),
    );
    ok(await seller.post(`/api/sales/customers/${c2.id}/visits`, { visitedOn: '2026-12-02', note: 'Telefonou' }));
    ok(await seller.post('/api/sales/vehicles/identify', { query: 'AA-11-BB', customerId: c2.id }));
    await sellAndDispatch(c2.id, 1, 1, v.id);
    expect((await seller.post(`/api/sales/customers/${c2.id}/erase`)).status).toBe(403);
    const erased = ok(await A.admin.post(`/api/sales/customers/${c2.id}/erase`));
    expect(erased).toMatchObject({ visits: 1, searches: 1 });
    const after = ok(await A.admin.get(`/api/sales/customers/${c2.id}`));
    expect(after).toMatchObject({ name: `Cliente apagado ${c2.number}`, taxId: null, note: null, active: false });
    expect(after.erasedAt).not.toBeNull();
    expect(after.contact).toEqual({});
    expect(after.spentByYear).toHaveLength(1); // the orders stay, anonymised
    expect((await A.admin.post(`/api/sales/customers/${c2.id}/erase`)).status).toBe(409);
    const exported = ok(await A.admin.get(`/api/sales/customers/${c2.id}/export`));
    expect([exported.visits, exported.vehicleSearches, exported.orders[0].plate]).toEqual([[], [], null]);
    const audit = await t.owner.query(
      "SELECT action FROM security_audit_log WHERE company_id = $1 AND action LIKE 'sales.customer.%' ORDER BY id",
      [A.companyId],
    );
    expect(audit.rows.map((r: { action: string }) => r.action)).toEqual([
      'sales.customer.export',
      'sales.customer.erase',
      'sales.customer.export',
    ]);
  });

  it('deletes vehicle searches older than the company chooses, through the retention job', async () => {
    const before = ok(await A.admin.get('/api/sales/vehicle-searches')).length;
    expect(before).toBeGreaterThan(0);
    expect(
      (await A.admin.put('/api/sales/settings', { coreSupplierReturns: false, corePartialCredit: false, vehicleSearchDays: 10 })).status,
    ).toBe(400);
    ok(await A.admin.put('/api/sales/settings', { coreSupplierReturns: false, corePartialCredit: false, vehicleSearchDays: 30 }));
    // Omitting the field keeps it.
    ok(await A.admin.put('/api/sales/settings', { coreSupplierReturns: true, corePartialCredit: false }));
    expect(ok(await A.admin.get('/api/sales/settings'))).toMatchObject({ vehicleSearchDays: 30, coreSupplierReturns: true });
    await t.owner.query("UPDATE vehicle_searches SET created_at = now() - interval '31 days' WHERE company_id = $1", [A.companyId]);
    const purge = await t.services.retention.runOnce();
    expect(purge.modules.vehicleSearches).toBe(before);
    expect(ok(await A.admin.get('/api/sales/vehicle-searches'))).toEqual([]);
  });
});

describe('Dashboard', () => {
  it('shows Sales figures to administrators', async () => {
    const d = ok(await A.admin.get('/api/admin/dashboard'));
    expect(d.sales.byMonth).toHaveLength(6);
    expect(d.sales.thisMonth.orders).toBeGreaterThanOrEqual(3);
    expect(Number(d.sales.credit.returnsCreditDue)).toBeCloseTo(24.6 + 10 * 1.23, 2);
    expect(d.sales.topCustomers[0]).toHaveProperty('total');
  });
});
