/**
 * @file Costs and prices (ADR-0035): suppliers, unit cost captured on receipt lines, last cost and
 * last supplier from the most recent receipt, markup margin per article, IVA 23 %, rounding, and
 * the administrator-only rule for costs, margins and prices. Real HTTP API + PostgreSQL.
 * @module tests/integration
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, node, ok, staff, startApp, tenant, type Tenant, type TestApp } from '../helpers/harness.js';

let t: TestApp;
let A: Tenant;
let B: Tenant;
let wh: string;
let rec: string;
let clerk: Client; // staff: manages inbound and articles, receives
let supA: string;
let supB: string;

const w = (path: string) => `/api/wms/w/${wh}${path}`;
const article = async (c: Client, id: string) => ok(await c.get(`/api/wms/skus/${id}`));
/** Creates, releases and receives an expected delivery; returns the inbound id. */
async function deliver(c: Client, skuId: string, qty: number, extra: { supplierId?: string; unitCost?: string } = {}) {
  const { unitCost, ...head } = extra;
  const id = ok(
    await c.post(w('/inbound'), { kind: 'EXPECTED', ...head, lines: [{ skuId, qtyExpected: qty, ...(unitCost ? { unitCost } : {}) }] }),
  ).id as string;
  ok(await c.post(w(`/inbound/${id}/release`)));
  ok(await c.post(w(`/inbound/${id}/receive`), { stagingNodeId: rec, lines: [{ skuId, qty }] }));
  return id;
}

beforeAll(async () => {
  t = await startApp();
  A = await tenant(t, 'PRC', ['W1']);
  B = await tenant(t, 'PRCB', ['W1']);
  wh = A.wh.W1!;
  rec = await node(A.admin, wh, 'STAGING', 'PR-REC');
  clerk = await staff(t, A, wh, ['wms.view', 'wms.receive', 'wms.inbound.manage', 'wms.sku.manage']);
  supA = ok(await clerk.post('/api/wms/suppliers', { name: 'Auto Peças Norte, Lda.' })).id;
  supB = ok(await A.admin.post('/api/wms/suppliers', { name: 'Distribuidora Sul' })).id;
});
afterAll(async () => {
  await t?.close();
});

describe('Suppliers', () => {
  it('are listed by name, unique ignoring case and spaces, and private to the company', async () => {
    expect((await A.admin.post('/api/wms/suppliers', { name: '  auto peças   norte, lda. ' })).status).toBe(409);
    expect(ok(await clerk.get('/api/wms/suppliers')).map((s: { name: string }) => s.name)).toEqual([
      'Auto Peças Norte, Lda.',
      'Distribuidora Sul',
    ]);
    expect(ok(await B.admin.get('/api/wms/suppliers'))).toEqual([]);
    const viewer = await staff(t, A, wh, ['wms.view']);
    expect((await viewer.post('/api/wms/suppliers', { name: 'X' })).status).toBe(403);
  });
});

