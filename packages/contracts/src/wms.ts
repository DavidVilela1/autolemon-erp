/**
 * @file WMS command and query contracts (strict Zod schemas).
 * @module contracts (owning module: WMS)
 *
 * All mutation DTOs use `.strict()` so unknown/extra writable fields are rejected (mass
 * assignment defence). Server-owned fields (ids, company, warehouse, status, counters,
 * actor) never appear in input schemas: they are derived from the authenticated session and
 * the database.
 */
import { z } from 'zod';
import { ArticleRef, Barcode, Code, Qty, QtyOrZero, SafeLine, SafeText, Uuid } from './common.js';

/** Fixed storage-node kinds (warehouse topology). */
export const NODE_KINDS = ['ZONE', 'AISLE', 'RACK', 'SHELF', 'BIN', 'LOCATION', 'STAGING', 'INSPECTION', 'QUARANTINE', 'DISPATCH'] as const;
/** Storage node kind. */
export type NodeKind = (typeof NODE_KINDS)[number];

/** Movable container kinds. PACKAGE is created by packing and leaves with dispatch. */
export const CONTAINER_KINDS = ['BOX', 'TOTE', 'PALLET', 'PACKAGE'] as const;
/** Container kind. */
export type ContainerKind = (typeof CONTAINER_KINDS)[number];

/**
 * Stock status of a position. Only AVAILABLE counts towards available-to-allocate.
 * RECEIVED = received into staging, awaiting putaway. PICKED = picked/packed awaiting dispatch.
 */
export const STOCK_STATUSES = ['AVAILABLE', 'RECEIVED', 'INSPECTION', 'QUARANTINE', 'DAMAGED', 'PICKED'] as const;
/** Stock status type. */
export type StockStatus = (typeof STOCK_STATUSES)[number];

/** Lot/serial tracking mode of a SKU. */
export const TRACKING_MODES = ['NONE', 'LOT', 'SERIAL'] as const;

/** Exactly one holder: a fixed node or a movable container. */
export const HolderRef = z
  .object({
    nodeId: Uuid.optional(),
    containerId: Uuid.optional(),
  })
  .strict()
  .refine((h) => (h.nodeId ? 1 : 0) + (h.containerId ? 1 : 0) === 1, 'Indique exatamente um local OU uma caixa');
/** Holder reference type. */
export type HolderRefInput = z.infer<typeof HolderRef>;

const Lot = SafeLine(40).optional();

/** Lot expiry date (YYYY-MM-DD); requires a lot. Drives FEFO allocation. */
const ExpiresOn = z.iso.date().optional();

/**
 * Scan confirmation of the destination: the code read from the destination's label (location
 * code or container code). Optional in the API for compatibility; the pt-PT UI always sends it,
 * and when present the server refuses a mismatch (SCAN_MISMATCH).
 */
const ScanConfirm = Barcode.optional();

/** Validated optional simple attributes (JSONB). Only flat string/number/boolean values. */
export const SkuAttributes = z
  .record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.union([SafeLine(200), z.number().finite(), z.boolean()]))
  .refine((r) => Object.keys(r).length <= 30, 'Máximo 30 atributos');

// ---------------------------------------------------------------- topology

/** Create a fixed storage node. Nesting rules are enforced server-side (see WMS_STATE_MACHINES.md). */
export const CreateNodeInput = z
  .object({
    parentId: Uuid.optional(),
    kind: z.enum(NODE_KINDS),
    code: Code,
    name: SafeLine(80),
    holdsStock: z.boolean().optional(),
  })
  .strict();

/**
 * Rename and/or (de)activate a node. Codes are immutable (printed on labels). Deactivation is
 * refused while the node or anything below it holds stock, containers or open tasks.
 */
export const UpdateNodeInput = z
  .object({ name: SafeLine(80).optional(), active: z.boolean().optional() })
  .strict()
  .refine((v) => v.name !== undefined || v.active !== undefined, 'Nada para alterar');

