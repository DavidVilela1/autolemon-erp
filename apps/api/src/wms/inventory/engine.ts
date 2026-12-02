/**
 * @file Atomic inventory engine: positions, locking, ledger and holder validation.
 * @module wms/inventory
 *
 * EVERY change to physical stock goes through {@link applyDelta}, which in one statement
 * updates the position balance and appends a ledger row in the same transaction. Hence:
 *   INVARIANT L1: for every position, qty_on_hand = SUM(inventory_ledger.qty_delta).
 *   INVARIANT L2: 0 <= qty_reserved <= qty_on_hand (DB CHECK) and reserved only on AVAILABLE.
 *   INVARIANT L3: qty_reserved = SUM(open ACTIVE reservations) (maintained by outbound service).
 * Concurrency: positions are locked with SELECT ... FOR UPDATE (or INSERT ... ON CONFLICT DO
 * UPDATE, which also locks) before any read-modify-write. When several positions are locked
 * in one command they are locked in ascending id order to avoid deadlocks; remaining
 * deadlocks are retried by Database.tenantTx.
 * Future modules MUST NOT write stock tables directly (see EXTENDING_AUTOLEMON.md).
 */
import { sql } from 'drizzle-orm';
import { type NodeKind, normaliseRef, type StockStatus } from '@autolemon/contracts';
import type { Tx } from '../../db/database.js';
import { one, row, rows } from '../../db/database.js';
import { Conflict, InsufficientStock, NotFound, ValidationFailed } from '../../common/errors.js';
import type { Actor } from '../../platform/authz/actor.js';
import { cmp, isPositive, mul, neg, sub, toMilli } from './qty.js';

/** Operation context: transaction already scoped (RLS) to one company + warehouse. */
export interface OpCtx {
  tx: Tx;
  actor: Actor;
  companyId: string;
  warehouseId: string;
}

/** A stock position row. Quantities are decimal strings. */
export interface PositionRow {
  id: string;
  company_id: string;
  warehouse_id: string;
  sku_id: string;
  holder_node_id: string | null;
  holder_container_id: string | null;
  stock_status: StockStatus;
  lot_code: string;
  qty_on_hand: string;
  qty_reserved: string;
  version: string;
}

/** Validated holder (exactly one of node/container) plus the physical node kind. */
export interface Holder {
  nodeId?: string;
  containerId?: string;
  /** Kind of the fixed node where the stock physically is (container's current node). */
  nodeKind: NodeKind;
}

/** Inventory transaction types (mirrors the CHECK constraint). */
export type TxnType =
  | 'OPENING'
  | 'RECEIPT'
  | 'PUTAWAY'
  | 'MOVE'
  | 'CONTAINER_MOVE'
  | 'PICK'
  | 'PACK'
  | 'DISPATCH'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'RETURN_RECEIPT'
  | 'RETURN_DISPOSITION'
  | 'COUNT_ADJUST'
  | 'ADJUST'
  | 'REPLENISH'
  | 'REVERSAL'
  | 'STATUS_CHANGE'
  | 'UNPICK'
  | 'UNPACK';

/** Node kinds whose AVAILABLE stock may be allocated to outbound orders. */
export const ALLOCATABLE_NODE_KINDS: readonly NodeKind[] = ['SHELF', 'BIN', 'LOCATION'];

/** Creates the transaction header for a posted inventory change. */
export async function newTxn(
  ctx: OpCtx,
  type: TxnType,
  opts: { referenceType?: string; referenceId?: string; note?: string; reversalOf?: string; idempotencyKey?: string } = {},
): Promise<string> {
  const r = await one<{ id: string }>(
    ctx.tx,
    sql`INSERT INTO inventory_transactions (company_id, warehouse_id, txn_type, actor_user_id, reference_type,
          reference_id, reversal_of, note, idempotency_key)
        VALUES (${ctx.companyId}, ${ctx.warehouseId}, ${type}, ${ctx.actor.userId}, ${opts.referenceType ?? null},
          ${opts.referenceId ?? null}, ${opts.reversalOf ?? null}, ${opts.note ?? null}, ${opts.idempotencyKey ?? null})
        RETURNING id`,
  );
  return r.id;
}

