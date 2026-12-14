/**
 * @file Sales module, first slice (ADR-0038): customers and INTERNAL sales orders that reserve
 * stock through the WMS. No invoicing and no customer-facing documents.
 * @module sales
 *
 * Integration with the WMS goes only through WMS services (docs/EXTENDING_AUTOLEMON.md):
 *  - confirming an order creates a WMS outbound request and allocates it (OutboundService), with
 *    idempotency keys derived from the order id and revision, so a retried confirm after a
 *    failure reuses the same outbound request instead of creating a second one;
 *  - cancelling a confirmed order cancels that request (refused once units are picked);
 *  - prices come from SkuService.salePrices, free stock from StockService.articles.
 * Authorization: sales.view / sales.manage here; the WMS services re-check their own
 * permissions (wms.view to see stock, wms.outbound.manage to confirm or cancel) and scope.
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  type CreateCustomerInput,
  type CreateSalesOrderInput,
  type CustomerQuery,
  type ReplaceSalesLinesInput,
  type SalesOrderQuery,
  StockArticleQuery,
  type UpdateCustomerInput,
  VAT_RATE,
} from '@autolemon/contracts';
import { Conflict, NotFound, ValidationFailed } from '../common/errors.js';
import type { Database, TenantScope, Tx } from '../db/database.js';
import { one, row, rows } from '../db/database.js';
import { type Actor, companyScope, hasPermission, requirePermission, warehouseScope } from '../platform/authz/actor.js';
import type { FieldCrypto } from '../platform/crypto/field-crypto.js';
import type { OutboundService } from '../wms/outbound.service.js';
import type { SkuService } from '../wms/sku.service.js';
import type { StockService } from '../wms/stock.service.js';

type Line = z.infer<typeof CreateSalesOrderInput>['lines'][number];

/** IVA in percent as stored on each line (23.00). */
const VAT_PCT = (Number(VAT_RATE) * 100).toFixed(2);

/** Net amount, IVA and total of one line, rounded to cents (aliases: `l` = sales_order_lines). */
const NET = sql`round(l.qty * l.unit_price * (1 - l.discount_pct / 100), 2)`;
const VAT = sql`round(${NET} * l.vat_pct / 100, 2)`;
const TOTALS = sql`SELECT count(*)::int AS lines, coalesce(sum(${NET}), 0)::text AS net, coalesce(sum(${VAT}), 0)::text AS vat,
  coalesce(sum(${NET} + ${VAT}), 0)::text AS total FROM sales_order_lines l WHERE l.order_id = o.id`;

/** Next number of a per-company document series (same `doc_sequences` table as the WMS). */
async function nextNumber(tx: Tx, companyId: string, scope: string, docType: string): Promise<string> {
  const r = await one<{ v: string }>(
    tx,
    sql`INSERT INTO doc_sequences (company_id, scope, doc_type, next_value) VALUES (${companyId}, ${scope}, ${docType}, 2)
        ON CONFLICT (company_id, scope, doc_type) DO UPDATE SET next_value = doc_sequences.next_value + 1
        RETURNING (next_value - 1)::text AS v`,
  );
  return `${docType}-${scope}-${r.v.padStart(6, '0')}`;
}

/** Customers and internal sales orders. */
export class SalesService {
  constructor(
    private readonly database: Database,
    private readonly crypto: FieldCrypto,
    private readonly skus: SkuService,
    private readonly stock: StockService,
    private readonly outbound: OutboundService,
  ) {}

  // ---------------------------------------------------------------- customers (company-wide)

