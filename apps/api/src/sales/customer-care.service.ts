/**
 * @file Sales after the sale (ADR-0042): customer returns of goods, the customer's personal
 * data (export and erasure, RGPD) and the Sales figures of the administrator dashboard.
 * @module sales
 *
 * Returns: units of a confirmed order that already left the warehouse come back as a WMS
 * return (inspection node; the warehouse decides saleable / quarantine / damaged / scrap) and
 * their value with IVA becomes credit due ("por emitir") — a credit note needs invoicing.
 *
 * Erasure anonymises the customer (name, NIF, contact, address, note), deletes visit notes and
 * unlinks searches and vehicles. The record and its internal orders stay (numbers, amounts),
 * attached to "Cliente apagado". It is refused while cores or credit are still owed to the
 * customer, because nobody could then be credited.
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { SalesReturnInput } from '@autolemon/contracts';
import { Conflict, ValidationFailed } from '../common/errors.js';
import type { Database } from '../db/database.js';
import { one, row, rows } from '../db/database.js';
import type { AuditService } from '../platform/audit/audit.service.js';
import { type Actor, requireAdmin, requirePermission, requireStepUp, warehouseScope } from '../platform/authz/actor.js';
import type { OutboundService } from '../wms/outbound.service.js';
import type { ReturnsService } from '../wms/returns.service.js';
import { ORDER_TOTALS, type SalesService } from './sales.service.js';

const ALL = (actor: Actor) => ({ companyId: actor.companyId, whScope: '*' as const });

/** Returns of goods, personal-data export/erasure and the Sales dashboard figures. */
export class CustomerCareService {
  constructor(
    private readonly database: Database,
    private readonly sales: SalesService,
    private readonly outbound: OutboundService,
    private readonly wmsReturns: ReturnsService,
    private readonly audit: AuditService,
    private readonly stepUpMinutes: number,
  ) {}