/** Create a movable container placed at a fixed node. */
export const CreateContainerInput = z
  .object({
    code: Code,
    kind: z.enum(['BOX', 'TOTE', 'PALLET']),
    nodeId: Uuid,
  })
  .strict();

/** Move a whole container (contents move with it, no redistribution). */
export const MoveContainerInput = z.object({ toNodeId: Uuid, reason: SafeLine(200).optional(), scan: ScanConfirm }).strict();

// ---------------------------------------------------------------- SKU master

/** Brand name: required, compared case-insensitively. */
const Brand = SafeLine(80).refine((s) => s.length > 0, 'Marca obrigatória');
/** Article weight in kg (up to 999 999.999). */
const WeightKg = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim().replace(',', '.')))
  .refine((s) => /^\d{1,6}(\.\d{1,3})?$/.test(s) && Number(s) > 0, 'Peso inválido (kg, máx. 3 casas decimais)');

/** Decimal typed by a person: a comma is accepted as the decimal separator. */
const decimalText = (v: string | number) => (typeof v === 'number' ? String(v) : v.trim().replace(',', '.'));
/** Unit cost in EUR without IVA (up to 4 decimals). */
export const UnitCost = z
  .union([z.number(), z.string()])
  .transform(decimalText)
  .refine((s) => /^\d{1,10}(\.\d{1,4})?$/.test(s), 'Custo inválido (€, máx. 4 casas decimais)');
/** Markup on cost in percent (sale price without IVA = cost × (1 + margin/100)), 0–10 000. */
export const MarginPct = z
  .union([z.number(), z.string()])
  .transform(decimalText)
  .refine((s) => /^\d{1,5}(\.\d{1,2})?$/.test(s) && Number(s) <= 10000, 'Margem inválida (%, máx. 2 casas decimais)');
/** IVA rate applied to costs and prices: mainland Portugal standard rate (owner, 2026-12-02). */
export const VAT_RATE = '0.23';

/** Supplier (simple list; purchasing is a later module). */
export const CreateSupplierInput = z.object({ name: SafeLine(120).refine((s) => s.length > 0, 'Nome obrigatório') }).strict();

/** Minimum stock of an article in one warehouse ("Stock baixo" at or below it). */
export const MinStockInput = z.object({ warehouseId: Uuid, minQty: Qty.nullable() }).strict();

/**
 * Create a company-owned article. Identity is Brand + Reference (`code`), unique per company
 * ignoring case, spaces and separators.
 */
export const CreateSkuInput = z
  .object({
    code: ArticleRef,
    brand: Brand,
    description: SafeLine(200).refine((s) => s.length > 0, 'Descrição obrigatória'),
    ref2: ArticleRef.optional(),
    tecdocRef: ArticleRef.optional(),
    familyId: Uuid.optional(),
    weightKg: WeightKg.optional(),
    marginPct: MarginPct.optional(),
    baseUom: z
      .string()
      .regex(/^[A-Z]{1,8}$/)
      .default('UN'),
    tracking: z.enum(TRACKING_MODES).default('NONE'),
    barcodes: z
      .array(
        z
          .object({
            barcode: Barcode,
            uom: z.string().regex(/^[A-Z]{1,8}$/),
            qtyPerUom: Qty,
          })
          .strict(),
      )
      .max(20)
      .default([]),
    minStock: z
      .array(MinStockInput.extend({ minQty: Qty }))
      .max(50)
      .default([]),
    attributes: SkuAttributes.optional(),
  })
  .strict();

