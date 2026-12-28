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
  type CreatePriceTableInput,
  type CreateSalesOrderInput,
  type CustomerContact,
  type CustomerQuery,
  type CustomerVisitInput,
  type ReplaceSalesLinesInput,
  type SalesArticleQuery,
  type SalesOrderQuery,
  StockArticleQuery,
  type UpdateCustomerInput,
  type UpdatePriceTableInput,
  VAT_RATE,
} from '@autolemon/contracts';
import { Conflict, NotFound, ValidationFailed } from '../common/errors.js';
import type { Database, TenantScope, Tx } from '../db/database.js';
import { one, row, rows } from '../db/database.js';
import { type Actor, companyScope, hasPermission, requireAdmin, requirePermission, warehouseScope } from '../platform/authz/actor.js';
import type { FieldCrypto } from '../platform/crypto/field-crypto.js';
import type { OutboundService } from '../wms/outbound.service.js';
import type { SkuService } from '../wms/sku.service.js';
import type { StockService } from '../wms/stock.service.js';

type Line = z.infer<typeof CreateSalesOrderInput>['lines'][number];

/** IVA in percent as stored on each line (23.00). */
const VAT_PCT = (Number(VAT_RATE) * 100).toFixed(2);

/**
 * Net amount, core deposit (casco, ADR-0041), IVA and total of one line, rounded to cents
 * (alias `l` = sales_order_lines). IVA is charged on goods plus deposit — to be confirmed with
 * the company's accountant before any invoicing (docs/NEXT_TASKS.md).
 */
const NET = sql`round(l.qty * l.unit_price * (1 - l.discount_pct / 100), 2)`;
const CORE = sql`coalesce(round(l.qty * l.core_unit_value, 2), 0.00)`;
const VAT = sql`round((${NET} + ${CORE}) * l.vat_pct / 100, 2)`;
const TOTALS = sql`SELECT count(*)::int AS lines, coalesce(sum(${NET}), 0)::text AS net, coalesce(sum(${CORE}), 0)::text AS core,
  coalesce(sum(${VAT}), 0)::text AS vat, coalesce(sum(${NET} + ${CORE} + ${VAT}), 0)::text AS total
  FROM sales_order_lines l WHERE l.order_id = o.id`;
/** Totals of order `o` (lateral subquery), for other Sales services. */
export const ORDER_TOTALS = TOTALS;

/**
 * Users who may be a customer's salesperson: not disabled (an invited seller can be assigned
 * before their first sign-in) and administrators or holders of sales.view.
 */
