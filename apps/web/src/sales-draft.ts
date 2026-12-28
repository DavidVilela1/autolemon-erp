/**
 * @file The order being prepared at the counter (ADR-0042): customer, identified vehicle and
 * lines picked in Identificação / Pesquisa de peças, carried to the Encomendas form. In memory
 * only — it lasts while the tab is open and is cleared when the order is created.
 * @module web
 */
import { useSyncExternalStore } from 'react';

/** Article as the Sales article search returns it. */
export interface DraftArticle {
  id: string;
  code: string;
  brand: string;
  description: string;
  available: string;
  salePrice: string | null;
  salePriceWithVat: string | null;
}
/** A line being written: price and discount empty = the defaults (article price, customer discount). */
export interface DraftLine {
  article: DraftArticle;
  qty: string;
  unitPrice: string;
  discountPct: string;
}
/** Vehicle summary shown on the form. */
export interface DraftVehicle {
  id: string;
  label: string;
}
/** The whole order in preparation. */
export interface SalesDraft {
  customerId: string;
  vehicle: DraftVehicle | null;
  lines: DraftLine[];
}

const EMPTY: SalesDraft = { customerId: '', vehicle: null, lines: [] };
let state: SalesDraft = EMPTY;
const listeners = new Set<() => void>();

/** Replaces part of the draft and notifies the screens using it. */
export function setDraft(patch: Partial<SalesDraft>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

/** Adds one unit of an article (or one more, if it is already a line). */
export function addToDraft(article: DraftArticle): void {
  const i = state.lines.findIndex((l) => l.article.id === article.id);
  setDraft({
    lines:
      i < 0
        ? [...state.lines, { article, qty: '1', unitPrice: '', discountPct: '' }]
        : state.lines.map((l, j) => (j === i ? { ...l, qty: String(Number(l.qty.replace(',', '.')) + 1) } : l)),
  });
}

/** Empties the draft (after the order is created). */
export function clearDraft(): void {
  setDraft(EMPTY);
}

/** The current draft, re-rendering on change. */
export function useSalesDraft(): SalesDraft {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
}