/** Locks and returns a position of the scoped warehouse; NotFound if outside scope. */
export async function lockPosition(ctx: OpCtx, positionId: string): Promise<PositionRow> {
  return one<PositionRow>(
    ctx.tx,
    sql`SELECT * FROM stock_positions WHERE id = ${positionId} AND warehouse_id = ${ctx.warehouseId} FOR UPDATE`,
    'Posição de stock',
  );
}

/**
 * Locks several positions in ascending id order (deadlock avoidance). Ids are lower-cased first so
 * the order matches PostgreSQL's uuid order (`ORDER BY id` in `lockAllocationCandidates`).
 */
export async function lockPositions(ctx: OpCtx, ids: string[]): Promise<Map<string, PositionRow>> {
  const unique = [...new Set(ids.map((id) => id.toLowerCase()))].sort();
  const out = new Map<string, PositionRow>();
  for (const id of unique) out.set(id, await lockPosition(ctx, id));
  return out;
}

/**
 * Finds or creates the position identified by (sku, holder, status, lot) and returns it
 * LOCKED. The upsert's DO UPDATE takes the row lock even when the row already existed.
 */
export async function ensurePosition(
  ctx: OpCtx,
  id: { skuId: string; holder: Pick<Holder, 'nodeId' | 'containerId'>; status: StockStatus; lot?: string },
): Promise<PositionRow> {
  return one<PositionRow>(
    ctx.tx,
    sql`INSERT INTO stock_positions (company_id, warehouse_id, sku_id, holder_node_id, holder_container_id, stock_status, lot_code)
        VALUES (${ctx.companyId}, ${ctx.warehouseId}, ${id.skuId}, ${id.holder.nodeId ?? null},
          ${id.holder.containerId ?? null}, ${id.status}, ${id.lot ?? ''})
        ON CONFLICT (warehouse_id, sku_id, holder_id, stock_status, lot_code)
        DO UPDATE SET updated_at = now()
        RETURNING *`,
  );
}

/**
 * Applies a signed quantity delta to a LOCKED position and appends the ledger row.
 * @param opts.consumeReserved amount of the position's reservation consumed by this
 *   decrement (picking); otherwise decrements may only use unreserved quantity.
 * @throws InsufficientStock when the result would be negative or eat into reservations.
 */
export async function applyDelta(
  ctx: OpCtx,
  txnId: string,
  pos: PositionRow,
  delta: string,
  opts: { consumeReserved?: string } = {},
): Promise<PositionRow> {
  if (toMilli(delta) === 0n) throw new Conflict('Quantidade nula', 'ZERO_QTY');
  const consume = opts.consumeReserved ?? '0';
  if (toMilli(delta) < 0n) {
    // Free = on_hand - reserved (+ the part of the reservation this command consumes).
    const free = toMilli(pos.qty_on_hand) - toMilli(pos.qty_reserved) + toMilli(consume);
    if (-toMilli(delta) > free) throw new InsufficientStock();
  }
  const updated = await one<PositionRow>(
    ctx.tx,
    sql`UPDATE stock_positions
        SET qty_on_hand = qty_on_hand + ${delta}::numeric,
            qty_reserved = qty_reserved - ${consume}::numeric,
            version = version + 1, updated_at = now()
        WHERE id = ${pos.id} AND warehouse_id = ${ctx.warehouseId}
        RETURNING *`,
  );
  await ctx.tx.execute(
    sql`INSERT INTO inventory_ledger (company_id, warehouse_id, txn_id, position_id, sku_id, holder_node_id,
          holder_container_id, stock_status, lot_code, qty_delta)
        VALUES (${ctx.companyId}, ${ctx.warehouseId}, ${txnId}, ${pos.id}, ${pos.sku_id}, ${pos.holder_node_id},
          ${pos.holder_container_id}, ${pos.stock_status}, ${pos.lot_code}, ${delta}::numeric)`,
  );
  return updated;
}

/**
 * Moves `qty` from a locked source position to a target identity (same SKU and lot), possibly
 * changing status (e.g. RECEIVED → AVAILABLE on putaway). Returns the target position.
 */