const SALESPEOPLE = sql`SELECT u.id, u.display_name AS name FROM users u
  WHERE u.company_id = app_company() AND u.status IN ('ACTIVE', 'INVITED')
    AND (u.role = 'ADMIN' OR EXISTS (SELECT 1 FROM user_permissions up WHERE up.user_id = u.id AND up.permission = 'sales.view'))`;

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

  // ---------------------------------------------------------------- price tables and salespeople

  /** Price tables (active first) with how many customers use each. */
  async priceTables(actor: Actor) {
    requirePermission(actor, 'sales.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT p.id, p.name, p.discount_pct::text AS "discountPct", p.active,
              (SELECT count(*)::int FROM customers c WHERE c.price_table_id = p.id) AS customers
            FROM price_tables p ORDER BY p.active DESC, p.name_norm`,
      ),
    );
  }

  /** New price table. Commercial policy: administrators only (like margins, ADR-0035). */
  async createPriceTable(actor: Actor, input: z.infer<typeof CreatePriceTableInput>) {
    requireAdmin(actor);
    return this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string }>(
        tx,
        sql`INSERT INTO price_tables (company_id, name, discount_pct) VALUES (${actor.companyId}, ${input.name}, ${input.discountPct}::numeric)
            RETURNING id`,
      ),
    );
  }

  /** Price table change (administrators only). New orders use the new discount; existing ones keep theirs. */
  async updatePriceTable(actor: Actor, id: string, input: z.infer<typeof UpdatePriceTableInput>) {
    requireAdmin(actor);
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const r = await row<{ id: string }>(
        tx,
        sql`UPDATE price_tables SET name = coalesce(${input.name ?? null}, name),
              discount_pct = coalesce(${input.discountPct ?? null}::numeric, discount_pct),
              active = coalesce(${input.active ?? null}::boolean, active), updated_at = now()
            WHERE id = ${id} RETURNING id`,
      );
      if (!r) throw new NotFound('Tabela de preços');
      return r;
    });
  }

  /** People who can be a customer's salesperson (see SALESPEOPLE). */
  async salespeople(actor: Actor) {
    requirePermission(actor, 'sales.view');
    return this.database.tenantTx(companyScope(actor), (tx) => rows(tx, sql`${SALESPEOPLE} ORDER BY u.display_name`));
  }

  // ---------------------------------------------------------------- customers (company-wide)

  /** Customers by name, number, NIF or city, optionally of one salesperson (no contact details). */
  async customers(actor: Actor, f: z.infer<typeof CustomerQuery>) {
    requirePermission(actor, 'sales.view');
    const like = f.q ? `%${f.q.toUpperCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT c.id, c.number, c.kind, c.name, c.tax_id AS "taxId", c.country, c.region, c.city, c.active,
              c.invoice_type AS "invoiceType", c.payment_days AS "paymentDays",
              p.id AS "priceTableId", p.name AS "priceTable", coalesce(p.discount_pct, 0)::text AS "discountPct",
              u.id AS "salespersonId", u.display_name AS salesperson
            FROM customers c LEFT JOIN price_tables p ON p.id = c.price_table_id LEFT JOIN users u ON u.id = c.salesperson_id
            WHERE (${f.includeInactive ?? false} OR c.active)
              AND (${f.salespersonId ?? null}::uuid IS NULL OR c.salesperson_id = ${f.salespersonId ?? null})
              AND (${like}::text IS NULL OR c.name_norm LIKE ${like} OR c.number LIKE ${like} OR c.tax_id LIKE ${like}
                   OR upper(c.city) LIKE ${like})
            ORDER BY c.name_norm LIMIT ${f.limit}`,
      ),
    );
  }

  /**
   * One customer: master data, decrypted contact, commercial terms and activity — last visit,
   * last purchase, last payment and spend per calendar year (Europe/Lisbon). Purchases are
   * confirmed orders of every warehouse; only totals, numbers and dates leave this method.
   */
  async customer(actor: Actor, id: string) {
    requirePermission(actor, 'sales.view');
    const c = await this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string; contact_enc: string | null } & Record<string, unknown>>(
        tx,
        sql`SELECT c.id, c.number, c.kind, c.name, c.tax_id AS "taxId", c.country, c.region, c.city, c.note, c.active,
              c.invoice_type AS "invoiceType", c.payment_days AS "paymentDays", c.credit_limit::text AS "creditLimit",
              c.created_at AS "createdAt", c.erased_at AS "erasedAt", c.contact_enc,
              CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'name', p.name, 'discountPct', p.discount_pct::text) END
                AS "priceTable",
              CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'name', u.display_name) END AS salesperson,
              (SELECT json_build_object('visitedOn', v.visited_on::text, 'note', v.note, 'by', vu.display_name)
                 FROM customer_visits v JOIN users vu ON vu.id = v.user_id WHERE v.customer_id = c.id
                 ORDER BY v.visited_on DESC, v.created_at DESC LIMIT 1) AS "lastVisit"
            FROM customers c LEFT JOIN price_tables p ON p.id = c.price_table_id LEFT JOIN users u ON u.id = c.salesperson_id
            WHERE c.id = ${id}`,
        'Cliente',
      ),
    );
    // Orders are warehouse-scoped; a customer's purchases span every warehouse (aggregates only).
    const activity = await this.database.tenantTx({ companyId: actor.companyId, whScope: '*' }, async (tx) => ({
      lastPurchase:
        (await row(
          tx,
          sql`SELECT o.number, o.confirmed_at AS "at", t.total FROM sales_orders o CROSS JOIN LATERAL (${TOTALS}) t
            WHERE o.customer_id = ${id} AND o.status = 'CONFIRMED' ORDER BY o.confirmed_at DESC LIMIT 1`,
        )) ?? null,
      spentByYear: await rows<{ year: number; total: string; orders: number }>(
        tx,
        sql`SELECT extract(year FROM o.confirmed_at AT TIME ZONE 'Europe/Lisbon')::int AS year,
              sum(t.total::numeric)::text AS total, count(*)::int AS orders
            FROM sales_orders o CROSS JOIN LATERAL (${TOTALS}) t
            WHERE o.customer_id = ${id} AND o.status = 'CONFIRMED' GROUP BY 1 ORDER BY 1 DESC`,
      ),
      // Goods returned (ADR-0042), credit due until a credit note can be issued.
      returnsCreditDue: (
        await one<{ v: string }>(tx, sql`SELECT coalesce(sum(credit_due), 0)::text AS v FROM sales_returns WHERE customer_id = ${id}`)
      ).v,
      // Cores still to come back, and credit due for those that did (no credit note exists yet).
      cores: await one<{ pendingQty: string; pendingValue: string; creditDue: string }>(
        tx,
        sql`SELECT coalesce(sum(qty - qty_returned) FILTER (WHERE status = 'OPEN'), 0)::text AS "pendingQty",
              coalesce(sum(round((qty - qty_returned) * unit_value, 2)) FILTER (WHERE status = 'OPEN'), 0)::text AS "pendingValue",
              coalesce(sum(credit_due), 0)::text AS "creditDue"
            FROM core_deposits WHERE customer_id = ${id} AND status <> 'CANCELLED'`,
      ),
    }));
    const { contact_enc, ...rest } = c;
    const contact = contact_enc
      ? JSON.parse(
          await this.crypto.decrypt({ companyId: actor.companyId, table: 'customers', recordId: id, field: 'contact' }, contact_enc),
        )
      : {};
    const year = Number(new Date().toLocaleString('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric' }));
    return {
      ...rest,
      contact,
      ...activity,
      spentThisYear: activity.spentByYear.find((y) => y.year === year)?.total ?? '0',
      // Payments arrive with the invoicing module; nothing records them yet.
      lastPayment: null,
    };
  }

  /** Creates a customer (number CLI-GERAL-000001…; country PT and Fatura-Recibo by default). */
  async createCustomer(actor: Actor, input: z.infer<typeof CreateCustomerInput>) {
    requirePermission(actor, 'sales.manage');
    const id = randomUUID();
    const enc = await this.encryptContact(actor, id, input.contact);
    const type = input.invoiceType ?? 'FATURA_RECIBO';
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await this.checkLinks(tx, input);
      const number = await nextNumber(tx, actor.companyId, 'GERAL', 'CLI');
      await tx.execute(
        sql`INSERT INTO customers (id, company_id, number, kind, name, tax_id, contact_enc, country, region, city, price_table_id,
              salesperson_id, credit_limit, invoice_type, payment_days, note)
            VALUES (${id}, ${actor.companyId}, ${number}, ${input.kind}, ${input.name}, ${input.taxId ?? null}, ${enc},
              ${input.country ?? 'PT'}, ${input.region || null}, ${input.city || null}, ${input.priceTableId ?? null},
              ${input.salespersonId ?? null}, ${input.creditLimit ?? null}::numeric, ${type},
              ${type === 'FATURA' ? (input.paymentDays ?? 30) : null}::int, ${input.note ?? null})`,
      );
      return { id, number };
    });
  }

  /** Changes a customer; omitted fields stay as they are, `null` clears links and values. */
  async updateCustomer(actor: Actor, id: string, input: z.infer<typeof UpdateCustomerInput>) {
    requirePermission(actor, 'sales.manage');
    const enc = input.contact === undefined ? undefined : await this.encryptContact(actor, id, input.contact);
    const keep = (v: unknown) => v === undefined;
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await this.checkLinks(tx, input);
      const r = await row<{ id: string }>(
        tx,
        sql`UPDATE customers SET
              kind = coalesce(${input.kind ?? null}, kind),
              name = coalesce(${input.name ?? null}, name),
              tax_id = CASE WHEN ${keep(input.taxId)} THEN tax_id ELSE ${input.taxId ?? null} END,
              contact_enc = CASE WHEN ${keep(enc)} THEN contact_enc ELSE ${enc ?? null} END,
              country = coalesce(${input.country ?? null}, country),
              region = CASE WHEN ${keep(input.region)} THEN region ELSE ${input.region || null} END,
              city = CASE WHEN ${keep(input.city)} THEN city ELSE ${input.city || null} END,
              price_table_id = CASE WHEN ${keep(input.priceTableId)} THEN price_table_id ELSE ${input.priceTableId ?? null}::uuid END,
              salesperson_id = CASE WHEN ${keep(input.salespersonId)} THEN salesperson_id ELSE ${input.salespersonId ?? null}::uuid END,
              credit_limit = CASE WHEN ${keep(input.creditLimit)} THEN credit_limit ELSE ${input.creditLimit ?? null}::numeric END,
              invoice_type = coalesce(${input.invoiceType ?? null}, invoice_type),
              payment_days = CASE WHEN coalesce(${input.invoiceType ?? null}, invoice_type) = 'FATURA'
                               THEN coalesce(${input.paymentDays ?? null}::int, payment_days, 30) ELSE NULL END,
              note = CASE WHEN ${keep(input.note)} THEN note ELSE ${input.note ?? null} END,
              active = coalesce(${input.active ?? null}::boolean, active),
              updated_at = now()
            WHERE id = ${id} RETURNING id`,
      );
      if (!r) throw new NotFound('Cliente');
      return { id };
    });
  }

  /** Visits to a customer, newest first. */
  async visits(actor: Actor, customerId: string) {
    requirePermission(actor, 'sales.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT v.id, v.visited_on::text AS "visitedOn", v.note, u.display_name AS "by", v.created_at AS "createdAt"
            FROM customer_visits v JOIN users u ON u.id = v.user_id
            WHERE v.customer_id = ${customerId} ORDER BY v.visited_on DESC, v.created_at DESC LIMIT 200`,
      ),
    );
  }

  /** Records a visit to a customer, made by the caller. */
  async addVisit(actor: Actor, customerId: string, input: z.infer<typeof CustomerVisitInput>) {
    requirePermission(actor, 'sales.manage');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await one(tx, sql`SELECT id FROM customers WHERE id = ${customerId}`, 'Cliente');
      return one<{ id: string }>(
        tx,
        sql`INSERT INTO customer_visits (company_id, customer_id, visited_on, user_id, note)
            VALUES (${actor.companyId}, ${customerId}, ${input.visitedOn}::date, ${actor.userId}, ${input.note}) RETURNING id`,
      );
    });
  }

  /** Refuses an inactive price table, and a salesperson who cannot sell (see SALESPEOPLE). */
  private async checkLinks(tx: Tx, input: { priceTableId?: string | null; salespersonId?: string | null }) {
    if (input.priceTableId) {
      const p = await row<{ active: boolean }>(tx, sql`SELECT active FROM price_tables WHERE id = ${input.priceTableId}`);
      if (!p) throw new NotFound('Tabela de preços');
      if (!p.active) throw new Conflict('Tabela de preços desativada', 'PRICE_TABLE_INACTIVE');
    }
    if (input.salespersonId && !(await row(tx, sql`${SALESPEOPLE} AND u.id = ${input.salespersonId}`))) {
      throw new ValidationFailed(
        [{ path: 'salespersonId' }],
        'O comercial tem de ser um utilizador da empresa, não desativado, com acesso a Vendas',
      );
    }
  }

  private async encryptContact(actor: Actor, id: string, contact: z.infer<typeof CustomerContact> | undefined) {
    const clean = Object.fromEntries(Object.entries(contact ?? {}).filter(([, v]) => v));
    if (Object.keys(clean).length === 0) return null;
    return this.crypto.encrypt({ companyId: actor.companyId, table: 'customers', recordId: id, field: 'contact' }, JSON.stringify(clean));
  }

  // ---------------------------------------------------------------- orders (per warehouse)

  /**
   * Articles for an order line: reference, brand, description, free stock here (from the WMS
   * stock screen query) and the sale price with and without IVA.
   */
  async articles(actor: Actor, warehouseId: string, f: z.infer<typeof SalesArticleQuery>) {
    requirePermission(actor, 'sales.view');
    const found = (await this.stock.articles(actor, warehouseId, { ...StockArticleQuery.parse({ limit: f.limit }), ...f })) as Array<{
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
              c.id AS "customerId", c.number AS "customerNumber", c.name AS "customerName", v.plate, t.lines, t.net, t.vat, t.total
            FROM sales_orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN vehicles v ON v.id = o.vehicle_id
            CROSS JOIN LATERAL (${TOTALS}) t
            WHERE o.warehouse_id = ${warehouseId}
              AND (${f.status ?? null}::text IS NULL OR o.status = ${f.status ?? null})
              AND (${f.customerId ?? null}::uuid IS NULL OR o.customer_id = ${f.customerId ?? null})
              AND (${like}::text IS NULL OR o.number LIKE ${like} OR c.name_norm LIKE ${like}
                OR replace(v.plate, '-', '') LIKE replace(${like}, '-', ''))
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
              CASE WHEN v.id IS NOT NULL THEN json_build_object('id', v.id, 'plate', v.plate, 'vin', v.vin, 'make', v.make, 'model', v.model,
                'year', v.year) END AS vehicle,
              t.lines AS "lineCount", t.net, t.core, t.vat, t.total
            FROM sales_orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN vehicles v ON v.id = o.vehicle_id
            CROSS JOIN LATERAL (${TOTALS}) t
            WHERE o.id = ${id} AND o.warehouse_id = ${warehouseId}`,
        'Encomenda',
      );
      const lines = await rows(
        tx,
        sql`SELECT l.id, l.line_no AS "lineNo", l.sku_id AS "skuId", s.code, s.brand, s.description, l.qty::text AS qty,
              l.unit_price::text AS "unitPrice", l.discount_pct::text AS "discountPct", l.vat_pct::text AS "vatPct",
              l.core_unit_value::text AS "coreUnitValue", ${NET}::text AS net, ${CORE}::text AS core, ${VAT}::text AS vat,
              (${NET} + ${CORE} + ${VAT})::text AS total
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
        sql`INSERT INTO sales_orders (id, company_id, warehouse_id, number, customer_id, vehicle_id, status, note, created_by)
            VALUES (${id}, ${actor.companyId}, ${warehouseId}, ${number}, ${input.customerId}, ${input.vehicleId ?? null}, 'DRAFT',
              ${input.note ?? null}, ${actor.userId})`,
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
      if (done) {
        // One core deposit per line sold with a core, with the company's core options of now:
        // later changes of those options never touch this deposit (ADR-0041).
        await tx.execute(
          sql`INSERT INTO core_deposits (company_id, warehouse_id, order_id, line_no, customer_id, sku_id, qty, unit_value,
                supplier_returns, partial_credit, status)
              SELECT l.company_id, l.warehouse_id, l.order_id, l.line_no, o.customer_id, l.sku_id, l.qty, l.core_unit_value,
                coalesce(st.core_supplier_returns, false), coalesce(st.core_partial_credit, false), 'OPEN'
              FROM sales_order_lines l JOIN sales_orders o ON o.id = l.order_id LEFT JOIN sales_settings st ON st.company_id = l.company_id
              WHERE l.order_id = ${id} AND l.core_unit_value IS NOT NULL
              ON CONFLICT (order_id, line_no) DO NOTHING`,
        );
        return;
      }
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
    const returned = await this.database.tenantTx(scope, (tx) =>
      row(tx, sql`SELECT 1 FROM core_deposits WHERE order_id = ${id} AND qty_returned > 0 LIMIT 1`),
    );
    if (returned) throw new Conflict('Já foram devolvidos cascos desta encomenda: não pode ser anulada', 'CORES_RETURNED');
    // A request the warehouse already cancelled needs no second cancel; a dispatched one refuses.
    if (o.outbound_id && (await this.outbound.get(actor, warehouseId, o.outbound_id)).status !== 'CANCELLED') {
      await this.outbound.cancel(actor, warehouseId, o.outbound_id, `so-x-${id}`);
    }
    await this.database.tenantTx(scope, async (tx) => {
      await tx.execute(sql`UPDATE sales_orders SET status = 'CANCELLED', cancelled_at = now() WHERE id = ${id} AND status <> 'CANCELLED'`);
      await tx.execute(
        sql`UPDATE core_deposits SET status = 'CANCELLED', closed_at = now() WHERE order_id = ${id} AND status = 'OPEN' AND qty_returned = 0`,
      );
    });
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

  /**
   * Resolves default prices (the article's sale price) and discounts (the customer's active price
   * table, 0 without one); refuses inactive customers and unpriced articles.
   */
  private async priceLines(actor: Actor, scope: TenantScope, customerId: string, lines: Line[]) {
    const c = await this.database.tenantTx(scope, (tx) =>
      row<{ discount: string; active: boolean }>(
        tx,
        sql`SELECT coalesce(p.discount_pct, 0)::text AS discount, c.active
            FROM customers c LEFT JOIN price_tables p ON p.id = c.price_table_id AND p.active WHERE c.id = ${customerId}`,
      ),
    );
    if (!c) throw new NotFound('Cliente');
    if (!c.active) throw new Conflict('Cliente desativado', 'CUSTOMER_INACTIVE');
    const ids = [...new Set(lines.map((l) => l.skuId))];
    const prices = await this.skus.salePrices(actor, ids);
    const cores = new Map(
      (
        await this.database.tenantTx(scope, (tx) =>
          rows<{ skuId: string; value: string }>(
            tx,
            sql`SELECT sku_id AS "skuId", value::text FROM core_values WHERE sku_id IN (${sql.join(
              ids.map((x) => sql`${x}::uuid`),
              sql`, `,
            )})`,
          ),
        )
      ).map((c) => [c.skuId, c.value]),
    );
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
      coreUnitValue: cores.get(l.skuId) ?? null,
    }));
  }

  private async insertLines(
    tx: Tx,
    companyId: string,
    warehouseId: string,
    orderId: string,
    lines: Array<{ skuId: string; qty: string; unitPrice: string; discountPct: string; coreUnitValue: string | null }>,
  ) {
    for (const [i, l] of lines.entries()) {
      await tx.execute(
        sql`INSERT INTO sales_order_lines (company_id, warehouse_id, order_id, line_no, sku_id, qty, unit_price, discount_pct, vat_pct,
              core_unit_value)
            VALUES (${companyId}, ${warehouseId}, ${orderId}, ${i + 1}, ${l.skuId}, ${l.qty}::numeric, ${l.unitPrice}::numeric,
              ${l.discountPct}::numeric, ${VAT_PCT}::numeric, ${l.coreUnitValue}::numeric)`,
      );
    }
  }
}
