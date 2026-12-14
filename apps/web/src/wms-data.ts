/**
 * @file Typed data loaders shared by WMS screens.
 * @module web
 */
import { api } from './api';

/** Generic API row (all values arrive as strings/numbers/nulls). */
export type Row = Record<string, string | null>;

/** Storage node. */
export interface NodeRow {
  id: string;
  parentId: string | null;
  kind: string;
  code: string;
  name: string;
  holdsStock: boolean;
  depth: number;
  path: string;
  active: boolean;
}

/** Container. */
export interface ContainerRow {
  id: string;
  code: string;
  kind: string;
  status: string;
  nodeId: string;
  nodePath: string;
  qtyTotal: string;
}

/** SKU. */
export interface SkuRow {
  id: string;
  code: string;
  brand: string;
  description: string;
  ref2: string | null;
  tecdocRef: string | null;
  familyId: string | null;
  familyName: string | null;
  parentFamilyName: string | null;
  weightKg: string | null;
  baseUom: string;
  status: string;
  barcodes: Array<{ barcode: string; uom: string; qtyPerUom: string }>;
  minStock: Array<{ warehouseId: string; minQty: string }>;
  lastSupplier: string | null;
  /** Present for administrators only (cost, margin and prices are admin-only). */
  marginPct?: string | null;
  lastCost?: string | null;
  lastCostWithVat?: string | null;
  salePrice?: string | null;
  salePriceWithVat?: string | null;
}

/** Supplier (simple list). */
export interface SupplierRow {
  id: string;
  name: string;
}
/** Loads the company's suppliers. */
export const loadSuppliers = () => api<SupplierRow[]>('GET', '/api/wms/suppliers');

/** Article family or sub-family (parentId set). */
export interface FamilyRow {
  id: string;
  parentId: string | null;
  name: string;
  articles: number;
}

/** Article label for selects: the reference alone is not unique across brands. */
export const skuLabel = (s: Pick<SkuRow, 'code' | 'brand' | 'description'>) => `${s.code} · ${s.brand} · ${s.description}`;
/** "Family › Sub-family" label. */
export const familyLabel = (f: FamilyRow, all: FamilyRow[]) =>
  f.parentId ? `${all.find((p) => p.id === f.parentId)?.name ?? '?'} › ${f.name}` : f.name;
/** Loads the family tree (parents first, each followed by its sub-families). */
export const loadFamilies = () => api<FamilyRow[]>('GET', '/api/wms/families');

/** Warehouse-scoped base path. */
export const wp = (wh: string) => `/api/wms/w/${wh}`;

/** Loads nodes of a warehouse. */
export const loadNodes = (wh: string) => api<NodeRow[]>('GET', `${wp(wh)}/nodes`);
/** Loads containers of a warehouse. */
export const loadContainers = (wh: string) => api<ContainerRow[]>('GET', `${wp(wh)}/containers`);
/** Loads SKUs (optional search). */
export const loadSkus = (q = '', filters: { brand?: string; familyId?: string } = {}) => {
  const p = new URLSearchParams(Object.entries({ q, ...filters }).filter(([, v]) => v) as Array<[string, string]>);
  return api<SkuRow[]>('GET', `/api/wms/skus${p.size ? `?${p}` : ''}`);
};
/** Loads positions (optionally for one SKU). */
export const loadPositions = (wh: string, skuId?: string) => api<Row[]>('GET', `${wp(wh)}/stock${skuId ? `?skuId=${skuId}` : ''}`);

/** Select options for nodes of given kinds. */
export function nodeOptions(nodes: NodeRow[] | undefined, kinds?: string[]) {
  return (nodes ?? [])
    .filter((n) => n.active && n.holdsStock && (!kinds || kinds.includes(n.kind)))
    .map((n) => ({ value: n.id, label: `${n.path} (${n.kind})` }));
}

/** Holder options: stock-holding nodes plus active non-package containers. */
export function holderOptions(nodes: NodeRow[] | undefined, containers: ContainerRow[] | undefined, kinds = ['SHELF', 'BIN', 'LOCATION']) {
  return [
    ...nodeOptions(nodes, kinds).map((o) => ({ ...o, value: `n:${o.value}` })),
    ...(containers ?? [])
      .filter((c) => c.status === 'ACTIVE' && c.kind !== 'PACKAGE')
      .map((c) => ({ value: `c:${c.id}`, label: `Caixa ${c.code} @ ${c.nodePath}` })),
  ];
}

/** Converts a holder option value into the API HolderRef. */
export function holderRef(v: string): { nodeId?: string; containerId?: string } {
  return v.startsWith('c:') ? { containerId: v.slice(2) } : { nodeId: v.slice(2) };
}

/** Document states in pt-PT with the pill tone: finished = ok, cancelled = neutral, otherwise open work. */
const DOC_STATUS: Record<string, [string, 'ok' | 'warn' | 'neutral']> = {
  DRAFT: ['Rascunho', 'warn'],
  OPEN: ['Aberta', 'warn'],
  RECEIVING: ['Em receção', 'warn'],
  ALLOCATED: ['Alocada', 'warn'],
  IN_PROGRESS: ['Em curso', 'warn'],
  IN_TRANSIT: ['Em trânsito', 'warn'],
  PARTIALLY_RECEIVED: ['Parcialmente recebida', 'warn'],
  RECEIVED: ['Recebida', 'ok'],
  INSPECTION: ['Em inspeção', 'warn'],
  SUBMITTED: ['Submetida', 'warn'],
  APPROVED: ['Aprovada', 'ok'],
  CONFIRMED: ['Confirmada', 'ok'],
  DONE: ['Concluída', 'ok'],
  DISPATCHED: ['Expedida', 'ok'],
  CLOSED: ['Fechada', 'ok'],
  CANCELLED: ['Anulada', 'neutral'],
};
/** pt-PT label of a document state (unknown states are shown as they are). */
export const docStatusLabel = (s: string | null | undefined) => (s ? (DOC_STATUS[s]?.[0] ?? s) : '—');
/** Pill tone of a document state. */
export const docStatusTone = (s: string | null | undefined) => (s ? (DOC_STATUS[s]?.[1] ?? 'neutral') : 'neutral');

/** Human labels for stock statuses (pt-PT). */
export const STATUS_PT: Record<string, string> = {
  AVAILABLE: 'Disponível',
  RECEIVED: 'Recebido (por arrumar)',
  INSPECTION: 'Em inspeção',
  QUARANTINE: 'Quarentena',
  DAMAGED: 'Danificado',
  PICKED: 'Separado',
};