export async function relocate(
  ctx: OpCtx,
  txnId: string,
  src: PositionRow,
  qty: string,
  target: { holder: Holder; status: StockStatus },
  opts: { consumeReserved?: string } = {},
): Promise<{ source: PositionRow; target: PositionRow }> {
  if (!isPositive(qty)) throw new Conflict('Quantidade inválida', 'INVALID_QTY');
  const sameHolder =
    (target.holder.nodeId ?? null) === src.holder_node_id && (target.holder.containerId ?? null) === src.holder_container_id;
  if (sameHolder && target.status === src.stock_status) {
    throw new Conflict('Origem e destino são iguais', 'SAME_POSITION');
  }
  const source = await applyDelta(ctx, txnId, src, neg(qty), opts);
  const tgt = await ensurePosition(ctx, { skuId: src.sku_id, holder: target.holder, status: target.status, lot: src.lot_code });
  const after = await applyDelta(ctx, txnId, tgt, qty);
  return { source, target: after };
}

/**
 * Validates a holder reference inside the scoped warehouse.
 * - Fixed node: must exist (RLS + warehouse filter), be active and hold stock.
 * - Container: must be ACTIVE; PACKAGE containers only when `allowPackage`.
 * @param allowedKinds restricts the PHYSICAL node kind (e.g. putaway cannot target DISPATCH).
 */
export async function resolveHolder(
  ctx: OpCtx,
  ref: { nodeId?: string; containerId?: string },
  opts: { allowPackage?: boolean; allowedKinds?: readonly NodeKind[] } = {},
): Promise<Holder> {
  let holder: Holder;
  if (ref.nodeId) {
    const n = await row<{ id: string; kind: NodeKind; holds_stock: boolean; active: boolean }>(
      ctx.tx,
      sql`SELECT id, kind, holds_stock, active FROM storage_nodes WHERE id = ${ref.nodeId} AND warehouse_id = ${ctx.warehouseId}`,
    );
    if (!n || !n.active) throw new NotFound('Localização');
    if (!n.holds_stock) throw new Conflict('Esta localização não armazena stock', 'NODE_NOT_STOCK_HOLDING');
    holder = { nodeId: n.id, nodeKind: n.kind };
  } else if (ref.containerId) {
    const c = await row<{ id: string; kind: string; status: string; node_kind: NodeKind }>(
      ctx.tx,
      sql`SELECT c.id, c.kind, c.status, n.kind AS node_kind FROM containers c
          JOIN storage_nodes n ON n.id = c.current_node_id
          WHERE c.id = ${ref.containerId} AND c.warehouse_id = ${ctx.warehouseId}`,
    );
    if (!c) throw new NotFound('Caixa');
    if (c.status !== 'ACTIVE') throw new Conflict('A caixa não está ativa', 'CONTAINER_NOT_ACTIVE');
    if (c.kind === 'PACKAGE' && !opts.allowPackage)
      throw new Conflict('Volumes de expedição não aceitam esta operação', 'PACKAGE_NOT_ALLOWED');
    holder = { containerId: c.id, nodeKind: c.node_kind };
  } else {
    throw new NotFound('Localização');
  }
  if (opts.allowedKinds && !opts.allowedKinds.includes(holder.nodeKind)) {
    throw new Conflict(`Destino inválido para esta operação (${holder.nodeKind})`, 'HOLDER_KIND_NOT_ALLOWED');
  }
  return holder;
}

/**
 * Scan verification of a destination: when the operator scanned a label, it must be the code
 * of the destination node or container (labels encode exactly those codes). Prevents the
 * classic wrong-bin putaway. `scan` undefined = not scanned (API compatibility).
 */
export async function assertScanMatches(
  ctx: Pick<OpCtx, 'tx' | 'warehouseId'>,
  ref: { nodeId?: string; containerId?: string },
  scan: string | undefined,
): Promise<void> {
  if (scan === undefined) return;
  const r = ref.containerId
    ? await row<{ code: string }>(
        ctx.tx,
        sql`SELECT code FROM containers WHERE id = ${ref.containerId} AND warehouse_id = ${ctx.warehouseId}`,
      )
    : await row<{ code: string }>(
        ctx.tx,
        sql`SELECT code FROM storage_nodes WHERE id = ${ref.nodeId ?? null} AND warehouse_id = ${ctx.warehouseId}`,
      );
  if (!r || r.code !== scan.trim().toUpperCase()) {
    throw new Conflict('O código lido não corresponde ao destino escolhido', 'SCAN_MISMATCH');
  }
}

/** Loads a fixed node of the scoped warehouse requiring one of `kinds`. */
export async function requireNodeKind(ctx: OpCtx, nodeId: string, kinds: readonly NodeKind[]): Promise<Holder> {
  return resolveHolder(ctx, { nodeId }, { allowedKinds: kinds });
}