describe('Last cost, last supplier and prices', () => {
  it('computes markup prices with IVA from the latest costed receipt; the latest supplier from the latest receipt', async () => {
    const id = ok(await A.admin.post('/api/wms/skus', { brand: 'Bosch', code: 'PR-1', description: 'Disco', marginPct: '30' })).id;
    // Before any receipt: margin but no cost, so no price.
    expect(await article(A.admin, id)).toMatchObject({ marginPct: '30.00', lastCost: null, salePrice: null, lastSupplier: null });

    await deliver(A.admin, id, 2, { supplierId: supA, unitCost: '10' });
    expect(await article(A.admin, id)).toMatchObject({
      lastCost: '10.0000',
      lastCostWithVat: '12.3000',
      salePrice: '13.00',
      salePriceWithVat: '15.99',
      lastSupplier: 'Auto Peças Norte, Lda.',
    });

    // A later delivery without a cost changes the supplier but keeps the last known cost.
    const second = await deliver(clerk, id, 1, { supplierId: supB });
    expect(await article(A.admin, id)).toMatchObject({ lastCost: '10.0000', lastSupplier: 'Distribuidora Sul' });

    // The invoice arrives: the administrator adds the cost to the received line.
    const doc = ok(await A.admin.get(w(`/inbound/${second}`)));
    expect(doc.supplier).toBe('Distribuidora Sul');
    ok(await A.admin.put(w(`/inbound/${second}/costs`), { lines: [{ lineId: doc.lines[0].id, unitCost: '12,00' }] }));
    expect(await article(A.admin, id)).toMatchObject({ lastCost: '12.0000', salePrice: '15.60', salePriceWithVat: '19.19' });

    // Margin change applies immediately; clearing it removes the price.
    ok(await A.admin.put(`/api/wms/skus/${id}`, { marginPct: '0' }));
    expect(await article(A.admin, id)).toMatchObject({ salePrice: '12.00', salePriceWithVat: '14.76' });
    ok(await A.admin.put(`/api/wms/skus/${id}`, { marginPct: null }));
    expect(await article(A.admin, id)).toMatchObject({ marginPct: null, salePrice: null, salePriceWithVat: null, lastCost: '12.0000' });
  });

  it('rounds the net price to cents before applying IVA', async () => {
    const id = ok(await A.admin.post('/api/wms/skus', { brand: 'Febi', code: 'PR-2', description: 'Anilha', marginPct: '33.33' })).id;
    await deliver(A.admin, id, 100, { unitCost: '0.3333' });
    // 0.3333 × 1.3333 = 0.44439 → 0.44; 0.44 × 1.23 = 0.5412 → 0.54
    expect(await article(A.admin, id)).toMatchObject({ salePrice: '0.44', salePriceWithVat: '0.54', lastSupplier: null });
  });
});

describe('Administrator-only costs, margins and prices', () => {
  it('staff never see or set them, but see the last supplier', async () => {
    const id = ok(await A.admin.post('/api/wms/skus', { brand: 'Ate', code: 'PR-3', description: 'Pastilha', marginPct: '25' })).id;
    const inb = await deliver(A.admin, id, 1, { supplierId: supA, unitCost: '8' });

    const seen = await article(clerk, id);
    expect(seen.lastSupplier).toBe('Auto Peças Norte, Lda.');
    for (const k of ['marginPct', 'lastCost', 'lastCostWithVat', 'salePrice', 'salePriceWithVat']) expect(seen).not.toHaveProperty(k);
    const listed = ok(await clerk.get('/api/wms/skus?q=PR-3'))[0];
    expect(listed).not.toHaveProperty('lastCost');
    expect(ok(await clerk.get(w(`/inbound/${inb}`))).lines[0]).not.toHaveProperty('unitCost');
    expect(ok(await A.admin.get(w(`/inbound/${inb}`))).lines[0].unitCost).toBe('8.0000');

    const forbidden = [
      await clerk.post('/api/wms/skus', { brand: 'Ate', code: 'PR-4', description: 'x', marginPct: '10' }),
      await clerk.put(`/api/wms/skus/${id}`, { marginPct: '10' }),
      await clerk.post(w('/inbound'), { kind: 'EXPECTED', lines: [{ skuId: id, qtyExpected: 1, unitCost: '1' }] }),
      await clerk.put(w(`/inbound/${inb}/costs`), { lines: [] }),
    ];
    expect(forbidden.map((r) => r.status)).toEqual([403, 403, 403, 403]);
    // Staff can still create articles and deliveries without prices.
    ok(await clerk.post('/api/wms/skus', { brand: 'Ate', code: 'PR-5', description: 'x' }));
  });

  it('refuses costs on a cancelled document and another company supplier', async () => {
    const id = ok(await A.admin.post('/api/wms/skus', { brand: 'Ate', code: 'PR-6', description: 'x' })).id;
    const draft = ok(await A.admin.post(w('/inbound'), { kind: 'EXPECTED', lines: [{ skuId: id, qtyExpected: 1 }] })).id;
    ok(await A.admin.post(w(`/inbound/${draft}/cancel`)));
    expect((await A.admin.put(w(`/inbound/${draft}/costs`), { supplierId: supA })).status).toBe(409);
    const bWh = B.wh.W1!;
    const bSku = ok(await B.admin.post('/api/wms/skus', { brand: 'X', code: 'PR-B', description: 'x' })).id;
    const r = await B.admin.post(`/api/wms/w/${bWh}/inbound`, {
      kind: 'EXPECTED',
      supplierId: supA,
      lines: [{ skuId: bSku, qtyExpected: 1 }],
    });
    expect(r.status).toBe(404);
  });
});
