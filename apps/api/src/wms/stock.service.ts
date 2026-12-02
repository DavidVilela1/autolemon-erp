/**
 * @file Stock visibility, opening stock, internal moves, audited adjustments and reversals.
 * @module wms
 *
 * Corrections policy: posted inventory history is never edited or deleted. Mistakes in posted
 * work are corrected with (a) a new MOVE (e.g. wrong bin), (b) an audited ADJUST requiring
 * step-up MFA, or (c) a REVERSAL (wms.adjust + step-up) that posts the exact opposite ledger
 * lines of an eligible transaction (each transaction can be reversed at most once — unique
 * reversal_of).
 */
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  AdjustStockInput,
  ChangeStockStatusInput,
  MoveStockInput,
  OpeningStockInput,
  ReverseTransactionInput,
  StockArticleQuery,
} from '@autolemon/contracts';
import { Conflict, NotFound } from '../common/errors.js';
import { one, row, rows } from '../db/database.js';
import { articleSearch } from './sku.service.js';
import { type Actor, requirePermission, requireStepUp } from '../platform/authz/actor.js';
import type { AuditService } from '../platform/audit/audit.service.js';
import {
  ALLOCATABLE_NODE_KINDS,
  applyDelta,
  assertScanMatches,
  assertFree,
  emitEvent,
  ensurePosition,
  lockPosition,
  lockRelocation,
  newTxn,
  type PositionRow,
  reconcile,
  reconcileFull,
  reconcileReservations,
  relocate,
  registerLot,
  requireSku,
  resolveHolder,
  lockMoveSourceAndTarget,
  type Holder,
} from './inventory/engine.js';
import { neg } from './inventory/qty.js';
import type { WmsRunner } from './runner.js';

/** Time budget of one deep reconciliation (reads the whole ledger; 10 M rows ≈ 10 s on 2 vCPU). */
export const RECONCILIATION_TIMEOUT_MS = 60_000;

/** Transaction types eligible for automatic reversal. */
export const REVERSIBLE_TYPES = ['OPENING', 'MOVE', 'ADJUST', 'REPLENISH', 'CONTAINER_MOVE'] as const;

/** Stock use cases. */
export class StockService {
  constructor(
    private readonly runner: WmsRunner,
    private readonly audit: AuditService,
    private readonly stepUpMinutes: number,
  ) {}

  /**
   * Stock screen: articles matching the search with their free available quantity in this
   * warehouse and an availability from the warehouse minimum — "SEM_STOCK" at 0, "STOCK_BAIXO" at
   * or below the minimum, "EM_STOCK" above it (articles with no stock are included).
   */
  async articles(actor: Actor, warehouseId: string, f: z.infer<typeof StockArticleQuery>) {
    const { where, order } = articleSearch(actor.companyId, f);
    const free = sql`coalesce(t.available, 0)`;
    const availability = sql`CASE WHEN ${free} <= 0 THEN 'SEM_STOCK' WHEN ${free} <= m.min_qty THEN 'STOCK_BAIXO' ELSE 'EM_STOCK' END`;
    return this.runner.read(actor, warehouseId, 'wms.view', (ctx) =>
      rows(
        ctx.tx,
        sql`SELECT s.id, s.code, s.brand, s.description, t."onHand", ${free}::text AS available,
              m.min_qty::text AS "minQty", ${availability} AS availability
            FROM skus s
            LEFT JOIN sku_families f ON f.id = s.family_id
            LEFT JOIN sku_min_stock m ON m.sku_id = s.id AND m.warehouse_id = ${warehouseId}
            LEFT JOIN LATERAL (${stockTotals(warehouseId, sql`s.id`)}) t ON true
            WHERE ${where}
              AND (${f.availability ?? null}::text IS NULL
                OR ${availability} = ${f.availability ?? null}
                OR (${f.availability ?? null} = 'COM_STOCK' AND ${free} > 0))
            ORDER BY ${order} LIMIT ${Math.min(Math.max(f.limit, 1), 500)}`,
      ),
    );
  }

