/**
 * @file Sales module (ADR-0038, ADR-0039): customers (NIF, encrypted contact, price tables,
 * salesperson, address, terms, visits, activity, isolation), internal orders (default prices and
 * price-table discounts, amounts, IVA), confirmation through the WMS
 * (outbound request + reservation, idempotent under concurrent confirms), cancellation and the
 * permission split between Sales and WMS. Real HTTP API + PostgreSQL.
 * @module tests/integration
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, node, ok, staff, startApp, tenant, type Tenant, type TestApp } from '../helpers/harness.js';

let t: TestApp;
let A: Tenant;
let B: Tenant;
let w1: string;
let w2: string;
let priced: string; // cost 10 €, margin 30 % → 13,00 € + IVA = 15,99 €
let unpriced: string; // no margin → no sale price
let seller: Client; // sales.manage + WMS view/outbound in W1
let garages: string; // price table "Oficinas", 10 %

const so = (wh: string, path = '') => `/api/sales/w/${wh}/orders${path}`;
const free = async (skuId: string) =>
  ok(await A.admin.get(`/api/wms/w/${w1}/stock/articles?q=SL-PRICED`)).find((a: { id: string }) => a.id === skuId).available;

beforeAll(async () => {
  t = await startApp();
  A = await tenant(t, 'SAL', ['W1', 'W2']);
  B = await tenant(t, 'SALB', ['W1']);
  [w1, w2] = [A.wh.W1!, A.wh.W2!];
  const shelf = await node(A.admin, w1, 'LOCATION', 'SL-A', await node(A.admin, w1, 'ZONE', 'SL'));
  const rec = await node(A.admin, w1, 'STAGING', 'SL-REC');
  priced = ok(await A.admin.post('/api/wms/skus', { brand: 'Bosch', code: 'SL-PRICED', description: 'Pastilhas', marginPct: '30' })).id;
  unpriced = ok(await A.admin.post('/api/wms/skus', { brand: 'Bosch', code: 'SL-FREE', description: 'Escova' })).id;
  // A costed receipt sets the last cost; opening stock on a shelf makes 10 units free to reserve.
  const inb = ok(
    await A.admin.post(`/api/wms/w/${w1}/inbound`, { kind: 'EXPECTED', lines: [{ skuId: priced, qtyExpected: 1, unitCost: '10' }] }),
  ).id;
  ok(await A.admin.post(`/api/wms/w/${w1}/inbound/${inb}/release`));
  ok(await A.admin.post(`/api/wms/w/${w1}/inbound/${inb}/receive`, { stagingNodeId: rec, lines: [{ skuId: priced, qty: 1 }] }));
  ok(
    await A.admin.post(`/api/wms/w/${w1}/stock/opening`, {
      lines: [
        { skuId: priced, qty: 10, to: { nodeId: shelf } },
        { skuId: unpriced, qty: 4, to: { nodeId: shelf } },
      ],
    }),
  );
  seller = await staff(t, A, w1, ['sales.view', 'sales.manage', 'wms.view', 'wms.outbound.manage']);
  garages = ok(await A.admin.post('/api/sales/price-tables', { name: 'Oficinas', discountPct: '10' })).id;
});
afterAll(async () => {
  await t?.close();
});

describe('Customers', () => {
  it('validates the NIF, refuses duplicates, encrypts the contact and stays inside the company', async () => {
    expect((await seller.post('/api/sales/customers', { kind: 'BUSINESS', name: 'Oficina X', taxId: '123456780' })).status).toBe(400);
    const c = ok(
      await seller.post('/api/sales/customers', {
        kind: 'BUSINESS',
        name: 'Oficina Central, Lda.',
        taxId: 'PT 123 456 789',
        contact: { phone: '+351 210 000 000', email: 'oficina@example.test', address: 'Rua A 1, 1000-001' },
        country: 'pt',
        region: 'Lisboa',
        city: 'Lisboa',
        priceTableId: garages,
        salespersonId: seller.userId,
        creditLimit: '5000',
        invoiceType: 'FATURA',
      }),
    );
    expect(c.number).toBe('CLI-GERAL-000001');
    expect((await seller.post('/api/sales/customers', { kind: 'PRIVATE', name: 'Outro', taxId: '123456789' })).status).toBe(409);
    const stored = await t.owner.query('SELECT tax_id, contact_enc FROM customers WHERE id = $1', [c.id]);
    expect(stored.rows[0].tax_id).toBe('123456789');
    expect(stored.rows[0].contact_enc).toMatch(/^alenc1\./); // never stored in clear
    expect(stored.rows[0].contact_enc).not.toContain('oficina@');
    const detail = ok(await seller.get(`/api/sales/customers/${c.id}`));
    expect(detail).toMatchObject({
      name: 'Oficina Central, Lda.',
      country: 'PT',
      region: 'Lisboa',
      city: 'Lisboa',
      contact: { phone: '+351 210 000 000', email: 'oficina@example.test', address: 'Rua A 1, 1000-001' },
      priceTable: { id: garages, name: 'Oficinas', discountPct: '10.00' },
      salesperson: { id: seller.userId, name: 'Operador Teste' },
      creditLimit: '5000.00',
      invoiceType: 'FATURA',
      paymentDays: 30, // Fatura: 30 days unless told otherwise
      lastVisit: null,
      lastPurchase: null,
      lastPayment: null,
      spentThisYear: '0',
      spentByYear: [],
    });
    expect(detail.createdAt).toBeTruthy();
    expect(ok(await seller.get(`/api/sales/customers?salespersonId=${seller.userId}`)).map((x: { id: string }) => x.id)).toEqual([c.id]);
    expect(ok(await seller.get('/api/sales/customers?q=lisboa'))[0]).toMatchObject({ priceTable: 'Oficinas', discountPct: '10.00' });
    expect(ok(await seller.get('/api/sales/customers?q=123456')).map((x: { id: string }) => x.id)).toEqual([c.id]);
    expect(ok(await seller.get('/api/sales/customers?q=central')).map((x: { id: string }) => x.id)).toEqual([c.id]);
    expect(ok(await B.admin.get('/api/sales/customers'))).toEqual([]);
    expect((await B.admin.get(`/api/sales/customers/${c.id}`)).status).toBe(404);
    // Viewing needs sales.view; creating needs sales.manage.
    const clerk = await staff(t, A, w1, ['wms.view']);
    expect((await clerk.get('/api/sales/customers')).status).toBe(403);
    const viewer = await staff(t, A, w1, ['sales.view']);
    expect((await viewer.get('/api/sales/customers')).status).toBe(200);
    expect((await viewer.post('/api/sales/customers', { kind: 'PRIVATE', name: 'Y' })).status).toBe(403);
    // A salesperson must be a non-disabled user with access to Sales (invited ones count).
    expect((await seller.put(`/api/sales/customers/${c.id}`, { salespersonId: clerk.userId })).status).toBe(400);
    expect(ok(await seller.get('/api/sales/salespeople')).map((u: { id: string }) => u.id)).toEqual(
      expect.arrayContaining([seller.userId, viewer.userId]),
    );
    // A newly invited seller can be assigned before signing in; a deactivated one cannot.
    const invited = ok(
      await A.admin.post('/api/admin/users', {
        email: 'vendedor@example.test',
        displayName: 'Vendedor Novo',
        role: 'STAFF',
        warehouseId: w1,
        permissions: ['sales.view'],
      }),
    ).id;
    ok(await seller.put(`/api/sales/customers/${c.id}`, { salespersonId: invited }));
    ok(await A.admin.post(`/api/admin/users/${invited}/deactivate`));
    expect((await seller.put(`/api/sales/customers/${c.id}`, { salespersonId: invited })).status).toBe(400);
    ok(await seller.put(`/api/sales/customers/${c.id}`, { salespersonId: seller.userId }));
    // Fatura-Recibo is paid on the spot: no payment days.
    ok(await seller.put(`/api/sales/customers/${c.id}`, { invoiceType: 'FATURA_RECIBO' }));
    expect(ok(await seller.get(`/api/sales/customers/${c.id}`))).toMatchObject({ invoiceType: 'FATURA_RECIBO', paymentDays: null });
    expect((await seller.put(`/api/sales/customers/${c.id}`, { invoiceType: 'FATURA_RECIBO', paymentDays: 30 })).status).toBe(400);
    ok(await seller.put(`/api/sales/customers/${c.id}`, { invoiceType: 'FATURA', paymentDays: 60 }));
    expect(ok(await seller.get(`/api/sales/customers/${c.id}`)).paymentDays).toBe(60);
  });

  it('keeps price tables to administrators and refuses inactive ones', async () => {
    expect((await seller.post('/api/sales/price-tables', { name: 'Amigos', discountPct: '50' })).status).toBe(403);
    expect((await A.admin.post('/api/sales/price-tables', { name: 'oficinas', discountPct: '5' })).status).toBe(409); // same name
    const old = ok(await A.admin.post('/api/sales/price-tables', { name: 'Antiga', discountPct: '5' })).id;
    ok(await A.admin.put(`/api/sales/price-tables/${old}`, { active: false }));
    expect((await seller.post('/api/sales/customers', { kind: 'PRIVATE', name: 'Z', priceTableId: old })).status).toBe(409);
    expect(ok(await seller.get('/api/sales/price-tables')).find((p: { id: string }) => p.id === garages)).toMatchObject({
      customers: 1,
      active: true,
    });
    expect(ok(await B.admin.get('/api/sales/price-tables'))).toEqual([]);
  });

  it('records visits and shows the last one', async () => {
    const id = ok(await seller.get('/api/sales/customers?q=central'))[0].id;
    ok(await seller.post(`/api/sales/customers/${id}/visits`, { visitedOn: '2026-11-03', note: 'Primeira visita' }));
    ok(await seller.post(`/api/sales/customers/${id}/visits`, { visitedOn: '2026-12-01', note: 'Pediu catálogo de travões' }));
    expect((await seller.post(`/api/sales/customers/${id}/visits`, { visitedOn: '2999-01-01', note: 'x' })).status).toBe(400);
    expect((await B.admin.post(`/api/sales/customers/${id}/visits`, { visitedOn: '2026-12-01', note: 'x' })).status).toBe(404);
    expect(ok(await seller.get(`/api/sales/customers/${id}`)).lastVisit).toEqual({
      visitedOn: '2026-12-01',
      note: 'Pediu catálogo de travões',
      by: 'Operador Teste',
    });
    expect(ok(await seller.get(`/api/sales/customers/${id}/visits`))).toHaveLength(2);
  });
});

describe('Internal sales orders', () => {
  let customer: string;
  beforeAll(async () => {
    customer = ok(await seller.get('/api/sales/customers?q=central'))[0].id;
  });

  it('prices lines from the article and the customer discount, and refuses an unpriced article without a price', async () => {
    const arts = ok(await seller.get(`/api/sales/w/${w1}/articles?q=SL-`));
    expect(arts.find((a: { id: string }) => a.id === priced)).toMatchObject({
      salePrice: '13.00',
      salePriceWithVat: '15.99',
      available: '10.000',
    });
    expect(arts.find((a: { id: string }) => a.id === unpriced)).toMatchObject({ salePrice: null, salePriceWithVat: null });

    const bad = await seller.post(so(w1), { customerId: customer, lines: [{ skuId: unpriced, qty: 1 }] });
    expect(bad.status).toBe(400);
    const o = ok(
      await seller.post(so(w1), {
        customerId: customer,
        lines: [
          { skuId: priced, qty: 3 },
          { skuId: unpriced, qty: 1, unitPrice: '4,50', discountPct: '0' },
        ],
      }),
    );
    expect(o.number).toBe('ENC-W1-000001');
    const doc = ok(await seller.get(so(w1, `/${o.id}`)));
    // 3 × 13,00 − 10 % = 35,10 (+ IVA 8,07); 1 × 4,50 = 4,50 (+ IVA 1,04).
    expect(doc.lines.map((l: Record<string, string>) => [l.unitPrice, l.discountPct, l.net, l.vat])).toEqual([
      ['13.0000', '10.00', '35.10', '8.07'],
      ['4.5000', '0.00', '4.50', '1.04'],
    ]);
    expect(doc).toMatchObject({ status: 'DRAFT', net: '39.60', vat: '9.11', total: '48.71', fulfilment: null });

    ok(await seller.put(so(w1, `/${o.id}/lines`), { lines: [{ skuId: priced, qty: 2 }] }));
    expect(ok(await seller.get(so(w1, `/${o.id}`)))).toMatchObject({ revision: 2, total: '28.78' }); // 23,40 + 5,38
  });

  it('confirms by creating and reserving a WMS outbound request, once even under concurrent confirms', async () => {
    const o = ok(await seller.post(so(w1), { customerId: customer, lines: [{ skuId: priced, qty: 4 }] }));
    const results = await Promise.all([seller.post(so(w1, `/${o.id}/confirm`)), seller.post(so(w1, `/${o.id}/confirm`))]);
    expect(results.map((r) => r.status).sort()).toContain(200);
    for (const r of results) expect([200, 409]).toContain(r.status);
    const ids = new Set(results.filter((r) => r.status === 200).map((r) => r.body.outboundId));
    expect(ids.size).toBe(1);
    const requests = await t.owner.query('SELECT id, status FROM outbound_orders WHERE external_ref = $1 AND company_id = $2', [
      o.number,
      A.companyId,
    ]);
    expect(requests.rows).toHaveLength(1);
    expect(requests.rows[0].status).toBe('ALLOCATED');

    const doc = ok(await seller.get(so(w1, `/${o.id}`)));
    expect(doc).toMatchObject({
      status: 'CONFIRMED',
      fulfilment: { status: 'ALLOCATED', lines: [{ qtyRequested: '4.000', qtyAllocated: '4.000' }] },
    });
    expect(await free(priced)).toBe('6.000');
    expect(ok(await seller.get(so(w1, '?status=CONFIRMED'))).find((x: { id: string }) => x.id === o.id).fulfilment).toBe('ALLOCATED');
    // A confirmed order is frozen.
    expect((await seller.post(so(w1, `/${o.id}/confirm`))).status).toBe(409);
    expect((await seller.put(so(w1, `/${o.id}/lines`), { lines: [{ skuId: priced, qty: 1 }] })).status).toBe(409);

    // Cancelling releases the reservation through the WMS.
    ok(await seller.post(so(w1, `/${o.id}/cancel`)));
    expect(ok(await seller.get(so(w1, `/${o.id}`)))).toMatchObject({ status: 'CANCELLED', fulfilment: { status: 'CANCELLED' } });
    expect(await free(priced)).toBe('10.000');
    expect((await seller.post(so(w1, `/${o.id}/cancel`))).status).toBe(409);
  });

  it('needs the WMS permission to confirm, and keeps each warehouse to its own staff', async () => {
    const salesOnly = await staff(t, A, w1, ['sales.view', 'sales.manage', 'wms.view']);
    const o = ok(await salesOnly.post(so(w1), { customerId: customer, lines: [{ skuId: priced, qty: 1 }] }));
    expect((await salesOnly.post(so(w1, `/${o.id}/confirm`))).status).toBe(403); // no wms.outbound.manage
    expect(ok(await salesOnly.get(so(w1, `/${o.id}`))).status).toBe('DRAFT');
    // Staff of W1 cannot reach W2 orders; another company cannot reach W1.
    expect((await seller.get(so(w2))).status).toBe(404);
    expect((await seller.post(so(w2), { customerId: customer, lines: [{ skuId: priced, qty: 1 }] })).status).toBe(404);
    expect((await B.admin.get(so(w1, `/${o.id}`))).status).toBe(404);
    // An inactive customer takes no new orders.
    ok(await A.admin.put(`/api/sales/customers/${customer}`, { active: false }));
    expect((await seller.post(so(w1), { customerId: customer, lines: [{ skuId: priced, qty: 1 }] })).status).toBe(409);
    ok(await A.admin.put(`/api/sales/customers/${customer}`, { active: true }));
  });

  it('shows the last purchase and the spend per calendar year (kept for past years)', async () => {
    const year = Number(new Date().toLocaleString('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric' }));
    const order = async () => {
      const o = ok(await seller.post(so(w1), { customerId: customer, lines: [{ skuId: priced, qty: 1 }] }));
      ok(await seller.post(so(w1, `/${o.id}/confirm`)));
      return o;
    };
    const older = await order(); // moved to last year below
    const latest = await order();
    await t.owner.query(`UPDATE sales_orders SET confirmed_at = make_timestamptz($2, 6, 1, 12, 0, 0, 'Europe/Lisbon') WHERE id = $1`, [
      older.id,
      year - 1,
    ]);
    const c = ok(await seller.get(`/api/sales/customers/${customer}`));
    // 1 × 13,00 − 10 % = 11,70 + IVA 2,69 = 14,39 each; cancelled orders never count.
    expect(c.lastPurchase).toMatchObject({ number: latest.number, total: '14.39' });
    expect(c.spentThisYear).toBe('14.39');
    expect(c.spentByYear).toEqual([
      { year, total: '14.39', orders: 1 },
      { year: year - 1, total: '14.39', orders: 1 },
    ]);
  });

  it('lists the module for the administrator home', async () => {
    expect(ok(await A.admin.get('/api/system/modules')).modules.map((m: { id: string }) => m.id)).toEqual(['wms', 'sales']);
  });
});