/** Edit an article's data (absent = unchanged, null = clear). Barcodes and tracking are not editable here. */
export const UpdateSkuInput = z
  .object({
    code: ArticleRef.optional(),
    brand: Brand.optional(),
    description: SafeLine(200)
      .refine((s) => s.length > 0, 'Descrição obrigatória')
      .optional(),
    ref2: ArticleRef.nullable().optional(),
    tecdocRef: ArticleRef.nullable().optional(),
    familyId: Uuid.nullable().optional(),
    weightKg: WeightKg.nullable().optional(),
    marginPct: MarginPct.nullable().optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0, 'Nada para alterar');

/** Article search filters (company-level list). */
/**
 * Technical-attribute filter of a search, sent as a repeated `attr` query parameter:
 * `<attributeId>:<min>:<max>` for numbers (either bound may be empty) or `<attributeId>=<text>`.
 */
export const AttrFilter = z.string().transform((s, ctx) => {
  const num = /^([0-9a-f-]{36}):(-?\d{1,10}(?:[.,]\d{1,4})?)?:(-?\d{1,10}(?:[.,]\d{1,4})?)?$/.exec(s);
  if (num && (num[2] || num[3])) {
    const n = (v?: string) => (v ? v.replace(',', '.') : null);
    return { attributeId: num[1]!, min: n(num[2]), max: n(num[3]), text: null };
  }
  const txt = /^([0-9a-f-]{36})=([^\p{Cc}]{1,80})$/u.exec(s);
  if (txt) return { attributeId: txt[1]!, min: null, max: null, text: txt[2]!.trim().toUpperCase() };
  ctx.addIssue({ code: 'custom', message: 'Filtro de atributo inválido' });
  return z.NEVER;
});
/** One parsed attribute filter. */
export type AttrFilterValue = z.infer<typeof AttrFilter>;
/** Up to five attribute filters; a single query value arrives as a string, several as an array. */
export const AttrFilters = z.preprocess((v) => (v === undefined ? undefined : [v].flat()), z.array(AttrFilter).max(5).optional());

/** Article search filters. */
export const SkuQuery = z
  .object({
    q: SafeLine(60).optional(),
    brand: SafeLine(80).optional(),
    familyId: Uuid.optional(),
    attr: AttrFilters,
    limit: z.coerce.number().int().min(1).max(500).default(100),
  })
  .strict();

/** Stock availability of an article in a warehouse: none, at or below its minimum, above it. */
export const AVAILABILITY = ['SEM_STOCK', 'STOCK_BAIXO', 'EM_STOCK'] as const;
/** Stock screen search: article filters plus availability (COM_STOCK = low or in stock). */
export const StockArticleQuery = SkuQuery.extend({ availability: z.enum([...AVAILABILITY, 'COM_STOCK']).optional() }).strict();

/** Family (top level) or sub-family (with parentId). Two levels only. */
export const CreateFamilyInput = z
  .object({ name: SafeLine(80).refine((s) => s.length > 0, 'Nome obrigatório'), parentId: Uuid.optional() })
  .strict();
/** Rename a family. */
export const RenameFamilyInput = z.object({ name: SafeLine(80).refine((s) => s.length > 0, 'Nome obrigatório') }).strict();

/**
 * Declare that an article is equivalent to a brand reference (stocked or not). Equivalence is
 * transitive: linking merges the two groups.
 */
/** OEM = original-equipment reference; AFTERMARKET = equivalent from another maker (default). */
export const EQUIVALENCE_KINDS = ['OEM', 'AFTERMARKET'] as const;
/** Adds a reference to the article's equivalence group. */
export const AddEquivalenceInput = z
  .object({ brand: Brand, reference: ArticleRef, kind: z.enum(EQUIVALENCE_KINDS).default('AFTERMARKET') })
  .strict();

/**
 * An old reference that now leads to this article: SUPERSEDED (replaced by it) or OBSOLETE
 * (withdrawn by its maker; this article is the alternative).
 */
export const SUPERSESSION_KINDS = ['SUPERSEDED', 'OBSOLETE'] as const;
/** Adds an old reference to an article. */
export const AddSupersessionInput = z
  .object({ brand: Brand, reference: ArticleRef, kind: z.enum(SUPERSESSION_KINDS), note: SafeLine(300).optional() })
  .strict();

/** Cross-reference lookup: any reference (OEM, aftermarket, old). */
export const CrossReferenceQuery = z.object({ ref: ArticleRef }).strict();

/** Technical attribute definition (e.g. "Altura", mm, NUMBER), for one family or all articles. */
export const CreateAttributeInput = z
  .object({
    name: SafeLine(60).refine((s) => s.trim().length > 0, 'Nome obrigatório'),
    unit: SafeLine(12).optional(),
    dataType: z.enum(['NUMBER', 'TEXT']),
    familyId: Uuid.optional(),
  })
  .strict();
/** Changes an attribute definition. */
export const UpdateAttributeInput = z
  .object({
    name: SafeLine(60)
      .refine((s) => s.trim().length > 0, 'Nome obrigatório')
      .optional(),
    unit: SafeLine(12).nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict();
/** Attribute definition list filters. */
export const AttributeQuery = z.object({ familyId: Uuid.optional(), includeInactive: z.coerce.boolean().optional() }).strict();

/** Values of an article's attributes; `value: null` clears one. Numbers accept a decimal comma. */
export const SetAttributeValuesInput = z
  .object({
    values: z.array(z.object({ attributeId: Uuid, value: SafeLine(80).nullable() }).strict()).max(50),
  })
  .strict();

// ---------------------------------------------------------------- stock

/** Opening stock / initial load (requires wms.adjust). */
export const OpeningStockInput = z
  .object({
    lines: z
      .array(z.object({ skuId: Uuid, to: HolderRef, qty: Qty, lot: Lot, expiresOn: ExpiresOn }).strict())
      .min(1)
      .max(500),
    note: SafeText(500).optional(),
  })
  .strict();

/** Generic internal move of stock from a position to a holder (status preserved). */
export const MoveStockInput = z
  .object({
    positionId: Uuid,
    qty: Qty,
    to: HolderRef,
    reason: SafeLine(200).optional(),
    scan: ScanConfirm,
  })
  .strict();

/**
 * Quality status change of unreserved stock (wms.adjust): block AVAILABLE stock
 * (→ QUARANTINE/DAMAGED/INSPECTION) or release it (→ AVAILABLE, also requires step-up).
 * Optionally moves it at the same time (e.g. quarantine area → shelf).
 */
export const ChangeStockStatusInput = z
  .object({
    positionId: Uuid,
    qty: Qty,
    toStatus: z.enum(['AVAILABLE', 'QUARANTINE', 'DAMAGED', 'INSPECTION']),
    to: HolderRef.optional(),
    reason: SafeText(500),
  })
  .strict();

/** Direct audited adjustment (requires wms.adjust + step-up). */
export const AdjustStockInput = z
  .object({
    positionId: Uuid,
    qtyDelta: z
      .union([z.number(), z.string()])
      .transform((v) => String(v).trim())
      .refine((s) => /^-?\d{1,10}(\.\d{1,3})?$/.test(s) && Number(s) !== 0, 'Delta inválido'),
    reasonCode: z.enum(['DAMAGE', 'LOSS', 'FOUND', 'DATA_ERROR', 'OTHER']),
    note: SafeText(500),
  })
  .strict();

// ---------------------------------------------------------------- inbound

/** WMS-native inbound document (no purchase order required). */
export const CreateInboundInput = z
  .object({
    kind: z.enum(['EXPECTED', 'UNPLANNED']),
    externalRef: SafeLine(80).optional(),
    note: SafeText(500).optional(),
    supplierId: Uuid.optional(),
    lines: z
      .array(z.object({ skuId: Uuid, qtyExpected: Qty, unitCost: UnitCost.optional() }).strict())
      .max(500)
      .default([]),
  })
  .strict();

/** Replace lines of a DRAFT inbound document (self-service draft correction). */
export const ReplaceInboundLinesInput = z
  .object({ lines: z.array(z.object({ skuId: Uuid, qtyExpected: Qty, unitCost: UnitCost.optional() }).strict()).max(500) })
  .strict();

/**
 * Administrator only: set the supplier and the unit costs of an inbound document, in any state
 * except cancelled (the invoice often arrives after the goods). null clears a cost.
 */
export const InboundCostsInput = z
  .object({
    supplierId: Uuid.nullable().optional(),
    lines: z
      .array(z.object({ lineId: Uuid, unitCost: UnitCost.nullable() }).strict())
      .max(500)
      .default([]),
  })
  .strict();

/** Receive (possibly partial) quantities into a staging/inspection node. */
export const ReceiveInput = z
  .object({
    stagingNodeId: Uuid,
    damagedNodeId: Uuid.optional(),
    lines: z
      .array(
        z
          .object({
            lineId: Uuid.optional(),
            skuId: Uuid.optional(),
            barcode: Barcode.optional(),
            qty: Qty,
            condition: z.enum(['GOOD', 'DAMAGED']).default('GOOD'),
            lot: Lot,
            expiresOn: ExpiresOn,
          })
          .strict()
          .refine((l) => l.lineId || l.skuId || l.barcode, 'Indique linha, artigo ou código de barras'),
      )
      .min(1)
      .max(200),
  })
  .strict();

/** Complete (possibly partially) a putaway task. */
export const CompletePutawayInput = z.object({ qty: Qty, to: HolderRef, scan: ScanConfirm }).strict();

// ---------------------------------------------------------------- outbound

/** WMS-native outbound request (no sales order required). */
export const CreateOutboundInput = z
  .object({
    externalRef: SafeLine(80).optional(),
    recipientContact: SafeText(500).optional(),
    lines: z
      // `lot`: only that lot/serial may be allocated to the line (otherwise FEFO/FIFO).
      .array(z.object({ skuId: Uuid, qty: Qty, lot: Lot }).strict())
      .min(1)
      .max(500),
  })
  .strict();

/** Replace lines of a DRAFT outbound request. */
export const ReplaceOutboundLinesInput = z
  .object({
    lines: z
      .array(z.object({ skuId: Uuid, qty: Qty, lot: Lot }).strict())
      .min(1)
      .max(500),
  })
  .strict();

/** Pick against a reservation with mandatory barcode verification. */
export const PickInput = z
  .object({
    reservationId: Uuid,
    qty: QtyOrZero,
    barcode: Barcode,
    packingNodeId: Uuid,
    closeShort: z.boolean().default(false),
  })
  .strict();

/** Create a traceable package for an outbound order at the packing (DISPATCH) node. */
export const CreatePackageInput = z.object({ code: Code, nodeId: Uuid }).strict();

/** Pack picked units into a package. */
export const PackInput = z.object({ packageId: Uuid, lineId: Uuid, qty: Qty, barcode: Barcode }).strict();

/**
 * Return picked-but-unpacked units of a line from a packing (DISPATCH) node back to storage
 * (customer cancelled, wrong pick, overpick). Stock becomes AVAILABLE again at `to`.
 */
export const UnpickInput = z.object({ lineId: Uuid, qty: Qty, fromNodeId: Uuid, to: HolderRef, reason: SafeLine(200).optional() }).strict();

/** Take packed (not yet dispatched) units of a line back out of a package. */
export const UnpackInput = z.object({ packageId: Uuid, lineId: Uuid, qty: Qty }).strict();

/** Dispatch selected packages (partial dispatch allowed). */
export const DispatchInput = z.object({ packageIds: z.array(Uuid).min(1).max(100), carrierRef: SafeLine(80).optional() }).strict();

/** Close an outbound order; optionally create a backorder for unfulfilled quantities. */
export const CloseOutboundInput = z.object({ createBackorder: z.boolean().default(false) }).strict();

// ---------------------------------------------------------------- transfers

/** Inter-warehouse transfer request. */
export const CreateTransferInput = z
  .object({
    sourceWarehouseId: Uuid,
    destWarehouseId: Uuid,
    lines: z
      .array(z.object({ skuId: Uuid, qty: Qty }).strict())
      .min(1)
      .max(200),
  })
  .strict();

/** Source-side dispatch of a transfer from specific source positions. */
export const DispatchTransferInput = z
  .object({
    lines: z
      .array(z.object({ lineId: Uuid, positionId: Uuid, qty: Qty }).strict())
      .min(1)
      .max(200),
  })
  .strict();

/** Destination-side receipt of a transfer into staging. */
export const ReceiveTransferInput = z
  .object({
    stagingNodeId: Uuid,
    lines: z
      // `lot` picks the lot bucket to receive; omitted → lots in transit are received in lot-code order.
      .array(z.object({ lineId: Uuid, qty: Qty, lot: Lot }).strict())
      .min(1)
      .max(200),
  })
  .strict();

// ---------------------------------------------------------------- returns

/** Warehouse return receipt into an inspection node (no CRM needed). */
export const CreateReturnInput = z
  .object({
    externalRef: SafeLine(80).optional(),
    inspectionNodeId: Uuid,
    lines: z
      .array(z.object({ skuId: Uuid, qty: Qty, lot: Lot, expiresOn: ExpiresOn }).strict())
      .min(1)
      .max(200),
  })
  .strict();

/** Disposition after inspection. */
export const ReturnDispositionInput = z
  .object({
    lines: z
      .array(
        z
          .object({
            lineId: Uuid,
            disposition: z.enum(['SALEABLE', 'QUARANTINE', 'DAMAGED', 'SCRAP']),
            qty: Qty,
            to: HolderRef.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

// ---------------------------------------------------------------- counts

/** Open a stock count session. */
export const CreateCountInput = z
  .object({
    kind: z.enum(['FULL', 'PARTIAL', 'CYCLE']),
    nodeIds: z.array(Uuid).max(500).default([]),
    skuIds: z.array(Uuid).max(500).default([]),
  })
  .strict();

/** Record a counted quantity for a count line. */
export const RecordCountInput = z.object({ qtyCounted: QtyOrZero }).strict();

/** Record stock found during counting that the system did not expect. */
export const FoundStockInput = z.object({ skuId: Uuid, holder: HolderRef, qtyCounted: Qty, lot: Lot, expiresOn: ExpiresOn }).strict();

// ---------------------------------------------------------------- replenishment & corrections

/** Upsert a replenishment rule for a pick location. */
export const ReplenishmentRuleInput = z.object({ skuId: Uuid, pickNodeId: Uuid, minQty: QtyOrZero, targetQty: Qty }).strict();

/** Execute a replenishment move. */
export const ExecuteReplenishmentInput = z.object({ ruleId: Uuid, fromPositionId: Uuid, qty: Qty, scan: ScanConfirm }).strict();

/** Reverse a posted inventory transaction with a compensating transaction. */
export const ReverseTransactionInput = z.object({ reason: SafeLine(200) }).strict();

/** Ledger / activity search filters. */
export const LedgerQuery = z
  .object({
    skuId: Uuid.optional(),
    type: z
      .string()
      .regex(/^[A-Z_]{1,40}$/)
      .optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  })
  .strict();

/**
 * Activity (ledger) CSV export: same filters as LedgerQuery, but a bounded period is required
 * (`from` mandatory, at most 366 days) instead of a row limit, so exports are complete for the
 * period and cannot become an unbounded dump. Hard cap: 100 000 rows (refused beyond).
 */
export const LedgerExportQuery = z
  .object({
    skuId: Uuid.optional(),
    type: z
      .string()
      .regex(/^[A-Z_]{1,40}$/)
      .optional(),
    from: z.iso.datetime(),
    to: z.iso.datetime().optional(),
  })
  .strict()
  .refine((v) => {
    const to = v.to ? Date.parse(v.to) : Date.now();
    const from = Date.parse(v.from);
    return to >= from && to - from <= 366 * 24 * 3600_000;
  }, 'Período inválido (máximo 366 dias)');

/** Near-expiry report: lots on hand expiring within `days` (0–365, default 30), expired included. */
export const ExpiryReportQuery = z.object({ days: z.coerce.number().int().min(0).max(365).default(30) }).strict();

/**
 * Cross-document search inside one warehouse: document numbers and external references
 * (inbound, outbound, transfers touching the warehouse, returns, counts), SKUs (code,
 * description, barcode), locations and containers. Plain text; LIKE wildcards are escaped.
 */
export const SearchQuery = z
  .object({
    q: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^\P{Cc}*$/u, 'Caracteres inválidos'),
  })
  .strict();
