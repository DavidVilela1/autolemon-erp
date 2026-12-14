/**
 * @file Warehouse part of the administrator dashboard (ADR-0037): stock value and health per
 * warehouse, open work, 14-day flow of goods, 30-day throughput and catalogue readiness.
 * Company-wide, administrators only (stock value uses costs, which are admin-only, ADR-0035).
 * @module wms
 */
import { sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { one, rows } from '../db/database.js';
import { type Actor, companyScope, requireAdmin } from '../platform/authz/actor.js';
import { ALLOCATABLE_NODE_KINDS } from './inventory/engine.js';

/** Days shown in the flow-of-goods chart. */
export const FLOW_DAYS = 14;

/** Free/blocked quantities per warehouse and article (same "available" rule as the Stock screen). */
const POSITIONS = sql`SELECT p.warehouse_id, p.sku_id, sum(p.qty_on_hand) AS on_hand, sum(p.qty_reserved) AS reserved,
    coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status IN ('QUARANTINE', 'DAMAGED')), 0) AS blocked,
    coalesce(sum(p.qty_on_hand - p.qty_reserved) FILTER (
      WHERE p.stock_status = 'AVAILABLE' AND coalesce(n.kind, cn.kind) IN (${sql.join(
        ALLOCATABLE_NODE_KINDS.map((k) => sql`${k}`),
        sql`, `,
      )})), 0) AS available
  FROM stock_positions p
  LEFT JOIN storage_nodes n ON n.id = p.holder_node_id
  LEFT JOIN containers c ON c.id = p.holder_container_id
  LEFT JOIN storage_nodes cn ON cn.id = c.current_node_id
  GROUP BY p.warehouse_id, p.sku_id`;

/** Last known unit cost per article (latest costed receipt, as in the article master). */
const LAST_COST = sql`SELECT DISTINCT ON (l.sku_id) l.sku_id, l.unit_cost FROM inbound_lines l
  WHERE l.last_received_at IS NOT NULL AND l.unit_cost IS NOT NULL ORDER BY l.sku_id, l.last_received_at DESC`;

/** Read-only warehouse figures for the dashboard. */
export class WmsDashboard {
  constructor(private readonly database: Database) {}

  /** Company-wide warehouse overview. */
  async overview(actor: Actor) {
    requireAdmin(actor, 'dashboard_admin_only');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const warehouses = await rows<{ id: string; code: string; name: string; active: boolean }>(
        tx,
        sql`SELECT id, code, name, active FROM warehouses WHERE company_id = ${actor.companyId} ORDER BY code`,
      );
      const stock = await rows<{
        warehouseId: string;
        articles: number;
        units: string;
        reserved: string;
        blocked: string;
        value: string;
        withoutCost: number;
      }>(
        tx,
        sql`WITH pos AS (${POSITIONS}), cost AS (${LAST_COST})
            SELECT p.warehouse_id AS "warehouseId", count(*) FILTER (WHERE p.on_hand > 0)::int AS articles,
              sum(p.on_hand)::text AS units, sum(p.reserved)::text AS reserved, sum(p.blocked)::text AS blocked,
              round(coalesce(sum(p.on_hand * c.unit_cost), 0), 2)::text AS value,
              count(*) FILTER (WHERE p.on_hand > 0 AND c.unit_cost IS NULL)::int AS "withoutCost"
            FROM pos p LEFT JOIN cost c ON c.sku_id = p.sku_id GROUP BY p.warehouse_id`,
      );
      const minimum = await rows<{ warehouseId: string; low: number; out: number }>(
        tx,
        sql`WITH pos AS (${POSITIONS})
            SELECT m.warehouse_id AS "warehouseId",
              count(*) FILTER (WHERE p.available > 0 AND p.available <= m.min_qty)::int AS low,
              count(*) FILTER (WHERE coalesce(p.available, 0) <= 0)::int AS out
            FROM sku_min_stock m LEFT JOIN pos p ON p.warehouse_id = m.warehouse_id AND p.sku_id = m.sku_id
            WHERE m.min_qty > 0 GROUP BY m.warehouse_id`,
      );
      const work = await rows<{
        warehouseId: string;
        inbound: number;
        putaway: number;
        outbound: number;
        incomingTransfers: number;
        returns: number;
        countsToApprove: number;
      }>(
        tx,
        sql`SELECT w.id AS "warehouseId",
              (SELECT count(*)::int FROM inbound_orders o WHERE o.warehouse_id = w.id AND o.status IN ('DRAFT', 'OPEN', 'RECEIVING')) AS inbound,
              (SELECT count(*)::int FROM putaway_tasks t WHERE t.warehouse_id = w.id AND t.status = 'OPEN') AS putaway,
              (SELECT count(*)::int FROM outbound_orders o WHERE o.warehouse_id = w.id AND o.status IN ('DRAFT', 'ALLOCATED', 'IN_PROGRESS')) AS outbound,
              (SELECT count(*)::int FROM transfers t WHERE t.dest_warehouse_id = w.id AND t.status IN ('IN_TRANSIT', 'PARTIALLY_RECEIVED')) AS "incomingTransfers",
              (SELECT count(*)::int FROM returns r WHERE r.warehouse_id = w.id AND r.status = 'INSPECTION') AS returns,
              (SELECT count(*)::int FROM count_sessions c WHERE c.warehouse_id = w.id AND c.status = 'SUBMITTED') AS "countsToApprove"
            FROM warehouses w WHERE w.company_id = ${actor.companyId}`,
      );
      const flow = await rows<{ day: string; unitsIn: string; unitsOut: string; movements: number }>(
        tx,
        sql`WITH since AS (SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date - ${FLOW_DAYS - 1}::int AS d0),
            m AS (SELECT (t.created_at AT TIME ZONE 'Europe/Lisbon')::date AS day, t.id, t.txn_type, l.qty_delta
                  FROM inventory_transactions t JOIN inventory_ledger l ON l.txn_id = t.id, since
                  WHERE t.created_at >= (since.d0::timestamp AT TIME ZONE 'Europe/Lisbon'))
            SELECT d::date::text AS day,
              coalesce(sum(m.qty_delta) FILTER (WHERE m.txn_type IN ('RECEIPT', 'RETURN_RECEIPT') AND m.qty_delta > 0), 0)::text AS "unitsIn",
              coalesce(-sum(m.qty_delta) FILTER (WHERE m.txn_type = 'DISPATCH' AND m.qty_delta < 0), 0)::text AS "unitsOut",
              count(DISTINCT m.id)::int AS movements
            FROM since, generate_series(since.d0::timestamp, (since.d0 + ${FLOW_DAYS - 1}::int)::timestamp, interval '1 day') d
            LEFT JOIN m ON m.day = d::date
            GROUP BY d ORDER BY d`,
      );
      const throughput = await one<{ receiptsClosed: number; ordersDispatched: number; avgOrderHours: string | null }>(
        tx,
        sql`SELECT (SELECT count(*)::int FROM inbound_orders WHERE status = 'CLOSED' AND closed_at > now() - interval '30 days') AS "receiptsClosed",
              (SELECT count(*)::int FROM outbound_orders WHERE status = 'CLOSED' AND closed_at > now() - interval '30 days') AS "ordersDispatched",
              (SELECT round(avg(extract(epoch FROM closed_at - created_at)) / 3600, 1)::text FROM outbound_orders
                WHERE status = 'CLOSED' AND closed_at > now() - interval '30 days') AS "avgOrderHours"`,
      );
      const catalogue = await one<{ articles: number; withoutCost: number; withoutMargin: number; suppliers: number; families: number }>(
        tx,
        sql`WITH cost AS (${LAST_COST})
            SELECT count(*)::int AS articles,
              count(*) FILTER (WHERE c.sku_id IS NULL)::int AS "withoutCost",
              count(*) FILTER (WHERE s.margin_pct IS NULL)::int AS "withoutMargin",
              (SELECT count(*)::int FROM suppliers) AS suppliers,
              (SELECT count(*)::int FROM sku_families) AS families
            FROM skus s LEFT JOIN cost c ON c.sku_id = s.id WHERE s.status = 'ACTIVE'`,
      );
      const zero = { articles: 0, units: '0', reserved: '0', blocked: '0', value: '0.00', withoutCost: 0 };
      return {
        warehouses: warehouses.map((w) => {
          const { warehouseId: _s, ...st } = stock.find((x) => x.warehouseId === w.id) ?? { warehouseId: w.id, ...zero };
          const { warehouseId: _m, ...mi } = minimum.find((x) => x.warehouseId === w.id) ?? { warehouseId: w.id, low: 0, out: 0 };
          const { warehouseId: _w, ...wk } = work.find((x) => x.warehouseId === w.id)!;
          return { ...w, ...st, ...mi, ...wk };
        }),
        flow,
        throughput,
        catalogue,
      };
    });
  }
}
