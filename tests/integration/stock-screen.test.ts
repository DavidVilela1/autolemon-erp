/**
 * @file Stock screen and product window (ADR-0036): article search with free stock and
 * availability from the warehouse minimum, availability filters, product-window totals, last
 * entry, per-warehouse totals for staff of another warehouse (aggregates only), equivalents'
 * stock, and warehouse/tenant isolation. Real HTTP API + PostgreSQL.
 * @module tests/integration
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, node, ok, staff, startApp, tenant, type Tenant, type TestApp } from '../helpers/harness.js';

let t: TestApp;
let A: Tenant;
let B: Tenant;
let w1: string;
let w2: string;
let clerk: Client; // staff of W1
const id: Record<string, string> = {};

const list = async (c: Client, wh: string, query = '') =>
  (ok(await c.get(`/api/wms/w/${wh}/stock/articles?${query}`)) as Array<{ code: string; available: string; availability: string }>).map(
    (r) => `${r.code}:${Number(r.available)}:${r.availability}`,
  );

beforeAll(async () => {
  t = await startApp();
  A = await tenant(t, 'STS', ['W1', 'W2']);
  B = await tenant(t, 'STSB', ['W1']);
  [w1, w2] = [A.wh.W1!, A.wh.W2!];
  const shelf1 = await node(A.admin, w1, 'LOCATION', 'S1-A', await node(A.admin, w1, 'ZONE', 'S1'));
  const shelf2 = await node(A.admin, w2, 'LOCATION', 'S2-A', await node(A.admin, w2, 'ZONE', 'S2'));
  const art = async (code: string, extra: Record<string, unknown> = {}) =>
    (id[code] = ok(await A.admin.post('/api/wms/skus', { brand: 'Marca', code, description: `Artigo ${code}`, ...extra })).id);
  await art('SS-LOW', { minStock: [{ warehouseId: w1, minQty: 5 }] });
  await art('SS-OK', { minStock: [{ warehouseId: w1, minQty: 2 }] });
  await art('SS-NONE');
  await art('SS-EQ');
  ok(await A.admin.post(`/api/wms/skus/${id['SS-LOW']}/equivalences`, { brand: 'Marca', reference: 'SS-EQ' }));
  ok(await A.admin.post(`/api/wms/skus/${id['SS-LOW']}/equivalences`, { brand: 'Original', reference: 'OE-SS' }));
  const opening = (wh: string, shelf: string, lines: Array<[string, number]>) =>
    A.admin.post(`/api/wms/w/${wh}/stock/opening`, { lines: lines.map(([c, qty]) => ({ skuId: id[c], qty, to: { nodeId: shelf } })) });
  ok(
    await opening(w1, shelf1, [
      ['SS-LOW', 3],
      ['SS-OK', 10],
      ['SS-EQ', 4],
    ]),
  );
  ok(await opening(w2, shelf2, [['SS-LOW', 7]]));
  clerk = await staff(t, A, w1, ['wms.view']);
});
afterAll(async () => {
  await t?.close();
});

describe('Stock screen list', () => {
  it('shows every matching article with free stock here and availability from the minimum', async () => {
    expect(await list(clerk, w1, 'q=SS-')).toEqual([
      'SS-EQ:4:EM_STOCK',
      'SS-LOW:3:STOCK_BAIXO',
      'SS-NONE:0:SEM_STOCK',
      'SS-OK:10:EM_STOCK',
    ]);
    expect(await list(A.admin, w2, 'q=SS-')).toEqual([
      'SS-EQ:0:SEM_STOCK',
      'SS-LOW:7:EM_STOCK',
      'SS-NONE:0:SEM_STOCK',
      'SS-OK:0:SEM_STOCK',
    ]);
  });

  it('filters by availability and finds an article by an equivalent reference', async () => {
    expect(await list(clerk, w1, 'q=SS-&availability=STOCK_BAIXO')).toEqual(['SS-LOW:3:STOCK_BAIXO']);
    expect(await list(clerk, w1, 'q=SS-&availability=SEM_STOCK')).toEqual(['SS-NONE:0:SEM_STOCK']);
    expect(await list(clerk, w1, 'q=SS-&availability=COM_STOCK')).toEqual([
      'SS-EQ:4:EM_STOCK',
      'SS-LOW:3:STOCK_BAIXO',
      'SS-OK:10:EM_STOCK',
    ]);
    // OE-SS is in the group of SS-LOW and SS-EQ: both are found.
    expect(await list(clerk, w1, 'q=oess')).toEqual(['SS-EQ:4:EM_STOCK', 'SS-LOW:3:STOCK_BAIXO']);
    expect((await clerk.get(`/api/wms/w/${w1}/stock/articles?availability=MUITO`)).status).toBe(400);
  });
});

describe('Product window', () => {
  it('gives totals, last entry, every warehouse total and equivalents stock', async () => {
    const w = ok(await clerk.get(`/api/wms/w/${w1}/stock/articles/${id['SS-LOW']}`));
    expect(w).toMatchObject({ onHand: '3.000', minQty: '5.000', availability: 'STOCK_BAIXO', lastExit: null });
    expect(Number(w.available)).toBe(3);
    expect(w.lastEntry).toMatchObject({ type: 'OPENING', qty: '3.000' });
    // Staff of W1 see the other warehouse's totals (aggregates only).
    expect(w.warehouses.map((x: { code: string; onHand: string }) => `${x.code}:${Number(x.onHand)}`)).toEqual(['W1:3', 'W2:7']);
    expect(w.equivalents).toEqual([{ skuId: id['SS-EQ'], available: '4.000' }]);
  });

  it('stays inside the caller warehouse and company', async () => {
    expect((await clerk.get(`/api/wms/w/${w2}/stock/articles/${id['SS-LOW']}`)).status).toBe(404);
    expect((await clerk.get(`/api/wms/w/${w2}/stock/articles?q=SS`)).status).toBe(404);
    expect((await B.admin.get(`/api/wms/w/${B.wh.W1!}/stock/articles/${id['SS-LOW']}`)).status).toBe(404);
    expect(await list(B.admin, B.wh.W1!, 'q=SS-')).toEqual([]);
  });
});