  /** Customers by name, number or tax id (no contact details in lists). */
  async customers(actor: Actor, f: z.infer<typeof CustomerQuery>) {
    requirePermission(actor, 'sales.view');
    const like = f.q ? `%${f.q.toUpperCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT id, number, kind, name, tax_id AS "taxId", discount_pct::text AS "discountPct", active
            FROM customers
            WHERE (${f.includeInactive ?? false} OR active)
              AND (${like}::text IS NULL OR name_norm LIKE ${like} OR number LIKE ${like} OR tax_id LIKE ${like})
            ORDER BY name_norm LIMIT ${f.limit}`,
      ),
    );
  }

  /** One customer with decrypted contact details. */
  async customer(actor: Actor, id: string) {
    requirePermission(actor, 'sales.view');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const c = await one<{ id: string; contact_enc: string | null } & Record<string, unknown>>(
        tx,
        sql`SELECT id, number, kind, name, tax_id AS "taxId", discount_pct::text AS "discountPct", note, active, contact_enc,
              created_at AS "createdAt" FROM customers WHERE id = ${id}`,
        'Cliente',
      );
      const { contact_enc, ...rest } = c;
      const contact = contact_enc
        ? JSON.parse(
            await this.crypto.decrypt({ companyId: actor.companyId, table: 'customers', recordId: id, field: 'contact' }, contact_enc),
          )
        : {};
      return { ...rest, contact };
    });
  }

  /** Creates a customer (number CLI-GERAL-000001…). */
  async createCustomer(actor: Actor, input: z.infer<typeof CreateCustomerInput>) {
    requirePermission(actor, 'sales.manage');
    const id = randomUUID();
    const enc = await this.encryptContact(actor, id, input.contact);
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const number = await nextNumber(tx, actor.companyId, 'GERAL', 'CLI');
      await tx.execute(
        sql`INSERT INTO customers (id, company_id, number, kind, name, tax_id, contact_enc, discount_pct, note)
            VALUES (${id}, ${actor.companyId}, ${number}, ${input.kind}, ${input.name}, ${input.taxId ?? null}, ${enc},
              ${input.discountPct ?? '0'}::numeric, ${input.note ?? null})`,
      );
      return { id, number };
    });
  }

  /** Changes a customer; omitted fields stay as they are. */
  async updateCustomer(actor: Actor, id: string, input: z.infer<typeof UpdateCustomerInput>) {
    requirePermission(actor, 'sales.manage');
    const enc = input.contact === undefined ? undefined : await this.encryptContact(actor, id, input.contact);
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const r = await row<{ id: string }>(
        tx,
        sql`UPDATE customers SET
              kind = coalesce(${input.kind ?? null}, kind),
              name = coalesce(${input.name ?? null}, name),
              tax_id = CASE WHEN ${input.taxId === undefined} THEN tax_id ELSE ${input.taxId ?? null} END,
              contact_enc = CASE WHEN ${enc === undefined} THEN contact_enc ELSE ${enc ?? null} END,
              discount_pct = coalesce(${input.discountPct ?? null}::numeric, discount_pct),
              note = CASE WHEN ${input.note === undefined} THEN note ELSE ${input.note ?? null} END,
              active = coalesce(${input.active ?? null}::boolean, active),
              updated_at = now()
            WHERE id = ${id} RETURNING id`,
      );
      if (!r) throw new NotFound('Cliente');
      return { id };
    });
  }

  private async encryptContact(actor: Actor, id: string, contact: z.infer<typeof CreateCustomerInput>['contact']) {
    const clean = Object.fromEntries(Object.entries(contact ?? {}).filter(([, v]) => v));
    if (Object.keys(clean).length === 0) return null;
    return this.crypto.encrypt({ companyId: actor.companyId, table: 'customers', recordId: id, field: 'contact' }, JSON.stringify(clean));
  }

  // ---------------------------------------------------------------- orders (per warehouse)

  /**
   * Articles for an order line: reference, brand, description, free stock here (from the WMS
   * stock screen query) and the sale price with and without IVA.
   */
  async articles(actor: Actor, warehouseId: string, q: string, limit: number) {
    requirePermission(actor, 'sales.view');
    const found = (await this.stock.articles(actor, warehouseId, StockArticleQuery.parse({ q, limit }))) as Array<{
      id: string;
      code: string;
      brand: string;
      description: string;
      available: string;
      availability: string;
    }>;
    const prices = await this.skus.salePrices(
      actor,
      found.map((a) => a.id),
    );
    return found.map((a) => {
      const p = prices.get(a.id) ?? null;
      // In integer cents, so half-cents round up exactly as the article master does in SQL.
      const gross = p === null ? null : (Math.round((Math.round(Number(p) * 100) * (100 + Number(VAT_PCT))) / 100) / 100).toFixed(2);
      return { ...a, salePrice: p, salePriceWithVat: gross };
    });
  }

  /** Orders of a warehouse, newest first, with totals and (with wms.view) the WMS status. */
  async orders(actor: Actor, warehouseId: string, f: z.infer<typeof SalesOrderQuery>) {
    requirePermission(actor, 'sales.view');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    const like = f.q ? `%${f.q.toUpperCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const list = await this.database.tenantTx(scope, (tx) =>
      rows<{ outboundId: string | null } & Record<string, unknown>>(
        tx,
        sql`SELECT o.id, o.number, o.status, o.created_at AS "createdAt", o.confirmed_at AS "confirmedAt", o.outbound_id AS "outboundId",
              c.id AS "customerId", c.number AS "customerNumber", c.name AS "customerName", t.lines, t.net, t.vat, t.total
            FROM sales_orders o JOIN customers c ON c.id = o.customer_id
            CROSS JOIN LATERAL (${TOTALS}) t
            WHERE o.warehouse_id = ${warehouseId}
              AND (${f.status ?? null}::text IS NULL OR o.status = ${f.status ?? null})
              AND (${f.customerId ?? null}::uuid IS NULL OR o.customer_id = ${f.customerId ?? null})
              AND (${like}::text IS NULL OR o.number LIKE ${like} OR c.name_norm LIKE ${like})
            ORDER BY o.created_at DESC LIMIT ${f.limit}`,
      ),
    );
    // shortcut: the WMS list returns its 200 newest requests, so older orders show no WMS status here
    // (the order view always has it); add a WMS lookup by ids when lists get longer.
    const wms = list.some((o) => o.outboundId) && hasPermission(actor, 'wms.view') ? await this.outbound.list(actor, warehouseId) : [];
    return list.map((o) => ({
      ...o,
      fulfilment: (wms as Array<{ id: string; status: string }>).find((x) => x.id === o.outboundId)?.status ?? null,
    }));
  }

  /** One order: header, customer, lines with amounts, totals and (with wms.view) the WMS progress. */
  async order(actor: Actor, warehouseId: string, id: string) {
    requirePermission(actor, 'sales.view');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    const doc = await this.database.tenantTx(scope, async (tx) => {
      const h = await one<{ outboundId: string | null } & Record<string, unknown>>(
        tx,
        sql`SELECT o.id, o.number, o.status, o.revision, o.note, o.created_at AS "createdAt", o.confirmed_at AS "confirmedAt",
              o.cancelled_at AS "cancelledAt", o.outbound_id AS "outboundId",
              json_build_object('id', c.id, 'number', c.number, 'name', c.name, 'taxId', c.tax_id) AS customer,
              t.lines AS "lineCount", t.net, t.vat, t.total
            FROM sales_orders o JOIN customers c ON c.id = o.customer_id CROSS JOIN LATERAL (${TOTALS}) t
            WHERE o.id = ${id} AND o.warehouse_id = ${warehouseId}`,
        'Encomenda',
      );
      const lines = await rows(
        tx,
        sql`SELECT l.id, l.line_no AS "lineNo", l.sku_id AS "skuId", s.code, s.brand, s.description, l.qty::text AS qty,
              l.unit_price::text AS "unitPrice", l.discount_pct::text AS "discountPct", l.vat_pct::text AS "vatPct",
              ${NET}::text AS net, ${VAT}::text AS vat, (${NET} + ${VAT})::text AS total
            FROM sales_order_lines l JOIN skus s ON s.id = l.sku_id WHERE l.order_id = ${id} ORDER BY l.line_no`,
      );
      return { ...h, lines };
    });
    let fulfilment = null;
    if (doc.outboundId && hasPermission(actor, 'wms.view')) {
      const o = await this.outbound.get(actor, warehouseId, doc.outboundId);
      fulfilment = {
        number: o.number,
        status: o.status,
        lines: (o.lines as Array<Record<string, string>>).map((l) => ({
          skuId: l.skuId,
          qtyRequested: l.qtyRequested,
          qtyAllocated: l.qtyAllocated,
          qtyPicked: l.qtyPicked,
          qtyDispatched: l.qtyDispatched,
          qtyShort: l.qtyShort,
        })),
      };
    }
    return { ...doc, fulfilment };
  }

  /** Creates a DRAFT order. Prices default to the article's sale price, discounts to the customer's. */
  async createOrder(actor: Actor, warehouseId: string, input: z.infer<typeof CreateSalesOrderInput>) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    const priced = await this.priceLines(actor, scope, input.customerId, input.lines);
    return this.database.tenantTx(scope, async (tx) => {
      const wh = await one<{ code: string }>(tx, sql`SELECT code FROM warehouses WHERE id = ${warehouseId}`, 'Armazém');
      const id = randomUUID();
      const number = await nextNumber(tx, actor.companyId, wh.code, 'ENC');
      await tx.execute(
        sql`INSERT INTO sales_orders (id, company_id, warehouse_id, number, customer_id, status, note, created_by)
            VALUES (${id}, ${actor.companyId}, ${warehouseId}, ${number}, ${input.customerId}, 'DRAFT', ${input.note ?? null}, ${actor.userId})`,
      );
      await this.insertLines(tx, actor.companyId, warehouseId, id, priced);
      return { id, number };
    });
  }

  /** Replaces the lines (and note) of a DRAFT order. */
  async replaceLines(actor: Actor, warehouseId: string, id: string, input: z.infer<typeof ReplaceSalesLinesInput>) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    const head = await this.database.tenantTx(scope, (tx) =>
      one<{ customer_id: string }>(
        tx,
        sql`SELECT customer_id FROM sales_orders WHERE id = ${id} AND warehouse_id = ${warehouseId}`,
        'Encomenda',
      ),
    );
    const priced = await this.priceLines(actor, scope, head.customer_id, input.lines);
    return this.database.tenantTx(scope, async (tx) => {
      const o = await this.lockDraft(tx, warehouseId, id);
      await tx.execute(sql`DELETE FROM sales_order_lines WHERE order_id = ${id}`);
      await this.insertLines(tx, actor.companyId, warehouseId, id, priced);
      await tx.execute(
        sql`UPDATE sales_orders SET revision = revision + 1, note = CASE WHEN ${input.note === undefined} THEN note ELSE ${input.note ?? null} END
            WHERE id = ${id}`,
      );
      return { id, revision: o.revision + 1 };
    });
  }

  /**
   * Confirms a DRAFT order: creates the WMS outbound request (reference = order number, recipient
   * = customer) and reserves the free stock. Partial reservation is allowed; the result lists
   * what is missing per line. Needs wms.outbound.manage in this warehouse (checked by the WMS).
   */
  async confirm(actor: Actor, warehouseId: string, id: string) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    const o = await this.database.tenantTx(scope, async (tx) => {
      const h = await this.lockDraft(tx, warehouseId, id);
      const lines = await rows<{ skuId: string; qty: string }>(
        tx,
        sql`SELECT sku_id AS "skuId", sum(qty)::text AS qty FROM sales_order_lines WHERE order_id = ${id}
            GROUP BY sku_id ORDER BY min(line_no)`,
      );
      const c = await one<{ name: string; tax_id: string | null; contact_enc: string | null }>(
        tx,
        sql`SELECT c.name, c.tax_id, c.contact_enc FROM customers c JOIN sales_orders o ON o.customer_id = c.id WHERE o.id = ${id}`,
      );
      return { ...h, lines, customer: c };
    });
    const contact = o.customer.contact_enc
      ? (JSON.parse(
          await this.crypto.decrypt(
            { companyId: actor.companyId, table: 'customers', recordId: o.customer_id, field: 'contact' },
            o.customer.contact_enc,
          ),
        ) as Record<string, string>)
      : {};
    const recipient = [o.customer.name, o.customer.tax_id && `NIF ${o.customer.tax_id}`, contact.phone, contact.address]
      .filter(Boolean)
      .join('\n');
    const created = await this.outbound.create(actor, warehouseId, `so-c-${id}-r${o.revision}`, {
      externalRef: o.number,
      recipientContact: recipient,
      lines: o.lines,
    });
    const allocation = await this.outbound.allocate(actor, warehouseId, created.id, `so-a-${id}-r${o.revision}`);
    await this.database.tenantTx(scope, async (tx) => {
      const done = await row<{ id: string }>(
        tx,
        sql`UPDATE sales_orders SET status = 'CONFIRMED', outbound_id = ${created.id}, confirmed_at = now()
            WHERE id = ${id} AND status = 'DRAFT' AND revision = ${o.revision} RETURNING id`,
      );
      if (done) return;
      // A concurrent confirm of the same revision already recorded the same request: fine.
      const now = await one<{ status: string; outbound_id: string | null }>(
        tx,
        sql`SELECT status, outbound_id FROM sales_orders WHERE id = ${id}`,
      );
      if (now.status !== 'CONFIRMED' || now.outbound_id !== created.id) {
        throw new Conflict('A encomenda mudou enquanto era confirmada; abra-a de novo', 'ORDER_CHANGED');
      }
    });
    return { id, status: 'CONFIRMED', outboundId: created.id, outboundNumber: created.number, lines: allocation.lines };
  }

  /** Cancels an order; a confirmed one also cancels its WMS request (refused once picked). */
  async cancel(actor: Actor, warehouseId: string, id: string) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    const o = await this.database.tenantTx(scope, (tx) =>
      one<{ status: string; outbound_id: string | null }>(
        tx,
        sql`SELECT status, outbound_id FROM sales_orders WHERE id = ${id} AND warehouse_id = ${warehouseId}`,
        'Encomenda',
      ),
    );
    if (o.status === 'CANCELLED') throw new Conflict('A encomenda já está anulada', 'INVALID_STATE');
    // A request the warehouse already cancelled needs no second cancel; a dispatched one refuses.
    if (o.outbound_id && (await this.outbound.get(actor, warehouseId, o.outbound_id)).status !== 'CANCELLED') {
      await this.outbound.cancel(actor, warehouseId, o.outbound_id, `so-x-${id}`);
    }
    await this.database.tenantTx(scope, (tx) =>
      tx.execute(sql`UPDATE sales_orders SET status = 'CANCELLED', cancelled_at = now() WHERE id = ${id} AND status <> 'CANCELLED'`),
    );
    return { id, status: 'CANCELLED' };
  }

  private async lockDraft(tx: Tx, warehouseId: string, id: string) {
    const o = await one<{ number: string; status: string; revision: number; customer_id: string }>(
      tx,
      sql`SELECT number, status, revision, customer_id FROM sales_orders WHERE id = ${id} AND warehouse_id = ${warehouseId} FOR UPDATE`,
      'Encomenda',
    );
    if (o.status !== 'DRAFT') throw new Conflict('Só encomendas em rascunho podem ser alteradas ou confirmadas', 'INVALID_STATE');
    return o;
  }

  /** Resolves default prices and discounts; refuses inactive customers and unpriced articles. */
  private async priceLines(actor: Actor, scope: TenantScope, customerId: string, lines: Line[]) {
    const c = await this.database.tenantTx(scope, (tx) =>
      row<{ discount: string; active: boolean }>(
        tx,
        sql`SELECT discount_pct::text AS discount, active FROM customers WHERE id = ${customerId}`,
      ),
    );
    if (!c) throw new NotFound('Cliente');
    if (!c.active) throw new Conflict('Cliente desativado', 'CUSTOMER_INACTIVE');
    const prices = await this.skus.salePrices(actor, [...new Set(lines.map((l) => l.skuId))]);
    const missing = lines.filter((l) => !prices.has(l.skuId));
    if (missing.length) throw new NotFound('Artigo');
    const unpriced = lines.filter((l) => l.unitPrice === undefined && prices.get(l.skuId) === null);
    if (unpriced.length) {
      throw new ValidationFailed(
        unpriced.map((l) => ({ skuId: l.skuId })),
        'Há artigos sem preço de venda (sem custo ou sem margem): indique o preço unitário',
      );
    }
    return lines.map((l) => ({
      skuId: l.skuId,
      qty: l.qty,
      unitPrice: l.unitPrice ?? prices.get(l.skuId)!,
      discountPct: l.discountPct ?? c.discount,
    }));
  }

  private async insertLines(
    tx: Tx,
    companyId: string,
    warehouseId: string,
    orderId: string,
    lines: Array<{ skuId: string; qty: string; unitPrice: string; discountPct: string }>,
  ) {
    for (const [i, l] of lines.entries()) {
      await tx.execute(
        sql`INSERT INTO sales_order_lines (company_id, warehouse_id, order_id, line_no, sku_id, qty, unit_price, discount_pct, vat_pct)
            VALUES (${companyId}, ${warehouseId}, ${orderId}, ${i + 1}, ${l.skuId}, ${l.qty}::numeric, ${l.unitPrice}::numeric,
              ${l.discountPct}::numeric, ${VAT_PCT}::numeric)`,
      );
    }
  }
}