/** Loads an ACTIVE SKU of the company. */
export async function requireSku(
  ctx: Pick<OpCtx, 'tx' | 'companyId'>,
  skuId: string,
): Promise<{ id: string; code: string; tracking: string }> {
  const s = await row<{ id: string; code: string; tracking: string; status: string }>(
    ctx.tx,
    sql`SELECT id, code, tracking, status FROM skus WHERE id = ${skuId} AND company_id = ${ctx.companyId}`,
  );
  if (!s) throw new NotFound('Artigo');
  if (s.status !== 'ACTIVE') throw new Conflict('Artigo bloqueado ou descontinuado', 'SKU_INACTIVE');
  return s;
}

/**
 * Barcode verification: true when the scanned value is the article's reference (or Reference 2,
 * compared ignoring case, spaces and separators) or one of its barcodes.
 * Used by picking/packing to stop wrong-item errors.
 */
export async function barcodeMatchesSku(ctx: Pick<OpCtx, 'tx' | 'companyId'>, skuId: string, scanned: string): Promise<boolean> {
  const r = await row<{ ok: boolean }>(
    ctx.tx,
    sql`SELECT EXISTS (
          SELECT 1 FROM skus WHERE id = ${skuId} AND company_id = ${ctx.companyId} AND ${normaliseRef(scanned)} IN (code_norm, ref2_norm)
          UNION ALL
          SELECT 1 FROM sku_barcodes WHERE sku_id = ${skuId} AND company_id = ${ctx.companyId} AND barcode = ${scanned}
        ) AS ok`,
  );
  return !!r?.ok;
}

/**
 * Units represented by ONE scan of `scanned` for `skuId`: the barcode's qty_per_uom (e.g. a
 * case barcode = 12 units), 1 for the article's reference itself, or undefined when it does not match.
 */
export async function barcodeFactor(ctx: Pick<OpCtx, 'tx' | 'companyId'>, skuId: string, scanned: string): Promise<string | undefined> {
  const r = await row<{ f: string }>(
    ctx.tx,
    sql`SELECT qty_per_uom::text AS f FROM sku_barcodes WHERE sku_id = ${skuId} AND company_id = ${ctx.companyId} AND barcode = ${scanned}
        UNION ALL
        SELECT '1' FROM skus WHERE id = ${skuId} AND company_id = ${ctx.companyId} AND ${normaliseRef(scanned)} IN (code_norm, ref2_norm)
        LIMIT 1`,
  );
  return r?.f;
}

/**
 * Converts a scanned quantity to base units: `qty` counts packs of the scanned barcode's unit
 * of measure. Throws BARCODE_MISMATCH when the barcode is not the SKU's.
 */
export async function scannedBaseQty(ctx: Pick<OpCtx, 'tx' | 'companyId'>, skuId: string, scanned: string, qty: string): Promise<string> {
  const f = await barcodeFactor(ctx, skuId, scanned);
  if (!f) throw new Conflict('Artigo lido não corresponde à linha', 'BARCODE_MISMATCH');
  try {
    return mul(qty, f);
  } catch {
    throw new Conflict('Quantidade resultante com mais de 3 casas decimais', 'QTY_PRECISION');
  }
}

/**
 * Registers (or checks) the lot/serial of a receipt-like operation and returns the canonical
 * lot code ('' for untracked stock without a lot):
 *  - LOT/SERIAL-tracked SKUs require a lot (LOT_REQUIRED);
 *  - an expiry date requires a lot; it is stored on the company-wide lot master and must agree
 *    with an expiry already recorded for that lot (LOT_EXPIRY_MISMATCH); a missing expiry may be
 *    filled in later;
 *  - for SERIAL SKUs the serial must not be in transit in another transfer (SERIAL_DUPLICATE);
 *    "on hand twice" and "more than 1 unit" are enforced by the database trigger
 *    (migration 0007), which covers every writer.
 * `fromTransfer` skips the in-transit check (a transfer receipt is the serial arriving).
 */