  /**
   * Product window, warehouse part: totals by stock status here, last entry and last exit here,
   * totals in every warehouse of the company (aggregates only, ADR-0036) and the free quantity
   * here of each stocked equivalent. Article data and prices come from `GET /api/wms/skus/:id`.
   */
  async article(actor: Actor, warehouseId: string, skuId: string) {
    return this.runner.read(actor, warehouseId, 'wms.view', async (ctx) => {
      const s = await one<{ minQty: string | null }>(
        ctx.tx,
        sql`SELECT m.min_qty::text AS "minQty" FROM skus s
            LEFT JOIN sku_min_stock m ON m.sku_id = s.id AND m.warehouse_id = ${warehouseId} WHERE s.id = ${skuId}`,
        'Artigo',
      );
      const totals = await one<Record<string, string>>(ctx.tx, stockTotals(warehouseId, sql`${skuId}::uuid`));
      const movement = (types: string[], direction: ReturnType<typeof sql>) =>
        row(
          ctx.tx,
          sql`SELECT max(l.created_at) AS at, t.txn_type AS type, sum(l.qty_delta)::text AS qty
              FROM (SELECT l.txn_id, l.created_at FROM inventory_ledger l JOIN inventory_transactions t ON t.id = l.txn_id
                     WHERE l.warehouse_id = ${warehouseId} AND l.sku_id = ${skuId} AND ${direction}
                       AND t.txn_type IN (${sql.join(
                         types.map((x) => sql`${x}`),
                         sql`, `,
                       )})
                     ORDER BY l.created_at DESC, l.id DESC LIMIT 1) last
              JOIN inventory_ledger l ON l.txn_id = last.txn_id AND l.sku_id = ${skuId}
              JOIN inventory_transactions t ON t.id = l.txn_id
              GROUP BY t.id, t.txn_type`,
        );
      const lastEntry = (await movement(['RECEIPT', 'OPENING', 'TRANSFER_IN', 'RETURN_RECEIPT'], sql`l.qty_delta > 0`)) ?? null;
      const lastExit = (await movement(['DISPATCH', 'TRANSFER_OUT'], sql`l.qty_delta < 0`)) ?? null;
      const warehouses = await rows(
        ctx.tx,
        sql`SELECT warehouse_id AS "warehouseId", code, name, on_hand::text AS "onHand", available::text AS available
            FROM wms_sku_stock_by_warehouse(${skuId})`,
      );
      const equivalents = await rows(
        ctx.tx,
        sql`SELECT s2.id AS "skuId", ${sql`coalesce(t.available, 0)`}::text AS available
            FROM skus s
            JOIN sku_equivalences e ON e.company_id = s.company_id AND e.brand_norm = s.brand_norm AND e.ref_norm = s.code_norm
            JOIN sku_equivalences q ON q.company_id = e.company_id AND q.group_id = e.group_id AND q.id <> e.id
            JOIN skus s2 ON s2.company_id = q.company_id AND s2.brand_norm = q.brand_norm AND s2.code_norm = q.ref_norm
            LEFT JOIN LATERAL (${stockTotals(warehouseId, sql`s2.id`)}) t ON true
            WHERE s.id = ${skuId}`,
      );
      const free = Number(totals.available);
      const availability = free <= 0 ? 'SEM_STOCK' : s.minQty !== null && free <= Number(s.minQty) ? 'STOCK_BAIXO' : 'EM_STOCK';
      return { ...totals, minQty: s.minQty, availability, lastEntry, lastExit, warehouses, equivalents };
    });
  }

  /** Lists non-empty positions of a warehouse (optionally for one SKU) with holder paths. */
  async positions(actor: Actor, warehouseId: string, skuId?: string) {
    return this.runner.read(actor, warehouseId, 'wms.view', (ctx) =>
      rows(
        ctx.tx,
        sql`SELECT p.id, p.sku_id AS "skuId", s.code AS "skuCode", s.description AS "skuDescription",
              p.holder_node_id AS "nodeId", p.holder_container_id AS "containerId",
              coalesce(n.path, cn.path) AS "nodePath", coalesce(n.kind, cn.kind) AS "nodeKind", c.code AS "containerCode",
              p.stock_status AS status, p.lot_code AS lot, p.qty_on_hand::text AS "onHand", p.qty_reserved::text AS reserved,
              (p.qty_on_hand - p.qty_reserved)::text AS free, p.version::text AS version,
              sl.expires_on::text AS "expiresOn", (sl.expires_on < current_date) AS expired
            FROM stock_positions p
            JOIN skus s ON s.id = p.sku_id
            LEFT JOIN sku_lots sl ON sl.company_id = p.company_id AND sl.sku_id = p.sku_id AND sl.lot_code = p.lot_code
            LEFT JOIN storage_nodes n ON n.id = p.holder_node_id
            LEFT JOIN containers c ON c.id = p.holder_container_id
            LEFT JOIN storage_nodes cn ON cn.id = c.current_node_id
            WHERE p.warehouse_id = ${warehouseId} AND p.qty_on_hand > 0
              AND (${skuId ?? null}::uuid IS NULL OR p.sku_id = ${skuId ?? null}::uuid)
            ORDER BY s.code, coalesce(n.path, cn.path), c.code NULLS FIRST, p.stock_status`,
      ),
    );
  }