  /**
   * Records goods brought back from a dispatched order. Per line, at most what was ordered minus
   * earlier returns; per article, at most what the warehouse dispatched minus earlier returns.
   */
  async createReturn(actor: Actor, warehouseId: string, orderId: string, input: z.infer<typeof SalesReturnInput>) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    const o = await this.database.tenantTx(scope, (tx) =>
      one<{ status: string; outboundId: string | null; customerId: string; number: string; whCode: string }>(
        tx,
        sql`SELECT o.status, o.outbound_id AS "outboundId", o.customer_id AS "customerId", o.number, w.code AS "whCode"
            FROM sales_orders o JOIN warehouses w ON w.id = o.warehouse_id WHERE o.id = ${orderId} AND o.warehouse_id = ${warehouseId}`,
        'Encomenda',
      ),
    );
    if (o.status !== 'CONFIRMED' || !o.outboundId) throw new Conflict('Só se devolvem artigos de encomendas confirmadas', 'INVALID_STATE');
    const wms = await this.outbound.get(actor, warehouseId, o.outboundId);
    const dispatched = new Map<string, number>();
    for (const l of wms.lines as Array<{ skuId: string; qtyDispatched: string }>) {
      dispatched.set(l.skuId, (dispatched.get(l.skuId) ?? 0) + Number(l.qtyDispatched));
    }
    const { lines, returned } = await this.database.tenantTx(scope, async (tx) => ({
      lines: await rows<{ lineNo: number; skuId: string; qty: string; total: string }>(
        tx,
        sql`SELECT l.line_no AS "lineNo", l.sku_id AS "skuId", l.qty::text AS qty,
              round(round(l.qty * l.unit_price * (1 - l.discount_pct / 100), 2) * (1 + l.vat_pct / 100), 2)::text AS total
            FROM sales_order_lines l WHERE l.order_id = ${orderId}`,
      ),
      returned: await rows<{ lineNo: number; skuId: string; qty: string }>(
        tx,
        sql`SELECT rl.order_line_no AS "lineNo", rl.sku_id AS "skuId", sum(rl.qty)::text AS qty
            FROM sales_return_lines rl JOIN sales_returns r ON r.id = rl.return_id WHERE r.order_id = ${orderId} GROUP BY 1, 2`,
      ),
    }));
    const backByLine = new Map(returned.map((r) => [r.lineNo, Number(r.qty)]));
    const backBySku = new Map<string, number>();
    for (const r of returned) backBySku.set(r.skuId, (backBySku.get(r.skuId) ?? 0) + Number(r.qty));
    const priced = input.lines.map((i) => {
      const l = lines.find((x) => x.lineNo === i.lineNo);
      if (!l) throw new ValidationFailed([{ path: 'lines', lineNo: i.lineNo }], `A encomenda não tem a linha ${i.lineNo}`);
      const qty = Number(i.qty);
      backBySku.set(l.skuId, (backBySku.get(l.skuId) ?? 0) + qty);
      if (qty > Number(l.qty) - (backByLine.get(l.lineNo) ?? 0) + 1e-9) {
        throw new ValidationFailed(
          [{ path: 'lines', lineNo: i.lineNo }],
          `Linha ${i.lineNo}: mais do que o encomendado ainda por devolver`,
        );
      }
      if (backBySku.get(l.skuId)! > (dispatched.get(l.skuId) ?? 0) + 1e-9) {
        throw new ValidationFailed([{ path: 'lines', lineNo: i.lineNo }], `Linha ${i.lineNo}: mais do que o armazém expediu`);
      }
      return { ...i, skuId: l.skuId, value: ((Number(l.total) * qty) / Number(l.qty)).toFixed(2) };
    });
    // shortcut: the WMS return and the Sales record are two transactions; two people returning the
    // same order at the same moment could both pass the checks above. Lock across both if it matters.
    const wmsReturn = await this.wmsReturns.create(actor, warehouseId, `sr-${randomUUID()}`, {
      externalRef: o.number,
      inspectionNodeId: input.inspectionNodeId,
      lines: priced.map((p) => ({ skuId: p.skuId, qty: p.qty })),
    });
    const credit = priced.reduce((s, p) => s + Math.round(Number(p.value) * 100), 0) / 100;
    return this.database.tenantTx(scope, async (tx) => {
      const seq = await one<{ v: string }>(
        tx,
        sql`INSERT INTO doc_sequences (company_id, scope, doc_type, next_value) VALUES (${actor.companyId}, ${o.whCode}, 'DVC', 2)
            ON CONFLICT (company_id, scope, doc_type) DO UPDATE SET next_value = doc_sequences.next_value + 1
            RETURNING (next_value - 1)::text AS v`,
      );
      const number = `DVC-${o.whCode}-${seq.v.padStart(6, '0')}`;
      const r = await one<{ id: string }>(
        tx,
        sql`INSERT INTO sales_returns (company_id, warehouse_id, number, order_id, customer_id, wms_return_id, credit_due, note, created_by)
            VALUES (${actor.companyId}, ${warehouseId}, ${number}, ${orderId}, ${o.customerId}, ${wmsReturn.id}, ${credit.toFixed(2)}::numeric,
              ${input.note ?? null}, ${actor.userId})
            RETURNING id`,
      );
      for (const p of priced) {
        await tx.execute(
          sql`INSERT INTO sales_return_lines (company_id, warehouse_id, return_id, order_line_no, sku_id, qty, value)
              VALUES (${actor.companyId}, ${warehouseId}, ${r.id}, ${p.lineNo}, ${p.skuId}, ${p.qty}::numeric, ${p.value}::numeric)`,
        );
      }
      return { id: r.id, number, wmsReturnNumber: wmsReturn.number, creditDue: credit.toFixed(2) };
    });
  }

  /** Returns of one order, with lines. */
  async returns(actor: Actor, warehouseId: string, orderId: string) {
    requirePermission(actor, 'sales.view');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    return this.database.tenantTx(scope, (tx) =>
      rows(
        tx,
        sql`SELECT r.id, r.number, r.created_at AS "createdAt", r.credit_due::text AS "creditDue", r.note, u.display_name AS "by",
              wr.number AS "wmsReturnNumber", wr.status AS "wmsStatus",
              (SELECT json_agg(json_build_object('lineNo', rl.order_line_no, 'code', s.code, 'qty', rl.qty::text, 'value', rl.value::text)
                 ORDER BY rl.order_line_no) FROM sales_return_lines rl JOIN skus s ON s.id = rl.sku_id WHERE rl.return_id = r.id) AS lines
            FROM sales_returns r JOIN users u ON u.id = r.created_by JOIN returns wr ON wr.id = r.wms_return_id
            WHERE r.order_id = ${orderId} AND r.warehouse_id = ${warehouseId} ORDER BY r.created_at`,
      ),
    );
  }

  /** Everything held about a customer, as JSON (administrators, recent step-up, audited). */
  async exportCustomer(actor: Actor, id: string) {
    requireAdmin(actor, 'Só administradores exportam dados pessoais');
    requireStepUp(actor, 'customer.export', this.stepUpMinutes);
    const record = await this.sales.customer(actor, id);
    const data = await this.database.tenantTx(ALL(actor), async (tx) => ({
      visits: await rows(
        tx,
        sql`SELECT v.visited_on::text AS "visitedOn", v.note, u.display_name AS "by" FROM customer_visits v JOIN users u ON u.id = v.user_id
            WHERE v.customer_id = ${id} ORDER BY v.visited_on`,
      ),
      orders: await rows(
        tx,
        sql`SELECT o.number, o.status, o.created_at AS "createdAt", o.confirmed_at AS "confirmedAt", v.plate,
              (SELECT json_agg(json_build_object('code', s.code, 'description', s.description, 'qty', l.qty::text,
                 'unitPrice', l.unit_price::text, 'discountPct', l.discount_pct::text) ORDER BY l.line_no)
               FROM sales_order_lines l JOIN skus s ON s.id = l.sku_id WHERE l.order_id = o.id) AS lines
            FROM sales_orders o LEFT JOIN vehicles v ON v.id = o.vehicle_id WHERE o.customer_id = ${id} ORDER BY o.created_at`,
      ),
      vehicleSearches: await rows(
        tx,
        sql`SELECT s.created_at AS "createdAt", s.query_type AS "queryType", s.query, s.outcome, v.make, v.model, v.year
            FROM vehicle_searches s LEFT JOIN vehicles v ON v.id = s.vehicle_id WHERE s.customer_id = ${id} ORDER BY s.created_at`,
      ),
      cores: await rows(
        tx,
        sql`SELECT d.created_at AS "createdAt", s.code, d.qty::text AS qty, d.qty_returned::text AS "qtyReturned",
              d.unit_value::text AS "unitValue", d.credit_due::text AS "creditDue", d.status
            FROM core_deposits d JOIN skus s ON s.id = d.sku_id WHERE d.customer_id = ${id} ORDER BY d.created_at`,
      ),
      returns: await rows(
        tx,
        sql`SELECT number, created_at AS "createdAt", credit_due::text AS "creditDue", note FROM sales_returns
            WHERE customer_id = ${id} ORDER BY created_at`,
      ),
    }));
    await this.audit.record({
      companyId: actor.companyId,
      actorUserId: actor.userId,
      action: 'sales.customer.export',
      resourceType: 'customer',
      resourceId: id,
      outcome: 'SUCCESS',
      requestId: actor.requestId,
      clientIp: actor.clientIp,
    });
    return { exportedAt: new Date().toISOString(), customer: record, ...data };
  }

  /** Erases a customer's personal data (administrators, recent step-up, audited). */
  async eraseCustomer(actor: Actor, id: string) {
    requireAdmin(actor, 'Só administradores apagam dados pessoais');
    requireStepUp(actor, 'customer.erase', this.stepUpMinutes);
    const done = await this.database.tenantTx(ALL(actor), async (tx) => {
      const c = await one<{ number: string; erasedAt: string | null }>(
        tx,
        sql`SELECT number, erased_at AS "erasedAt" FROM customers WHERE id = ${id} FOR UPDATE`,
        'Cliente',
      );
      if (c.erasedAt) throw new Conflict('Os dados deste cliente já foram apagados', 'ALREADY_ERASED');
      const owed = await row(
        tx,
        sql`SELECT 1 WHERE EXISTS (SELECT 1 FROM core_deposits WHERE customer_id = ${id} AND (status = 'OPEN' OR credit_due > 0))
              OR EXISTS (SELECT 1 FROM sales_returns WHERE customer_id = ${id} AND credit_due > 0)
              OR EXISTS (SELECT 1 FROM sales_orders WHERE customer_id = ${id} AND status = 'DRAFT')`,
      );
      if (owed) {
        throw new Conflict(
          'Este cliente tem cascos por devolver, crédito por emitir ou encomendas em rascunho: resolva-os antes de apagar os dados',
          'CUSTOMER_HAS_OPEN_ITEMS',
        );
      }
      await tx.execute(
        sql`UPDATE customers SET name = ${`Cliente apagado ${c.number}`}, tax_id = NULL, contact_enc = NULL, note = NULL, city = NULL,
              region = NULL, active = false, erased_at = now(), updated_at = now() WHERE id = ${id}`,
      );
      const visits = await tx.execute(sql`DELETE FROM customer_visits WHERE customer_id = ${id}`);
      const searches = await tx.execute(sql`UPDATE vehicle_searches SET customer_id = NULL WHERE customer_id = ${id}`);
      await tx.execute(sql`UPDATE sales_orders SET vehicle_id = NULL WHERE customer_id = ${id} AND vehicle_id IS NOT NULL`);
      return { visits: visits.rowCount ?? 0, searches: searches.rowCount ?? 0 };
    });
    await this.audit.record({
      companyId: actor.companyId,
      actorUserId: actor.userId,
      action: 'sales.customer.erase',
      resourceType: 'customer',
      resourceId: id,
      outcome: 'SUCCESS',
      requestId: actor.requestId,
      clientIp: actor.clientIp,
      details: done,
    });
    return { erased: id, ...done };
  }

  /** Sales figures for the administrator dashboard (all warehouses, Europe/Lisbon months). */
  async dashboard(actor: Actor) {
    requireAdmin(actor);
    return this.database.tenantTx(ALL(actor), async (tx) => {
      const month = sql`date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon')`;
      const confirmed = sql`(SELECT o.confirmed_at AT TIME ZONE 'Europe/Lisbon' AS at, o.customer_id, t.total::numeric AS total
        FROM sales_orders o CROSS JOIN LATERAL (${ORDER_TOTALS}) t WHERE o.status = 'CONFIRMED')`;
      return {
        thisMonth: await one<{ orders: number; total: string }>(
          tx,
          sql`SELECT count(*)::int AS orders, coalesce(sum(total), 0)::text AS total FROM ${confirmed} c WHERE c.at >= ${month}`,
        ),
        drafts: (await one<{ n: number }>(tx, sql`SELECT count(*)::int AS n FROM sales_orders WHERE status = 'DRAFT'`)).n,
        byMonth: await rows<{ month: string; orders: number; total: string }>(
          tx,
          sql`SELECT to_char(m, 'YYYY-MM') AS month, count(c.at)::int AS orders, coalesce(sum(c.total), 0)::text AS total
              FROM generate_series(${month} - interval '5 months', ${month}, interval '1 month') m
              LEFT JOIN ${confirmed} c ON date_trunc('month', c.at) = m GROUP BY m ORDER BY m`,
        ),
        topCustomers: await rows<{ number: string; name: string; total: string }>(
          tx,
          sql`SELECT cu.number, cu.name, sum(c.total)::text AS total FROM ${confirmed} c JOIN customers cu ON cu.id = c.customer_id
              WHERE c.at >= date_trunc('year', now() AT TIME ZONE 'Europe/Lisbon') GROUP BY cu.id ORDER BY sum(c.total) DESC LIMIT 5`,
        ),
        credit: await one<{ coresPendingValue: string; coresCreditDue: string; returnsCreditDue: string }>(
          tx,
          sql`SELECT (SELECT coalesce(sum(round((qty - qty_returned) * unit_value, 2)), 0) FROM core_deposits WHERE status = 'OPEN')::text
                AS "coresPendingValue",
              (SELECT coalesce(sum(credit_due), 0) FROM core_deposits WHERE status <> 'CANCELLED')::text AS "coresCreditDue",
              (SELECT coalesce(sum(credit_due), 0) FROM sales_returns)::text AS "returnsCreditDue"`,
        ),
        vehicleSearchesThisMonth: (
          await one<{ n: number }>(
            tx,
            sql`SELECT count(*)::int AS n FROM vehicle_searches WHERE created_at AT TIME ZONE 'Europe/Lisbon' >= ${month}`,
          )
        ).n,
      };
    });
  }
}