export async function registerLot(
  ctx: Pick<OpCtx, 'tx' | 'companyId'>,
  sku: { id: string; code: string; tracking: string },
  lot: string | undefined,
  expiresOn: string | undefined,
  opts: { fromTransfer?: boolean } = {},
): Promise<string> {
  const code = (lot ?? '').trim();
  if (sku.tracking !== 'NONE' && !code) {
    throw new ValidationFailed([{ path: 'lot', message: `Lote/número de série obrigatório para ${sku.code}` }]);
  }
  if (!code) {
    if (expiresOn) throw new ValidationFailed([{ path: 'expiresOn', message: 'A validade exige um lote' }]);
    return '';
  }
  await ctx.tx.execute(
    sql`INSERT INTO sku_lots (company_id, sku_id, lot_code, expires_on) VALUES (${ctx.companyId}, ${sku.id}, ${code}, ${expiresOn ?? null}::date)
        ON CONFLICT (company_id, sku_id, lot_code) DO NOTHING`,
  );
  if (expiresOn) {
    await ctx.tx.execute(
      sql`UPDATE sku_lots SET expires_on = ${expiresOn}::date
          WHERE company_id = ${ctx.companyId} AND sku_id = ${sku.id} AND lot_code = ${code} AND expires_on IS NULL`,
    );
    const r = await one<{ e: string }>(
      ctx.tx,
      sql`SELECT expires_on::text AS e FROM sku_lots WHERE company_id = ${ctx.companyId} AND sku_id = ${sku.id} AND lot_code = ${code}`,
    );
    if (r.e !== expiresOn) {
      throw new Conflict(`O lote ${code} já tem validade ${r.e}`, 'LOT_EXPIRY_MISMATCH');
    }
  }
  if (sku.tracking === 'SERIAL' && !opts.fromTransfer) {
    const transit = await row<{ n: number }>(
      ctx.tx,
      sql`SELECT 1 AS n FROM transfer_line_lots x JOIN transfer_lines l ON l.id = x.transfer_line_id
          WHERE x.company_id = ${ctx.companyId} AND l.sku_id = ${sku.id} AND x.lot_code = ${code}
            AND x.qty_shipped > x.qty_received + x.qty_lost LIMIT 1`,
    );
    if (transit) throw new Conflict('Este número de série está em trânsito noutra transferência', 'SERIAL_DUPLICATE');
  }
  return code;
}

/** Locale-independent string order (codes, ISO dates, ids). */
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Positions that may be reserved for `skuId` in the warehouse, LOCKED and returned in allocation
 * order (ADR-0024) — shared by outbound allocation and transfer allocation so both follow one
 * policy:
 *  1. FEFO — earliest expiry first; expired lots are never returned (they stay on hand for
 *     quarantine/disposal); lots without expiry come after dated ones;
 *  2. lot code ascending (FIFO when codes are date-based; neutral for untracked stock, lot '');
 *  3. fullest free quantity first (fewer pick stops); id as a stable tie-breaker.
 * Only AVAILABLE stock with free quantity in allocatable nodes (directly or in an ACTIVE
 * container) qualifies. `lot` restricts to one lot/serial. Rows are locked in ascending id order
 * (deadlock avoidance) and sorted in memory afterwards.
 */
export async function allocationCandidates(
  ctx: Pick<OpCtx, 'tx'>,
  warehouseId: string,
  skuId: string,
  lot: string | null,
): Promise<PositionRow[]> {
  const candidates = await rows<PositionRow & { expires_on: string | null }>(
    ctx.tx,
    sql`SELECT p.*, sl.expires_on::text AS expires_on FROM stock_positions p
        LEFT JOIN storage_nodes n ON n.id = p.holder_node_id
        LEFT JOIN containers c ON c.id = p.holder_container_id
        LEFT JOIN storage_nodes cn ON cn.id = c.current_node_id
        LEFT JOIN sku_lots sl ON sl.company_id = p.company_id AND sl.sku_id = p.sku_id AND sl.lot_code = p.lot_code
        WHERE p.warehouse_id = ${warehouseId} AND p.sku_id = ${skuId} AND p.stock_status = 'AVAILABLE'
          AND p.qty_on_hand > p.qty_reserved AND (c.id IS NULL OR c.status = 'ACTIVE')
          AND coalesce(n.kind, cn.kind) IN (${sql.join(
            ALLOCATABLE_NODE_KINDS.map((k) => sql`${k}`),
            sql`, `,
          )})
          AND (sl.expires_on IS NULL OR sl.expires_on >= current_date)
          AND (${lot}::text IS NULL OR p.lot_code = ${lot}::text)
        ORDER BY p.id FOR UPDATE OF p`,
  );
  return candidates.sort(
    (a, b) =>
      byCode(a.expires_on ?? '9999-12-31', b.expires_on ?? '9999-12-31') ||
      byCode(a.lot_code, b.lot_code) ||
      cmp(sub(b.qty_on_hand, b.qty_reserved), sub(a.qty_on_hand, a.qty_reserved)) ||
      byCode(a.id, b.id),
  );
}