  /**
   * Per-SKU totals of a warehouse: physical on hand by status, reserved and
   * available-to-allocate (AVAILABLE stock in SHELF/BIN/LOCATION holders minus reservations).
   */
  async summary(actor: Actor, warehouseId: string) {
    return this.runner.read(actor, warehouseId, 'wms.view', (ctx) => stockSummary(ctx.tx, warehouseId));
  }

  /** Loads opening stock (requires wms.adjust). Posts an OPENING transaction. */
  async opening(actor: Actor, warehouseId: string, key: string, input: z.infer<typeof OpeningStockInput>) {
    return this.runner.command(actor, warehouseId, 'wms.adjust', key, 'stock.opening', input, async (ctx) => {
      const txnId = await newTxn(ctx, 'OPENING', { note: input.note, idempotencyKey: key });
      for (const l of input.lines) {
        const sku = await requireSku(ctx, l.skuId);
        const lot = await registerLot(ctx, sku, l.lot, l.expiresOn);
        const holder = await resolveHolder(ctx, l.to, { allowedKinds: ['SHELF', 'BIN', 'LOCATION'] });
        const pos = await ensurePosition(ctx, { skuId: l.skuId, holder, status: 'AVAILABLE', lot });
        await applyDelta(ctx, txnId, pos, l.qty);
      }
      await emitEvent(ctx, 'wms.stock.opening_posted', 'inventory_transaction', txnId, { lines: input.lines.length });
      return { txnId };
    });
  }

  /** Internal move of unreserved stock to another holder (status unchanged). */
  async move(actor: Actor, warehouseId: string, key: string, input: z.infer<typeof MoveStockInput>) {
    return this.runner.command(actor, warehouseId, 'wms.putaway', key, 'stock.move', input, async (ctx) => {
      // Source and existing target are locked together in id order (deadlock avoidance, ADR-0031).
      let resolved: Holder | undefined;
      const { src } = await lockMoveSourceAndTarget(ctx, input.positionId, async (peek) => {
        if (peek.stock_status !== 'AVAILABLE' && peek.stock_status !== 'QUARANTINE' && peek.stock_status !== 'DAMAGED') {
          throw new Conflict('Este stock está em processamento e não pode ser movido livremente', 'STATUS_NOT_MOVABLE');
        }
        resolved = await resolveHolder(ctx, input.to, {
          allowedKinds:
            peek.stock_status === 'AVAILABLE' ? ['SHELF', 'BIN', 'LOCATION'] : ['QUARANTINE', 'INSPECTION', 'SHELF', 'BIN', 'LOCATION'],
        });
        return resolved;
      });
      const holder = resolved!;
      assertFree(src, input.qty);
      await assertScanMatches(ctx, input.to, input.scan);
      const txnId = await newTxn(ctx, 'MOVE', { note: input.reason, idempotencyKey: key });
      const r = await relocate(ctx, txnId, src, input.qty, { holder, status: src.stock_status });
      return { txnId, targetPositionId: r.target.id };
    });
  }

