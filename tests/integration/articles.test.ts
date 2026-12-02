/**
 * @file Article model (ADR-0034): Brand + Reference identity ignoring case/spaces/separators,
 * Reference 2 uniqueness, normalised search over all references and equivalents, brand and
 * family filters, two-level families, minimum stock per warehouse, transitive equivalences,
 * scan resolution and tenant isolation. Real HTTP API + PostgreSQL.
 * @module tests/integration
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, node, ok, staff, startApp, tenant, type Tenant, type TestApp } from '../helpers/harness.js';

let t: TestApp;
let A: Tenant;
let B: Tenant;
let pads: string; // sub-family of "Travagem"
let brakes: string;

const create = (c: Client, body: Record<string, unknown>) => c.post('/api/wms/skus', { description: 'Peça', ...body });
const codes = async (c: Client, query: string) =>
  (ok(await c.get(`/api/wms/skus?${query}`)) as Array<{ code: string; brand: string }>).map((s) => `${s.brand}:${s.code}`);

beforeAll(async () => {
  t = await startApp();
  A = await tenant(t, 'ART', ['W1', 'W2']);
  B = await tenant(t, 'ARTB', ['W1']);
  brakes = ok(await A.admin.post('/api/wms/families', { name: 'Travagem' })).id;
  pads = ok(await A.admin.post('/api/wms/families', { name: 'Pastilhas', parentId: brakes })).id;
});
afterAll(async () => {
  await t?.close();
});

describe('Identity: Brand + Reference', () => {
  it('requires a brand and rejects the same brand + reference written differently', async () => {
    expect((await A.admin.post('/api/wms/skus', { code: 'NOBRAND-1', description: 'x' })).status).toBe(400);
    ok(await create(A.admin, { brand: 'Bosch', code: '0 986 494 123', familyId: pads, weightKg: '1,25', tecdocRef: 'TD-555' }));
    for (const [brand, code] of [
      ['BOSCH', '0986494123'],
      [' bosch ', '0-986-494-123'],
      ['Bosch', '0.986.494.123'],
    ]) {
      const r = await create(A.admin, { brand, code });
      expect(r.status, `${brand}/${code}`).toBe(409);
      expect(r.body.error.message).toContain('marca');
    }
    // Same reference, other brand: a different article.
    ok(await create(A.admin, { brand: 'Valeo', code: '0986494123' }));
    // The same pair in another tenant is independent.
    ok(await create(B.admin, { brand: 'Bosch', code: '0986494123' }));
  });

  it('keeps Reference 2 unique and stores the weight', async () => {
    ok(await create(A.admin, { brand: 'Ate', code: 'ATE-1', ref2: 'AL 0001' }));
    const dup = await create(A.admin, { brand: 'Ate', code: 'ATE-2', ref2: 'al0001' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toContain('Referência 2');
    const [bosch] = ok(await A.admin.get('/api/wms/skus?q=0986494123&brand=bosch'));
    expect(bosch).toMatchObject({
      code: '0 986 494 123',
      brand: 'Bosch',
      weightKg: '1.250',
      familyName: 'Pastilhas',
      parentFamilyName: 'Travagem',
    });
  });

  it('rejects an edit that would duplicate another article', async () => {
    const [valeo] = ok(await A.admin.get('/api/wms/skus?q=0986494123&brand=VALEO'));
    const r = await A.admin.put(`/api/wms/skus/${valeo.id}`, { brand: 'bosch' });
    expect(r.status).toBe(409);
    ok(await A.admin.put(`/api/wms/skus/${valeo.id}`, { description: 'Pastilhas Valeo', weightKg: null, ref2: 'VAL 9' }));
    expect(ok(await A.admin.get(`/api/wms/skus/${valeo.id}`))).toMatchObject({
      description: 'Pastilhas Valeo',
      ref2: 'VAL 9',
      weightKg: null,
    });
    expect((await A.admin.put(`/api/wms/skus/${valeo.id}`, {})).status).toBe(400);
  });
});

describe('Search', () => {
  it('matches references ignoring spaces, separators and case, and orders exact matches first', async () => {
    expect(await codes(A.admin, 'q=0986494123')).toEqual(['Bosch:0 986 494 123', 'Valeo:0986494123']);
    expect(await codes(A.admin, 'q=986-494')).toEqual(['Bosch:0 986 494 123', 'Valeo:0986494123']);
    expect(await codes(A.admin, 'q=al.0001')).toEqual(['Ate:ATE-1']); // Reference 2
    expect(await codes(A.admin, 'q=td555')).toEqual(['Bosch:0 986 494 123']); // TecDoc reference
    expect(await codes(A.admin, 'q=pastilhas%20valeo')).toEqual(['Valeo:0986494123']); // description
  });

  it('filters by brand and by family including its sub-families', async () => {
    expect(await codes(A.admin, 'brand=valeo')).toEqual(['Valeo:0986494123']);
    expect(await codes(A.admin, `familyId=${brakes}`)).toEqual(['Bosch:0 986 494 123']);
    expect(await codes(A.admin, `familyId=${pads}`)).toEqual(['Bosch:0 986 494 123']);
    expect(ok(await A.admin.get('/api/wms/brands')).map((b: { brand: string }) => b.brand)).toEqual(['Ate', 'Bosch', 'Valeo']);
  });
});

describe('Families', () => {
  it('allows two levels, unique names per level, rename, and removal only when unused', async () => {
    const deep = await A.admin.post('/api/wms/families', { name: 'Fundo', parentId: pads });
    expect(deep.status).toBe(409);
    expect(deep.body.error.code).toBe('FAMILY_DEPTH');
    expect((await A.admin.post('/api/wms/families', { name: ' travagem ' })).status).toBe(409);
    ok(await A.admin.post('/api/wms/families', { name: 'Pastilhas' })); // same name, other level
    expect((await A.admin.post(`/api/wms/families/${brakes}/remove`)).body.error.code).toBe('FAMILY_IN_USE');
    expect((await A.admin.post(`/api/wms/families/${pads}/remove`)).body.error.code).toBe('FAMILY_IN_USE');
    const spare = ok(await A.admin.post('/api/wms/families', { name: 'Discos', parentId: brakes })).id;
    ok(await A.admin.put(`/api/wms/families/${spare}`, { name: 'Discos de travão' }));
    ok(await A.admin.post(`/api/wms/families/${spare}/remove`));
    const list = ok(await A.admin.get('/api/wms/families')) as Array<{ name: string; parentId: string | null; articles: number }>;
    expect(list.map((f) => f.name)).toEqual(['Pastilhas', 'Travagem', 'Pastilhas']);
    expect(list.find((f) => f.parentId === brakes)!.articles).toBe(1);
    expect(ok(await B.admin.get('/api/wms/families'))).toEqual([]);
    const viewer = await staff(t, A, A.wh.W1!, ['wms.view']);
    expect(ok(await viewer.get('/api/wms/families')).length).toBe(3);
    for (const [url, body] of [
      ['/api/wms/families', { name: 'Nope' }],
      [
        `/api/wms/skus/${(ok(await viewer.get('/api/wms/skus?q=ate-1')) as Array<{ id: string }>)[0]!.id}/equivalences`,
        { brand: 'X', reference: 'Y' },
      ],
    ] as const) {
      expect((await viewer.post(url, body)).status, url).toBe(403);
    }
    expect((await B.admin.put(`/api/wms/families/${pads}`, { name: 'x' })).status).toBe(404);
  });
});

describe('Minimum stock per warehouse', () => {
  it('sets and clears per warehouse; staff only for their own warehouse', async () => {
    const id = ok(await create(A.admin, { brand: 'Min', code: 'MIN-1', minStock: [{ warehouseId: A.wh.W1!, minQty: 4 }] })).id;
    ok(await A.admin.put(`/api/wms/skus/${id}/min-stock`, { warehouseId: A.wh.W2!, minQty: '2.5' }));
    expect(ok(await A.admin.get(`/api/wms/skus/${id}`)).minStock).toEqual([
      ...[
        { warehouseId: A.wh.W1!, minQty: '4.000' },
        { warehouseId: A.wh.W2!, minQty: '2.500' },
      ].sort((x, y) => x.warehouseId.localeCompare(y.warehouseId)),
    ]);
    ok(await A.admin.put(`/api/wms/skus/${id}/min-stock`, { warehouseId: A.wh.W2!, minQty: null }));
    const w1 = await staff(t, A, A.wh.W1!, ['wms.view', 'wms.sku.manage']);
    expect((await w1.put(`/api/wms/skus/${id}/min-stock`, { warehouseId: A.wh.W2!, minQty: 1 })).status).toBe(404);
    ok(await w1.put(`/api/wms/skus/${id}/min-stock`, { warehouseId: A.wh.W1!, minQty: 6 }));
    // Staff see only their own warehouse's minimum.
    expect(ok(await w1.get(`/api/wms/skus/${id}`)).minStock).toEqual([{ warehouseId: A.wh.W1!, minQty: '6.000' }]);
    expect((await B.admin.put(`/api/wms/skus/${id}/min-stock`, { warehouseId: B.wh.W1!, minQty: 1 })).status).toBe(404);
  });
});

describe('Equivalences', () => {
  it('are transitive, include references not in stock, follow searches, and can be removed', async () => {
    const a = ok(await create(A.admin, { brand: 'Febi', code: 'FE-100' })).id;
    const b = ok(await create(A.admin, { brand: 'Meyle', code: 'ME 200' })).id;
    ok(await A.admin.post(`/api/wms/skus/${a}/equivalences`, { brand: 'Original', reference: 'OE-1' }));
    ok(await A.admin.post(`/api/wms/skus/${b}/equivalences`, { brand: 'Febi', reference: 'fe100' })); // links into a's group
    ok(await A.admin.post(`/api/wms/skus/${b}/equivalences`, { brand: 'febi', reference: 'FE 100' })); // idempotent
    const eqA = ok(await A.admin.get(`/api/wms/skus/${a}`)).equivalences as Array<{
      id: string;
      brand: string;
      reference: string;
      skuId: string | null;
    }>;
    expect(eqA.map((e) => `${e.brand}:${e.reference}:${e.skuId ? 'stock' : '-'}`)).toEqual(['Meyle:ME 200:stock', 'Original:OE-1:-']);
    // Typing the non-stocked original reference finds both stocked equivalents.
    expect(await codes(A.admin, 'q=oe1')).toEqual(['Febi:FE-100', 'Meyle:ME 200']);
    // Merging two existing groups.
    const c = ok(await create(A.admin, { brand: 'Trw', code: 'TR-3' })).id;
    ok(await A.admin.post(`/api/wms/skus/${c}/equivalences`, { brand: 'Other', reference: 'X-9' }));
    ok(await A.admin.post(`/api/wms/skus/${c}/equivalences`, { brand: 'Original', reference: 'OE-1' }));
    expect((ok(await A.admin.get(`/api/wms/skus/${b}`)).equivalences as unknown[]).length).toBe(4);
    expect((await A.admin.post(`/api/wms/skus/${a}/equivalences`, { brand: 'FEBI', reference: 'fe-100' })).body.error.code).toBe(
      'EQUIVALENCE_SELF',
    );
    // Removal, and isolation.
    const original = eqA.find((e) => e.brand === 'Original')!;
    expect((await B.admin.post(`/api/wms/skus/${a}/equivalences/${original.id}/remove`)).status).toBe(404);
    expect((await B.admin.post(`/api/wms/skus/${a}/equivalences`, { brand: 'X', reference: 'Y' })).status).toBe(404);
    ok(await A.admin.post(`/api/wms/skus/${a}/equivalences/${original.id}/remove`));
    expect((ok(await A.admin.get(`/api/wms/skus/${a}`)).equivalences as unknown[]).length).toBe(3);
    expect((await A.admin.post(`/api/wms/skus/${a}/equivalences/${original.id}/remove`)).status).toBe(404);
    // A pair left alone is dropped.
    const d = ok(await create(A.admin, { brand: 'Solo', code: 'SO-1' })).id;
    ok(await A.admin.post(`/api/wms/skus/${d}/equivalences`, { brand: 'Gone', reference: 'G-1' }));
    const [g] = ok(await A.admin.get(`/api/wms/skus/${d}`)).equivalences;
    ok(await A.admin.post(`/api/wms/skus/${d}/equivalences/${g.id}/remove`));
    const left = await t.owner.query('SELECT count(*)::int AS n FROM sku_equivalences WHERE company_id = $1 AND brand_norm = $2', [
      A.companyId,
      'SOLO',
    ]);
    expect(left.rows[0].n).toBe(0);
  });
});

describe('Scanning by reference', () => {
  it('accepts the reference written with or without spaces and refuses an ambiguous one', async () => {
    const wh = A.wh.W1!;
    const z = await node(A.admin, wh, 'ZONE', 'AR-Z');
    const rec = await node(A.admin, wh, 'STAGING', 'AR-REC', z);
    const id = ok(await create(A.admin, { brand: 'Scan', code: 'SC 77 1' })).id;
    const io = ok(await A.admin.post(`/api/wms/w/${wh}/inbound`, { kind: 'EXPECTED', lines: [{ skuId: id, qtyExpected: 3 }] })).id;
    ok(await A.admin.post(`/api/wms/w/${wh}/inbound/${io}/release`));
    const receive = (barcode: string) =>
      A.admin.post(`/api/wms/w/${wh}/inbound/${io}/receive`, { stagingNodeId: rec, lines: [{ barcode, qty: 1 }] });
    ok(await receive('sc771'));
    ok(await receive('SC 77 1'));
    // Unplanned receipt by a reference two brands share: not resolvable, so refused.
    const amb = await receive('0986494123');
    expect(amb.status).toBe(404);
  });
});