/**
 * Locks, in ONE statement and in ascending id order, every allocation candidate of all the given
 * SKUs (same filter as {@link allocationCandidates}, without the lot restriction). Commands that
 * allocate several lines MUST call this first: locking line by line acquires rows in line order,
 * and two orders with the same SKUs in a different order deadlock (found by the load harness,
 * ADR-0031). The per-line candidate query afterwards only re-reads rows already held.
 */
export async function lockAllocationCandidates(ctx: Pick<OpCtx, 'tx'>, warehouseId: string, skuIds: string[]): Promise<void> {
  const unique = [...new Set(skuIds)];
  if (!unique.length) return;
  await ctx.tx.execute(
    sql`SELECT p.id FROM stock_positions p
        LEFT JOIN storage_nodes n ON n.id = p.holder_node_id
        LEFT JOIN containers c ON c.id = p.holder_container_id
        LEFT JOIN storage_nodes cn ON cn.id = c.current_node_id
        WHERE p.warehouse_id = ${warehouseId}
          AND p.sku_id IN (${sql.join(
            unique.map((s) => sql`${s}::uuid`),
            sql`, `,
          )})
          AND p.stock_status = 'AVAILABLE' AND p.qty_on_hand > p.qty_reserved AND (c.id IS NULL OR c.status = 'ACTIVE')
          AND coalesce(n.kind, cn.kind) IN (${sql.join(
            ALLOCATABLE_NODE_KINDS.map((k) => sql`${k}`),
            sql`, `,
          )})
        ORDER BY p.id FOR UPDATE OF p`,
  );
}

/** Identity of a source position as read before locking. */
export interface PositionPeek {
  id: string;
  sku_id: string;
  stock_status: StockStatus;
  lot_code: string;
  holder_node_id: string | null;
  holder_container_id: string | null;
}

/** Where relocated stock goes: holder and resulting status (SKU and lot are the source's). */
export interface RelocationTarget {
  holder: Pick<Holder, 'nodeId' | 'containerId'>;
  status: StockStatus;
}

/**
 * Locks the source positions of a relocation together with every target position that already
 * exists, all in ascending id order (ADR-0031/0032). Without this, two relocations in opposite
 * directions over the same two rows deadlock: pick (bin → packing) vs unpick (packing → bin),
 * replenishment vs an opposite move, AVAILABLE → QUARANTINE vs QUARANTINE → AVAILABLE. A target
 * that does not exist yet is created later by `ensurePosition`, after these locks, so it cannot
 * take part in a cycle. `target` may validate and throw; it runs before any lock is taken.
 * Returns the locked sources by (lower-case) id.
 * @throws Conflict CONCURRENT_CHANGE if a source changed status/lot between the read and the lock.
 */
export async function lockRelocation(
  ctx: OpCtx,
  sourceIds: string[],
  target: (src: PositionPeek) => Promise<RelocationTarget> | RelocationTarget,
): Promise<Map<string, PositionRow>> {
  const ids = [...new Set(sourceIds.map((id) => id.toLowerCase()))];
  const peeks = await rows<PositionPeek>(
    ctx.tx,
    sql`SELECT id, sku_id, stock_status, lot_code, holder_node_id, holder_container_id FROM stock_positions
        WHERE id IN (${sql.join(
          ids.map((id) => sql`${id}::uuid`),
          sql`, `,
        )}) AND warehouse_id = ${ctx.warehouseId}`,
  );
  if (peeks.length !== ids.length) throw new NotFound('Posição de stock');
  const lockIds = [...ids];
  for (const p of peeks) {
    const tg = await target(p);
    const existing = await row<{ id: string }>(
      ctx.tx,
      sql`SELECT id FROM stock_positions
          WHERE warehouse_id = ${ctx.warehouseId} AND sku_id = ${p.sku_id} AND stock_status = ${tg.status}
            AND lot_code = ${p.lot_code}
            AND holder_node_id IS NOT DISTINCT FROM ${tg.holder.nodeId ?? null}::uuid
            AND holder_container_id IS NOT DISTINCT FROM ${tg.holder.containerId ?? null}::uuid`,
    );
    if (existing) lockIds.push(existing.id);
  }
  const locked = await lockPositions(ctx, lockIds);
  const sources = new Map<string, PositionRow>();
  for (const p of peeks) {
    const src = locked.get(p.id)!;
    if (src.stock_status !== p.stock_status || src.lot_code !== p.lot_code) {
      throw new Conflict('A posição foi alterada entretanto; tente novamente', 'CONCURRENT_CHANGE');
    }
    sources.set(p.id, src);
  }
  return sources;
}