  /**
   * Quality status change of unreserved stock (posts STATUS_CHANGE, lot preserved):
   *   - block: AVAILABLE/INSPECTION → QUARANTINE/DAMAGED/INSPECTION (wms.adjust);
   *   - release: QUARANTINE/DAMAGED/INSPECTION → AVAILABLE (wms.adjust + recent step-up),
   *     only into an allocatable holder (SHELF/BIN/LOCATION), so released stock is never
   *     stranded in a quarantine area.
   * Both directions are written to the security audit log. Scrapping blocked stock is an
   * ADJUST with reason DAMAGE (also step-up).
   */
  async changeStatus(actor: Actor, warehouseId: string, key: string, input: z.infer<typeof ChangeStockStatusInput>) {
    requirePermission(actor, 'wms.adjust');
    if (input.toStatus === 'AVAILABLE') requireStepUp(actor, 'inventory.adjust.approve', this.stepUpMinutes);
    return this.runner.command(actor, warehouseId, 'wms.adjust', key, 'stock.status', input, async (ctx) => {
      // Source and (existing) target position locked together, ascending: opposite status
      // changes at the same holder would otherwise deadlock (ADR-0032).
      let holder: Awaited<ReturnType<typeof resolveHolder>> | undefined;
      const src = (
        await lockRelocation(ctx, [input.positionId], async (peek) => {
          const ref = input.to ?? { nodeId: peek.holder_node_id ?? undefined, containerId: peek.holder_container_id ?? undefined };
          holder = await resolveHolder(ctx, ref, {
            allowedKinds:
              input.toStatus === 'AVAILABLE' ? ALLOCATABLE_NODE_KINDS : ['QUARANTINE', 'INSPECTION', 'SHELF', 'BIN', 'LOCATION'],
          });
          return { holder, status: input.toStatus };
        })
      ).get(input.positionId.toLowerCase())!;
      if (!['AVAILABLE', 'QUARANTINE', 'DAMAGED', 'INSPECTION'].includes(src.stock_status)) {
        throw new Conflict('Este stock está em processamento (receção/expedição)', 'STATUS_NOT_CHANGEABLE');
      }
      if (src.stock_status === input.toStatus) throw new Conflict('O stock já tem este estado', 'SAME_STATUS');
      assertFree(src, input.qty);
      const txnId = await newTxn(ctx, 'STATUS_CHANGE', { note: input.reason, idempotencyKey: key });
      const r = await relocate(ctx, txnId, src, input.qty, { holder: holder!, status: input.toStatus });
      await this.audit.recordInTx(ctx.tx, {
        companyId: actor.companyId,
        actorUserId: actor.userId,
        action: input.toStatus === 'AVAILABLE' ? 'wms.inventory.release' : 'wms.inventory.block',
        resourceType: 'stock_position',
        resourceId: src.id,
        warehouseId,
        outcome: 'SUCCESS',
        requestId: actor.requestId,
        clientIp: actor.clientIp,
        details: { from: src.stock_status, to: input.toStatus, qty: input.qty, txnId },
      });
      await emitEvent(ctx, 'wms.stock.status_changed', 'stock_position', r.target.id, {
        from: src.stock_status,
        to: input.toStatus,
        qty: input.qty,
      });
      return { txnId, targetPositionId: r.target.id };
    });
  }

  /**
   * Direct audited adjustment of a position (damage, loss, found, data error). Requires
   * wms.adjust AND a recent step-up MFA; written to the security audit log.
   */
  async adjust(actor: Actor, warehouseId: string, key: string, input: z.infer<typeof AdjustStockInput>) {
    requirePermission(actor, 'wms.adjust');
    requireStepUp(actor, 'inventory.adjust.approve', this.stepUpMinutes);
    return this.runner.command(actor, warehouseId, 'wms.adjust', key, 'stock.adjust', input, async (ctx) => {
      const pos = await lockPosition(ctx, input.positionId);
      const txnId = await newTxn(ctx, 'ADJUST', { note: `${input.reasonCode}: ${input.note}`, idempotencyKey: key });
      await applyDelta(ctx, txnId, pos, input.qtyDelta);
      await this.audit.recordInTx(ctx.tx, {
        companyId: actor.companyId,
        actorUserId: actor.userId,
        action: 'wms.inventory.adjust',
        resourceType: 'stock_position',
        resourceId: pos.id,
        warehouseId,
        outcome: 'SUCCESS',
        requestId: actor.requestId,
        clientIp: actor.clientIp,
        details: { qtyDelta: input.qtyDelta, reasonCode: input.reasonCode, txnId },
      });
      await emitEvent(ctx, 'wms.stock.adjusted', 'stock_position', pos.id, { qtyDelta: input.qtyDelta, reasonCode: input.reasonCode });
      return { txnId };
    });
  }

