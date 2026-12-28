/**
 * @file Parts search and cores (ADR-0041): cross-references (OEM / aftermarket equivalents,
 * replaced and obsolete references, chains), technical-attribute filters, vehicle identification
 * by plate or VIN with its search history (and a provider fixture), and cores: deposit on sale,
 * returns, the two company options and their snapshot per deposit, supplier credits.
 * Real HTTP API + PostgreSQL.
 * @module tests/integration
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, type Permission } from '../../packages/contracts/src/index.js';
import type { Actor } from '../../apps/api/src/platform/authz/actor.js';
import { VehicleService } from '../../apps/api/src/sales/vehicle.service.js';
import { type Client, node, ok, staff, startApp, tenant, type Tenant, type TestApp } from '../helpers/harness.js';

let t: TestApp;
let A: Tenant;
let B: Tenant;
let w1: string;
let seller: Client; // sales + WMS view/outbound, no article management
let pads: string; // family
let bosch: string; // article Bosch 0 986 494 123, in stock
let alt: string; // article sold with a core, in stock

const arts = (q: string) => A.admin.get(`/api/sales/w/${w1}/articles?${q}`);

beforeAll(async () => {
  t = await startApp();
  A = await tenant(t, 'PRT', ['W1']);
  B = await tenant(t, 'PRTB', ['W1']);
  w1 = A.wh.W1!;
  const shelf = await node(A.admin, w1, 'LOCATION', 'PS-A', await node(A.admin, w1, 'ZONE', 'PS'));
  const rec = await node(A.admin, w1, 'STAGING', 'PS-REC');
  pads = ok(await A.admin.post('/api/wms/families', { name: 'Pastilhas' })).id;
  bosch = ok(
    await A.admin.post('/api/wms/skus', {
      brand: 'Bosch',
      code: '0 986 494 123',
      description: 'Pastilhas',
      familyId: pads,
      marginPct: '30',
    }),
  ).id;
  alt = ok(await A.admin.post('/api/wms/skus', { brand: 'Valeo', code: 'ALT-REC-1', description: 'Alternador', marginPct: '25' })).id;
  const inb = ok(
    await A.admin.post(`/api/wms/w/${w1}/inbound`, {
      kind: 'EXPECTED',
      lines: [
        { skuId: bosch, qtyExpected: 1, unitCost: '10' },
        { skuId: alt, qtyExpected: 1, unitCost: '80' },
      ],
    }),
  ).id;
  ok(await A.admin.post(`/api/wms/w/${w1}/inbound/${inb}/release`));
  ok(
    await A.admin.post(`/api/wms/w/${w1}/inbound/${inb}/receive`, {
      stagingNodeId: rec,
      lines: [
        { skuId: bosch, qty: 1 },
        { skuId: alt, qty: 1 },
      ],
    }),
  );
  ok(
    await A.admin.post(`/api/wms/w/${w1}/stock/opening`, {
      lines: [
        { skuId: bosch, qty: 10, to: { nodeId: shelf } },
        { skuId: alt, qty: 20, to: { nodeId: shelf } },
      ],
    }),
  );
  seller = await staff(t, A, w1, ['sales.view', 'sales.manage', 'wms.view', 'wms.outbound.manage']);
});
afterAll(async () => {
  await t?.close();
});

describe('Cross-references', () => {
  it('finds OEM and aftermarket equivalents and replaced references from any of them', async () => {
    ok(await A.admin.post(`/api/wms/skus/${bosch}/equivalences`, { brand: 'VW', reference: '1K0 698 151', kind: 'OEM' }));
    ok(await A.admin.post(`/api/wms/skus/${bosch}/equivalences`, { brand: 'TRW', reference: 'GDB1550' }));
    ok(await A.admin.post(`/api/wms/skus/${bosch}/supersessions`, { brand: 'Bosch', reference: '0 986 494 000', kind: 'SUPERSEDED' }));
    // Article management stays with wms.sku.manage.
    expect((await seller.post(`/api/wms/skus/${bosch}/supersessions`, { brand: 'X', reference: 'Y1', kind: 'OBSOLETE' })).status).toBe(403);
    expect(
      (await A.admin.post(`/api/wms/skus/${bosch}/supersessions`, { brand: 'bosch ', reference: '0986494000', kind: 'OBSOLETE' })).status,
    ).toBe(409);
    expect(
      (await A.admin.post(`/api/wms/skus/${bosch}/supersessions`, { brand: 'Bosch', reference: '0986494123', kind: 'OBSOLETE' })).status,
    ).toBe(409);

    // A bare OEM number, without brand, leads to the stocked article and to every equivalent.
    const x = ok(await seller.get('/api/wms/cross-reference?ref=1K0698151'));
    expect(x.articles).toEqual([]);
    expect(x.equivalents.map((e: { reference: string; kind: string; skuId: string | null }) => [e.reference, e.kind, e.skuId])).toEqual([
      ['0 986 494 123', 'AFTERMARKET', bosch],
      ['GDB1550', 'AFTERMARKET', null],
    ]);
    // From the article's own reference: the OEM reference comes first.
    const own = ok(await seller.get('/api/wms/cross-reference?ref=0 986 494 123'));
    expect(own.articles.map((a: { id: string }) => a.id)).toEqual([bosch]);
    expect(own.equivalents[0]).toMatchObject({ brand: 'VW', kind: 'OEM' });
    expect(own.replaces).toMatchObject([{ oldReference: '0 986 494 000', kind: 'SUPERSEDED' }]);
    // From the old reference: replaced by the article, whose equivalents follow.
    const old = ok(await seller.get('/api/wms/cross-reference?ref=0986494000'));
    expect(old.supersessions).toMatchObject([{ kind: 'SUPERSEDED', current: { id: bosch }, via: [] }]);
    expect(old.equivalents.map((e: { reference: string }) => e.reference)).toContain('1K0 698 151');
    // The sales search finds the article by the old reference and by the OEM number.
    expect(ok(await arts('q=0986494000')).map((a: { id: string }) => a.id)).toContain(bosch);
    expect(ok(await arts('q=1K0698151')).map((a: { id: string }) => a.id)).toContain(bosch);
    // Another company sees nothing.
    const other = ok(await B.admin.get('/api/wms/cross-reference?ref=1K0698151'));
    expect([other.articles, other.equivalents, other.supersessions]).toEqual([[], [], []]);
  });

  it('follows a chain of replacements to the current article and removes a replaced reference', async () => {
    const newer = ok(await A.admin.post('/api/wms/skus', { brand: 'Bosch', code: '0 986 494 999', description: 'Pastilhas v3' })).id;
    const s = ok(
      await A.admin.post(`/api/wms/skus/${newer}/supersessions`, { brand: 'Bosch', reference: '0 986 494 123', kind: 'SUPERSEDED' }),
    );
    const old = ok(await seller.get('/api/wms/cross-reference?ref=0986494000'));
    expect(old.supersessions[0].current.id).toBe(newer);
    expect(old.supersessions[0].via.map((v: { id: string }) => v.id)).toEqual([bosch]);
    const detail = ok(await A.admin.get(`/api/wms/skus/${newer}`));
    expect(detail.supersessions).toMatchObject([{ reference: '0 986 494 123', kind: 'SUPERSEDED' }]);
    ok(await A.admin.post(`/api/wms/skus/${newer}/supersessions/${s.id}/remove`));
    expect((await A.admin.post(`/api/wms/skus/${newer}/supersessions/${s.id}/remove`)).status).toBe(404);
    expect(ok(await seller.get('/api/wms/cross-reference?ref=0986494000')).supersessions[0].current.id).toBe(bosch);
  });
});

describe('Technical attributes', () => {
  it('filters the article search by number ranges and text values', async () => {
    const height = ok(await A.admin.post('/api/wms/attributes', { name: 'Altura', unit: 'mm', dataType: 'NUMBER', familyId: pads })).id;
    const fit = ok(await A.admin.post('/api/wms/attributes', { name: 'Eixo', dataType: 'TEXT' })).id;
    expect((await A.admin.post('/api/wms/attributes', { name: ' altura ', dataType: 'NUMBER', familyId: pads })).status).toBe(409);
    expect((await seller.post('/api/wms/attributes', { name: 'Largura', dataType: 'NUMBER' })).status).toBe(403);
    ok(
      await A.admin.put(`/api/wms/skus/${bosch}/attributes`, {
        values: [
          { attributeId: height, value: '45,5' },
          { attributeId: fit, value: 'Dianteiro' },
        ],
      }),
    );
    expect((await A.admin.put(`/api/wms/skus/${bosch}/attributes`, { values: [{ attributeId: height, value: 'alto' }] })).status).toBe(400);
    // An attribute of another family does not apply to an article outside it.
    expect((await A.admin.put(`/api/wms/skus/${alt}/attributes`, { values: [{ attributeId: height, value: '1' }] })).status).toBe(404);
    const detail = ok(await A.admin.get(`/api/wms/skus/${bosch}`));
    expect(
      detail.attributes.map((a: { name: string; numValue: string | null; textValue: string | null }) => [
        a.name,
        a.numValue ?? a.textValue,
      ]),
    ).toEqual([
      ['Eixo', 'Dianteiro'],
      ['Altura', '45.5000'],
    ]);
    const ids = async (q: string) => ok(await arts(q)).map((a: { id: string }) => a.id);
    expect(await ids(`attr=${height}:40:50`)).toEqual([bosch]);
    expect(await ids(`attr=${height}:46:`)).toEqual([]);
    expect(await ids(`attr=${height}::45,5&attr=${fit}=dianteiro`)).toEqual([bosch]);
    expect(await ids(`attr=${fit}=traseiro`)).toEqual([]);
    expect((await arts('attr=nope')).status).toBe(400);
    expect((await arts('')).status).toBe(400); // a reference or a filter is required
    // Cleared values stop matching.
    ok(await A.admin.put(`/api/wms/skus/${bosch}/attributes`, { values: [{ attributeId: fit, value: null }] }));
    expect(await ids(`attr=${fit}=dianteiro`)).toEqual([]);
    expect(ok(await seller.get(`/api/wms/attributes?familyId=${pads}`)).map((a: { name: string }) => a.name)).toEqual(['Eixo', 'Altura']);
  });
});

describe('Vehicle identification', () => {
  it('identifies by plate or VIN, records every search with user and customer, and learns typed-in vehicles', async () => {
    const c = ok(await seller.post('/api/sales/customers', { kind: 'BUSINESS', name: 'Oficina Matrícula' }));
    expect((await seller.post('/api/sales/vehicles/identify', { query: 'ABC' })).status).toBe(400);
    const miss = ok(await seller.post('/api/sales/vehicles/identify', { query: 'aa 12 bc', customerId: c.id }));
    expect(miss).toMatchObject({ queryType: 'PLATE', query: 'AA-12-BC', outcome: 'NOT_FOUND', vehicle: null, provider: null });
    const added = ok(
      await seller.post('/api/sales/vehicles', {
        plate: 'AA12BC',
        vin: 'WVWZZZ1KZAW000001',
        make: 'Volkswagen',
        model: 'Golf',
        year: 2010,
        engineCode: 'CAYC',
        fuel: 'GASOLEO',
        searchId: miss.searchId,
      }),
    );
    expect((await seller.post('/api/sales/vehicles', { plate: 'AA-12-BC', make: 'Outro' })).status).toBe(409);
    expect((await seller.post('/api/sales/vehicles', { make: 'Sem matrícula' })).status).toBe(400);
    const hit = ok(await seller.post('/api/sales/vehicles/identify', { query: 'AA-12-BC' }));
    expect(hit).toMatchObject({ outcome: 'FOUND', vehicle: { id: added.id, make: 'Volkswagen', engineCode: 'CAYC' } });
    expect(hit.decoded).toMatchObject({ make: 'Volkswagen', wmi: 'WVW' });
    const byVin = ok(await seller.post('/api/sales/vehicles/identify', { query: 'wvwzzz1kzaw000001' }));
    expect(byVin).toMatchObject({ queryType: 'VIN', outcome: 'FOUND', vehicle: { id: added.id } });
    const unknownVin = ok(await seller.post('/api/sales/vehicles/identify', { query: 'VF1RFB00X56789012' }));
    expect(unknownVin).toMatchObject({ outcome: 'NOT_FOUND', decoded: { make: 'Renault' } });
    // History: newest first, with who searched and the customer's number and name.
    const h = ok(await A.admin.get('/api/sales/vehicle-searches'));
    expect(h.map((s: { query: string; outcome: string }) => [s.query, s.outcome])).toEqual([
      ['VF1RFB00X56789012', 'NOT_FOUND'],
      ['WVWZZZ1KZAW000001', 'FOUND'],
      ['AA-12-BC', 'FOUND'],
      ['AA-12-BC', 'ADDED'],
    ]);
    expect(h[3]).toMatchObject({
      userName: 'Operador Teste',
      customerNumber: c.number,
      customerName: 'Oficina Matrícula',
      make: 'Volkswagen',
    });
    expect(ok(await seller.get(`/api/sales/vehicle-searches?customerId=${c.id}`))).toHaveLength(1);
    // A search can be completed only once, by the person who made it.
    expect((await A.admin.post('/api/sales/vehicles', { plate: '11-AA-22', make: 'X', searchId: unknownVin.searchId })).status).toBe(404);
    // Another company has its own vehicles.
    expect(ok(await B.admin.post('/api/sales/vehicles/identify', { query: 'AA-12-BC' })).outcome).toBe('NOT_FOUND');
    expect(ok(await B.admin.get('/api/sales/vehicle-searches'))).toHaveLength(1);
    // Corrections replace the record.
    ok(await seller.put(`/api/sales/vehicles/${added.id}`, { plate: 'AA-12-BC', make: 'Volkswagen', model: 'Golf VI', year: 2010 }));
    expect(ok(await seller.get(`/api/sales/vehicles/${added.id}`))).toMatchObject({ model: 'Golf VI', vin: null, source: 'MANUAL' });
  });

  it('uses a connected provider when a vehicle is unknown, and survives the provider failing', async () => {
    const companyId = A.companyId;
    const actor: Actor = {
      userId: seller.userId!,
      companyId,
      role: 'STAFF',
      displayName: 'Operador Teste',
      warehouseId: w1,
      permissions: new Set<Permission>(PERMISSIONS),
      sessionId: randomUUID(),
      stepUpAt: null,
      requestId: 'provider-test',
      clientIp: '127.0.0.1',
    };
    let calls = 0;
    const fixture = new VehicleService(t.services.database, {
      id: 'fixture',
      lookup: async (q) => {
        calls++;
        if (q.plate === '99-ZZ-99') throw new Error('provider down');
        return q.plate === '12-34-XY' ? { make: 'Renault', model: 'Clio', year: 2004, providerRef: 'K-1234' } : null;
      },
    });
    const got = await fixture.identify(actor, { query: '12-34-XY' });
    expect(got).toMatchObject({
      outcome: 'FOUND',
      vehicle: { make: 'Renault', source: 'PROVIDER', provider: 'fixture', providerRef: 'K-1234' },
    });
    // Saved: the second search does not call the provider again.
    expect((await fixture.identify(actor, { query: '1234XY' })).outcome).toBe('FOUND');
    expect(calls).toBe(1);
    expect(await fixture.identify(actor, { query: '99-ZZ-99' })).toMatchObject({ outcome: 'NOT_FOUND', providerError: true });
  });
});

describe('Cores (cascos)', () => {
  const order = async (c: Client, customerId: string, qty: number) =>
    ok(await c.post(`/api/sales/w/${w1}/orders`, { customerId, lines: [{ skuId: alt, qty }] })).id;
  const confirm = async (id: string) => ok(await seller.post(`/api/sales/w/${w1}/orders/${id}/confirm`));
  const deposit = async (orderId: string) =>
    ok(await seller.get(`/api/sales/w/${w1}/cores?status=ALL`)).find((d: { orderId: string }) => d.orderId === orderId);

  it('charges a deposit on sale, credits returns and applies the options of the moment of sale', async () => {
    const c = ok(await seller.post('/api/sales/customers', { kind: 'BUSINESS', name: 'Oficina Cascos' })).id;
    expect((await seller.put(`/api/sales/core-values/${alt}`, { value: '45' })).status).toBe(403);
    ok(await A.admin.put(`/api/sales/core-values/${alt}`, { value: '45' }));
    expect(ok(await seller.get('/api/sales/core-values')).map((v: { code: string; value: string }) => [v.code, v.value])).toEqual([
      ['ALT-REC-1', '45.00'],
    ]);
    expect(ok(await seller.get('/api/sales/settings'))).toMatchObject({ coreSupplierReturns: false, corePartialCredit: false });

    // Order: 2 × 100,00 € net + 2 × 45,00 € deposit; IVA 23 % on both.
    const o1 = await order(seller, c, 2);
    const doc = ok(await seller.get(`/api/sales/w/${w1}/orders/${o1}`));
    expect(doc).toMatchObject({ net: '200.00', core: '90.00', vat: '66.70', total: '356.70' });
    expect(doc.lines[0].coreUnitValue).toBe('45.00');
    await confirm(o1);
    const d1 = await deposit(o1);
    expect(d1).toMatchObject({ status: 'OPEN', qty: '2.000', unitValue: '45.00', partialCredit: false, supplierReturns: false });

    // Option 1 (default): only full acceptance.
    expect((await seller.post(`/api/sales/w/${w1}/cores/${d1.id}/returns`, { qty: 1, result: 'PARTIAL', credit: '10' })).status).toBe(409);
    expect((await seller.post(`/api/sales/w/${w1}/cores/${d1.id}/returns`, { qty: 3, result: 'ACCEPTED' })).status).toBe(400);
    const r1 = ok(await seller.post(`/api/sales/w/${w1}/cores/${d1.id}/returns`, { qty: 1, result: 'ACCEPTED' }));
    expect(r1).toMatchObject({ credit: '45.00', depositStatus: 'OPEN', creditDue: '45.00' });
    expect(
      (await seller.post(`/api/sales/w/${w1}/core-returns/${r1.id}/supplier`, { supplierId: randomUUID(), qty: 1, expectedCredit: '40' }))
        .status,
    ).toBe(409);
    // An order with returned cores cannot be cancelled.
    expect((await seller.post(`/api/sales/w/${w1}/orders/${o1}/cancel`)).status).toBe(409);

    // Options 2 and 3 switched on: only deposits opened from now on use them.
    expect((await seller.put('/api/sales/settings', { coreSupplierReturns: true, corePartialCredit: true })).status).toBe(403);
    expect(ok(await A.admin.put('/api/sales/settings', { coreSupplierReturns: true, corePartialCredit: true }))).toMatchObject({
      coreSupplierReturns: true,
      corePartialCredit: true,
    });
    expect((await seller.post(`/api/sales/w/${w1}/cores/${d1.id}/returns`, { qty: 1, result: 'REJECTED' })).status).toBe(409);
    const o2 = await order(seller, c, 3);
    await confirm(o2);
    const d2 = await deposit(o2);
    expect(d2).toMatchObject({ partialCredit: true, supplierReturns: true });
    expect((await seller.post(`/api/sales/w/${w1}/cores/${d2.id}/returns`, { qty: 1, result: 'PARTIAL', credit: '45' })).status).toBe(400);
    expect((await seller.post(`/api/sales/w/${w1}/cores/${d2.id}/returns`, { qty: 1, result: 'PARTIAL' })).status).toBe(400);
    const part = ok(
      await seller.post(`/api/sales/w/${w1}/cores/${d2.id}/returns`, { qty: 1, result: 'PARTIAL', credit: '20', note: 'Corpo partido' }),
    );
    const rej = ok(await seller.post(`/api/sales/w/${w1}/cores/${d2.id}/returns`, { qty: 1, result: 'REJECTED' }));
    const acc = ok(await seller.post(`/api/sales/w/${w1}/cores/${d2.id}/returns`, { qty: 1, result: 'ACCEPTED' }));
    expect([part.credit, rej.credit, acc.credit, acc.depositStatus, acc.creditDue]).toEqual(['20.00', '0.00', '45.00', 'CLOSED', '65.00']);
    expect((await seller.post(`/api/sales/w/${w1}/cores/${d2.id}/returns`, { qty: 1, result: 'ACCEPTED' })).status).toBe(409);

    // Supplier returns: not for rejected cores; quantity limited; credit recorded once.
    const supplier = ok(await A.admin.post('/api/wms/suppliers', { name: 'Reconstrutor Exemplo' })).id;
    expect(
      (await seller.post(`/api/sales/w/${w1}/core-returns/${rej.id}/supplier`, { supplierId: supplier, qty: 1, expectedCredit: '0' }))
        .status,
    ).toBe(409);
    expect(
      (await seller.post(`/api/sales/w/${w1}/core-returns/${acc.id}/supplier`, { supplierId: supplier, qty: 2, expectedCredit: '40' }))
        .status,
    ).toBe(400);
    expect(
      (await seller.post(`/api/sales/w/${w1}/core-returns/${acc.id}/supplier`, { supplierId: randomUUID(), qty: 1, expectedCredit: '40' }))
        .status,
    ).toBe(404);
    const sent = ok(
      await seller.post(`/api/sales/w/${w1}/core-returns/${acc.id}/supplier`, { supplierId: supplier, qty: 1, expectedCredit: '40' }),
    );
    expect(
      (await seller.post(`/api/sales/w/${w1}/core-returns/${acc.id}/supplier`, { supplierId: supplier, qty: 1, expectedCredit: '40' }))
        .status,
    ).toBe(400);
    ok(await seller.post(`/api/sales/w/${w1}/core-supplier-returns/${sent.id}/credited`, { amount: '38.50' }));
    expect((await seller.post(`/api/sales/w/${w1}/core-supplier-returns/${sent.id}/credited`, { amount: '1' })).status).toBe(409);
    expect(ok(await seller.get(`/api/sales/w/${w1}/core-supplier-returns`))).toMatchObject([
      { status: 'CREDITED', creditedAmount: '38.50', supplierName: 'Reconstrutor Exemplo', code: 'ALT-REC-1' },
    ]);

    // The customer record: 1 core still out (45 €) and 110 € of credit due (45 + 20 + 45).
    expect(ok(await seller.get(`/api/sales/customers/${c}`)).cores).toEqual({
      pendingQty: '1.000',
      pendingValue: '45.00',
      creditDue: '110.00',
    });

    // Cancelling a confirmed order with no returns cancels its deposit; drafts keep the value they were priced with.
    const o3 = await order(seller, c, 1);
    ok(await A.admin.put(`/api/sales/core-values/${alt}`, { value: null }));
    await confirm(o3);
    ok(await seller.post(`/api/sales/w/${w1}/orders/${o3}/cancel`));
    expect((await deposit(o3)).status).toBe('CANCELLED');
    const o4 = await order(seller, c, 1);
    expect(ok(await seller.get(`/api/sales/w/${w1}/orders/${o4}`))).toMatchObject({ core: '0.00' });
    // The options change was audited.
    const audit = await t.owner.query("SELECT details FROM security_audit_log WHERE action = 'sales.settings.update' AND company_id = $1", [
      A.companyId,
    ]);
    expect(audit.rows).toHaveLength(1);
  });
});

describe('Integrations', () => {
  it('lists TecDoc and vehicle data as prepared, with no connector, to administrators only', async () => {
    const list = ok(await A.admin.get('/api/admin/integrations'));
    expect(list.map((i: { id: string; status: string }) => [i.id, i.status])).toEqual([
      ['tecdoc', 'NO_CONNECTOR'],
      ['vehicle-data', 'NO_CONNECTOR'],
    ]);
    expect((await seller.get('/api/admin/integrations')).status).toBe(403);
  });
});