/**
 * Locks a move's source position and, when it already exists, its target position together in
 * ascending id order (`lockRelocation` with the status unchanged). Returns the locked source and
 * the target holder.
 * @throws Conflict CONCURRENT_CHANGE if the source changed status/lot between the read and the lock.
 */
export async function lockMoveSourceAndTarget(
  ctx: OpCtx,
  positionId: string,
  target: (src: { sku_id: string; stock_status: StockStatus; lot_code: string }) => Promise<Pick<Holder, 'nodeId' | 'containerId'>>,
): Promise<{ src: PositionRow; holder: Pick<Holder, 'nodeId' | 'containerId'> }> {
  let holder: Pick<Holder, 'nodeId' | 'containerId'> | undefined;
  const locked = await lockRelocation(ctx, [positionId], async (p) => {
    holder = await target(p);
    return { holder, status: p.stock_status };
  });
  return { src: locked.get(positionId.toLowerCase())!, holder: holder! };
}

/**
 * Resolves a scan to an article id: a barcode, then Reference 2 (unique), then the reference —
 * only when a single brand has it (the same reference under two brands is ambiguous: undefined).
 */
export async function skuIdForBarcode(ctx: Pick<OpCtx, 'tx' | 'companyId'>, scanned: string): Promise<string | undefined> {
  const n = normaliseRef(scanned);
  const r = await rows<{ id: string; k: number }>(
    ctx.tx,
    sql`(SELECT sku_id AS id, 1 AS k FROM sku_barcodes WHERE company_id = ${ctx.companyId} AND barcode = ${scanned} LIMIT 1)
        UNION ALL (SELECT id, 2 FROM skus WHERE company_id = ${ctx.companyId} AND ref2_norm = ${n})
        UNION ALL (SELECT id, 3 FROM skus WHERE company_id = ${ctx.companyId} AND code_norm = ${n} LIMIT 2)`,
  );
  const best = Math.min(...r.map((x) => x.k));
  const hits = r.filter((x) => x.k === best);
  return hits.length === 1 ? hits[0]!.id : undefined;
}

/** Appends a versioned domain event to the transactional outbox. */
export async function emitEvent(
  ctx: Pick<OpCtx, 'tx' | 'companyId'> & { warehouseId?: string | null },
  eventType: string,
  aggregateType: string,
  aggregateId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await ctx.tx.execute(
    sql`INSERT INTO domain_outbox (company_id, warehouse_id, event_type, event_version, aggregate_type, aggregate_id, payload)
        VALUES (${ctx.companyId}, ${ctx.warehouseId ?? null}, ${eventType}, 1, ${aggregateType}, ${aggregateId}, ${JSON.stringify(payload)}::jsonb)`,
  );
}

/** Next human-readable document number, e.g. ENT-PORTO-000001. */
export async function nextDocNumber(ctx: Pick<OpCtx, 'tx' | 'companyId'>, scope: string, docType: string): Promise<string> {
  const r = await one<{ v: string }>(
    ctx.tx,
    sql`INSERT INTO doc_sequences (company_id, scope, doc_type, next_value) VALUES (${ctx.companyId}, ${scope}, ${docType}, 2)
        ON CONFLICT (company_id, scope, doc_type) DO UPDATE SET next_value = doc_sequences.next_value + 1
        RETURNING (next_value - 1)::text AS v`,
  );
  return `${docType}-${scope}-${r.v.padStart(6, '0')}`;
}

/** Warehouse code used in document numbers. */
export async function warehouseCode(ctx: Pick<OpCtx, 'tx' | 'companyId' | 'warehouseId'>): Promise<string> {
  const r = await one<{ code: string }>(
    ctx.tx,
    sql`SELECT code FROM warehouses WHERE id = ${ctx.warehouseId} AND company_id = ${ctx.companyId}`,
  );
  return r.code;
}