  /**
   * Posts a compensating REVERSAL of an eligible transaction. Each original ledger line is
   * negated on the same position (positions are locked in id order). Fails if stock has since
   * been consumed/reserved (no negative balances, no reservation breakage).
   */
  async reverse(actor: Actor, warehouseId: string, txnId: string, key: string, input: z.infer<typeof ReverseTransactionInput>) {
    // A reversal changes balances exactly like an adjustment: same permission AND step-up.
    requirePermission(actor, 'wms.adjust');
    requireStepUp(actor, 'inventory.adjust.approve', this.stepUpMinutes);
    return this.runner.command(actor, warehouseId, 'wms.adjust', key, 'txn.reverse', { txnId, ...input }, async (ctx) => {
      const t = await row<{ id: string; txn_type: string; reference_id: string | null }>(
        ctx.tx,
        sql`SELECT id, txn_type, reference_id FROM inventory_transactions WHERE id = ${txnId} AND warehouse_id = ${warehouseId}`,
      );
      if (!t) throw new NotFound('Transação');
      if (!(REVERSIBLE_TYPES as readonly string[]).includes(t.txn_type)) {
        throw new Conflict(
          'Este tipo de transação não pode ser revertido automaticamente; use um movimento ou devolução',
          'NOT_REVERSIBLE',
        );
      }
      const already = await row(ctx.tx, sql`SELECT 1 FROM inventory_transactions WHERE reversal_of = ${txnId}`);
      if (already) throw new Conflict('Transação já revertida', 'ALREADY_REVERSED');
      const reversalId = await newTxn(ctx, 'REVERSAL', { reversalOf: txnId, note: input.reason, idempotencyKey: key });
      if (t.txn_type === 'CONTAINER_MOVE') {
        const m = await one<{ container_id: string; from_node_id: string; to_node_id: string }>(
          ctx.tx,
          sql`SELECT container_id, from_node_id, to_node_id FROM container_movements WHERE txn_id = ${txnId}`,
        );
        const c = await one<{ current_node_id: string }>(
          ctx.tx,
          sql`SELECT current_node_id FROM containers WHERE id = ${m.container_id} FOR UPDATE`,
        );
        if (c.current_node_id !== m.to_node_id) throw new Conflict('A caixa já foi movida novamente', 'STALE_REVERSAL');
        await ctx.tx.execute(
          sql`UPDATE containers SET current_node_id = ${m.from_node_id}, updated_at = now() WHERE id = ${m.container_id}`,
        );
        await ctx.tx.execute(
          sql`INSERT INTO container_movements (company_id, warehouse_id, container_id, from_node_id, to_node_id, txn_id, actor_user_id, reason)
              VALUES (${ctx.companyId}, ${warehouseId}, ${m.container_id}, ${m.to_node_id}, ${m.from_node_id}, ${reversalId}, ${actor.userId}, ${input.reason})`,
        );
      } else {
        const lines = await rows<{ position_id: string; qty_delta: string }>(
          ctx.tx,
          sql`SELECT position_id, qty_delta::text FROM inventory_ledger WHERE txn_id = ${txnId} ORDER BY position_id, id`,
        );
        const locked = new Map<string, PositionRow>();
        for (const l of lines) if (!locked.has(l.position_id)) locked.set(l.position_id, await lockPosition(ctx, l.position_id));
        // Apply increases first so a move's reversal never transiently goes negative.
        const ordered = [...lines].sort((a, b) => (a.qty_delta.startsWith('-') ? 1 : 0) - (b.qty_delta.startsWith('-') ? 1 : 0));
        for (const l of ordered) {
          const updated = await applyDelta(ctx, reversalId, locked.get(l.position_id)!, neg(l.qty_delta));
          locked.set(l.position_id, updated);
        }
      }
      await this.audit.recordInTx(ctx.tx, {
        companyId: actor.companyId,
        actorUserId: actor.userId,
        action: 'wms.inventory.reverse',
        resourceType: 'inventory_transaction',
        resourceId: txnId,
        warehouseId,
        outcome: 'SUCCESS',
        requestId: actor.requestId,
        clientIp: actor.clientIp,
        details: { reversalTxnId: reversalId, originalType: t.txn_type },
      });
      return { reversalTxnId: reversalId };
    });
  }

  /**
   * Ledger and reservation reconciliation for a warehouse (all lists must be empty).
   * Routine form (default): balances against the trigger-maintained ledger totals — one row per
   * position, flat as the ledger grows (ADR-0032). Deep form (`full`): additionally sums the
   * whole ledger and checks the totals themselves; it is linear in ledger size, so it gets its
   * own time budget (RECONCILIATION_TIMEOUT_MS instead of the pool's limit) and at most one deep
   * run per warehouse at a time — a second gets 409 RECONCILIATION_RUNNING (ADR-0031).
   */
  async reconciliation(actor: Actor, warehouseId: string, opts: { full?: boolean } = {}) {
    return this.runner.read(actor, warehouseId, 'wms.report', async (ctx) => {
      if (!opts.full) {
        return {
          ledgerMismatches: await reconcile({ tx: ctx.tx, warehouseId }),
          reservationMismatches: await reconcileReservations({ tx: ctx.tx, warehouseId }),
        };
      }
      const lock = await one<{ ok: boolean }>(
        ctx.tx,
        sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`wms.reconcile:${warehouseId}`}, 0)) AS ok`,
      );
      if (!lock.ok) throw new Conflict('Já está a decorrer uma reconciliação deste armazém; tente daqui a pouco', 'RECONCILIATION_RUNNING');
      await one(ctx.tx, sql`SELECT set_config('statement_timeout', ${String(RECONCILIATION_TIMEOUT_MS)}, true)`);
      const deep = await reconcileFull({ tx: ctx.tx, warehouseId });
      return {
        ledgerMismatches: deep.ledgerMismatches,
        reservationMismatches: await reconcileReservations({ tx: ctx.tx, warehouseId }),
        totalsMismatches: deep.totalsMismatches,
      };
    });
  }
}

/**
 * Stock totals of one article in a warehouse (one row, zeros when none): on hand, by status,
 * reserved, and `available` = free quantity in allocatable locations (as in the stock summary).
 */
function stockTotals(warehouseId: string, skuId: ReturnType<typeof sql>) {
  return sql`SELECT coalesce(sum(p.qty_on_hand), 0)::text AS "onHand",
      coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'RECEIVED'), 0)::text AS received,
      coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'INSPECTION'), 0)::text AS inspection,
      coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'QUARANTINE'), 0)::text AS quarantine,
      coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'DAMAGED'), 0)::text AS damaged,
      coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'PICKED'), 0)::text AS picked,
      coalesce(sum(p.qty_reserved), 0)::text AS reserved,
      coalesce(sum(p.qty_on_hand - p.qty_reserved) FILTER (
        WHERE p.stock_status = 'AVAILABLE' AND coalesce(n.kind, cn.kind) IN (${sql.join(
          ALLOCATABLE_NODE_KINDS.map((k) => sql`${k}`),
          sql`, `,
        )})), 0) AS available
    FROM stock_positions p
    LEFT JOIN storage_nodes n ON n.id = p.holder_node_id
    LEFT JOIN containers c ON c.id = p.holder_container_id
    LEFT JOIN storage_nodes cn ON cn.id = c.current_node_id
    WHERE p.warehouse_id = ${warehouseId} AND p.sku_id = ${skuId}`;
}

/** Shared summary query (also used by reports). */
export async function stockSummary(tx: Parameters<typeof rows>[0], warehouseId: string) {
  return rows<{
    skuId: string;
    skuCode: string;
    description: string;
    onHand: string;
    available: string;
    received: string;
    inspection: string;
    quarantine: string;
    damaged: string;
    picked: string;
    reserved: string;
    availableToAllocate: string;
    positions: number;
  }>(
    tx,
    sql`SELECT s.id AS "skuId", s.code AS "skuCode", s.description,
          sum(p.qty_on_hand)::text AS "onHand",
          coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'AVAILABLE'), 0.000)::text AS available,
          coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'RECEIVED'), 0.000)::text AS received,
          coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'INSPECTION'), 0.000)::text AS inspection,
          coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'QUARANTINE'), 0.000)::text AS quarantine,
          coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'DAMAGED'), 0.000)::text AS damaged,
          coalesce(sum(p.qty_on_hand) FILTER (WHERE p.stock_status = 'PICKED'), 0.000)::text AS picked,
          sum(p.qty_reserved)::text AS reserved,
          coalesce(sum(p.qty_on_hand - p.qty_reserved) FILTER (
            WHERE p.stock_status = 'AVAILABLE' AND coalesce(n.kind, cn.kind) IN (${sql.join(
              ALLOCATABLE_NODE_KINDS.map((k) => sql`${k}`),
              sql`, `,
            )})), 0.000)::text AS "availableToAllocate",
          count(*)::int AS positions
        FROM stock_positions p
        JOIN skus s ON s.id = p.sku_id
        LEFT JOIN storage_nodes n ON n.id = p.holder_node_id
        LEFT JOIN containers c ON c.id = p.holder_container_id
        LEFT JOIN storage_nodes cn ON cn.id = c.current_node_id
        WHERE p.warehouse_id = ${warehouseId} AND p.qty_on_hand > 0
        GROUP BY s.id, s.code, s.description ORDER BY s.code`,
  );
}