/** A position whose stored balance disagrees with its ledger. */
export interface LedgerMismatch {
  position_id: string;
  on_hand: string;
  ledger: string;
}

/**
 * Ledger reconciliation (INVARIANT L1), routine form: positions whose balance differs from their
 * ledger total. The total per position is maintained by the database itself
 * (`position_ledger_totals`, AFTER INSERT trigger on the append-only ledger; ADR-0032), so this
 * reads one row per position and stays flat as the ledger grows. Must always return [].
 */
export async function reconcile(ctx: Pick<OpCtx, 'tx'> & { warehouseId: string }): Promise<LedgerMismatch[]> {
  return rows(
    ctx.tx,
    sql`SELECT p.id AS position_id, p.qty_on_hand::text AS on_hand, coalesce(t.total, 0.000)::text AS ledger
        FROM stock_positions p
        LEFT JOIN position_ledger_totals t ON t.position_id = p.id
        WHERE p.warehouse_id = ${ctx.warehouseId} AND p.qty_on_hand <> coalesce(t.total, 0)`,
  );
}

/**
 * Deep ledger reconciliation: sums the whole ledger per position (one pass, aggregate first)
 * and compares it with both the stored balance and the trigger-maintained total. Linear in
 * ledger size (≈10 s at 10 M rows on 2 vCPU); callers give it its own time budget.
 */
export async function reconcileFull(
  ctx: Pick<OpCtx, 'tx'> & { warehouseId: string },
): Promise<{ ledgerMismatches: LedgerMismatch[]; totalsMismatches: Array<{ position_id: string; total: string; ledger: string }> }> {
  const all = await rows<{ position_id: string; on_hand: string; total: string; ledger: string }>(
    ctx.tx,
    sql`SELECT p.id AS position_id, p.qty_on_hand::text AS on_hand,
               coalesce(t.total, 0.000)::text AS total, coalesce(s.sum, 0.000)::text AS ledger
        FROM stock_positions p
        LEFT JOIN (SELECT position_id, sum(qty_delta) AS sum FROM inventory_ledger
                    WHERE warehouse_id = ${ctx.warehouseId} GROUP BY position_id) s ON s.position_id = p.id
        LEFT JOIN position_ledger_totals t ON t.position_id = p.id
        WHERE p.warehouse_id = ${ctx.warehouseId}
          AND (p.qty_on_hand <> coalesce(s.sum, 0) OR coalesce(t.total, 0) <> coalesce(s.sum, 0))`,
  );
  return {
    ledgerMismatches: all
      .filter((r) => cmp(r.on_hand, r.ledger) !== 0)
      .map(({ position_id, on_hand, ledger }) => ({ position_id, on_hand, ledger })),
    totalsMismatches: all
      .filter((r) => cmp(r.total, r.ledger) !== 0)
      .map(({ position_id, total, ledger }) => ({ position_id, total, ledger })),
  };
}

/**
 * Reservation reconciliation (INVARIANT R1): positions whose reserved quantity differs from the
 * sum of their ACTIVE reservations. Aggregates the active reservations first (partial index), so
 * reservation history does not slow it down. Must always return [].
 */
export async function reconcileReservations(ctx: Pick<OpCtx, 'tx'> & { warehouseId: string }): Promise<Array<{ position_id: string }>> {
  return rows(
    ctx.tx,
    sql`SELECT p.id AS position_id FROM stock_positions p
        LEFT JOIN (SELECT position_id, sum(qty_open) AS open FROM reservations
                    WHERE warehouse_id = ${ctx.warehouseId} AND status = 'ACTIVE' GROUP BY position_id) r ON r.position_id = p.id
        WHERE p.warehouse_id = ${ctx.warehouseId} AND p.qty_reserved <> coalesce(r.open, 0)`,
  );
}

/** Free (unreserved) quantity of a position. */
export function freeQty(p: PositionRow): string {
  return sub(p.qty_on_hand, p.qty_reserved);
}

/** Throws InsufficientStock when `qty` exceeds the free quantity of `p`. */
export function assertFree(p: PositionRow, qty: string): void {
  if (cmp(qty, freeQty(p)) > 0) throw new InsufficientStock();
}
