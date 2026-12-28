/**
 * @file Company-owned article master: Brand + Reference identity, in-house and TecDoc
 * references, families, weight, minimum stock per warehouse, equivalences, barcodes and
 * validated CSV import (ADR-0034).
 * @module wms
 *
 * The article master is company-level (shared by all warehouses of a tenant). The TecDoc
 * reference is plain text: there is no catalogue integration. Suppliers and margins (ADR-0035)
 * live here too; costs come from receipt lines (inbound).
 */
import { randomUUID } from 'node:crypto';
import { type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  AddEquivalenceInput,
  type AttrFilterValue,
  CreateFamilyInput,
  CreateSupplierInput,
  CreateSkuInput,
  MinStockInput,
  normaliseRef,
  RenameFamilyInput,
  SkuQuery,
  UpdateSkuInput,
  VAT_RATE,
} from '@autolemon/contracts';
import { Conflict, Forbidden, NotFound, ValidationFailed } from '../common/errors.js';
import { CsvError, isFormulaLike, parseCsv } from '../common/csv.js';
import type { Database, Tx } from '../db/database.js';
import { one, row, rows } from '../db/database.js';
import { type Actor, companyScope, requirePermission } from '../platform/authz/actor.js';
import type { AuditService } from '../platform/audit/audit.service.js';

/** Expected CSV header for article import (order-insensitive, case-insensitive). */
export const SKU_CSV_COLUMNS = ['code', 'brand', 'description', 'base_uom', 'ref2', 'tecdoc_ref', 'weight_kg', 'barcode'] as const;

type SkuInput = z.infer<typeof CreateSkuInput>;

/** Brand as the database compares it (`brand_norm`, migration 0013). */
const brandNorm = (brand: string) => sql`regexp_replace(upper(btrim(${brand}::text)), '\\s+', ' ', 'g')`;

/**
 * Article columns returned by the list and detail endpoints. Cost, margin and prices are added
 * for administrators only (owner rule, 2026-12-02); the last supplier is visible to everyone.
 * Last cost = unit cost of the most recent receipt line that has one; sale price without IVA =
 * last cost × (1 + margin/100), rounded to cents; IVA is applied to the rounded net price.
 */
const articleColumns = (admin: boolean) => sql`s.id, s.code, s.brand, s.description, s.ref2, s.tecdoc_ref AS "tecdocRef",
  s.family_id AS "familyId", f.name AS "familyName", pf.name AS "parentFamilyName", s.weight_kg::text AS "weightKg",
  s.base_uom AS "baseUom", s.tracking, s.status, s.attributes,
  coalesce((SELECT json_agg(json_build_object('barcode', b.barcode, 'uom', b.uom, 'qtyPerUom', b.qty_per_uom) ORDER BY b.barcode)
    FROM sku_barcodes b WHERE b.sku_id = s.id), '[]') AS barcodes,
  coalesce((SELECT json_agg(json_build_object('warehouseId', m.warehouse_id, 'minQty', m.min_qty::text) ORDER BY m.warehouse_id)
    FROM sku_min_stock m WHERE m.sku_id = s.id), '[]') AS "minStock",
  ls.name AS "lastSupplier", ls.at AS "lastSupplierAt"
  ${
    admin
      ? sql`, s.margin_pct::text AS "marginPct", lc.unit_cost::text AS "lastCost", lc.at AS "lastCostAt",
          round(lc.unit_cost * (1 + ${VAT_RATE}::numeric), 4)::text AS "lastCostWithVat",
          round(lc.unit_cost * (1 + s.margin_pct / 100), 2)::text AS "salePrice",
          round(round(lc.unit_cost * (1 + s.margin_pct / 100), 2) * (1 + ${VAT_RATE}::numeric), 2)::text AS "salePriceWithVat"`
      : sql``
  }`;
const ARTICLE_FROM = sql`skus s LEFT JOIN sku_families f ON f.id = s.family_id LEFT JOIN sku_families pf ON pf.id = f.parent_id
  LEFT JOIN LATERAL (SELECT l.unit_cost, l.last_received_at AS at FROM inbound_lines l
    WHERE l.sku_id = s.id AND l.last_received_at IS NOT NULL AND l.unit_cost IS NOT NULL ORDER BY l.last_received_at DESC LIMIT 1) lc ON true
  LEFT JOIN LATERAL (SELECT sp.name, l.last_received_at AS at FROM inbound_lines l
    JOIN inbound_orders o ON o.id = l.inbound_id JOIN suppliers sp ON sp.id = o.supplier_id
    WHERE l.sku_id = s.id AND l.last_received_at IS NOT NULL ORDER BY l.last_received_at DESC LIMIT 1) ls ON true`;

/**
 * Article search shared by the article list and the stock screen (aliases: `s` = skus, `f` =
 * sku_families). `q` matches the reference, Reference 2 and TecDoc reference ignoring case, spaces
 * and separators, a reference equivalent to the article, an exact barcode, or the description;
 * exact and prefix reference matches sort first. Brand compares case-insensitively; a family
 * includes its sub-families.
 */
export function articleSearch(companyId: string, f: { q?: string; brand?: string; familyId?: string; attr?: AttrFilterValue[] }) {
  const qn = f.q ? normaliseRef(f.q) || null : null;
  const term = f.q ? `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  const qLike = qn ? `%${qn}%` : null;
  // shortcut: substring LIKE without a trigram index scans the company's articles; add pg_trgm indexes past ~50k articles.
  return {
    where: sql`s.company_id = ${companyId}
      AND (${f.brand ?? null}::text IS NULL OR s.brand_norm = ${brandNorm(f.brand ?? '')})
      AND (${f.familyId ?? null}::uuid IS NULL OR s.family_id = ${f.familyId ?? null}::uuid OR f.parent_id = ${f.familyId ?? null}::uuid)
      AND (${term}::text IS NULL
        OR s.description ILIKE ${term}
        OR EXISTS (SELECT 1 FROM sku_barcodes b WHERE b.sku_id = s.id AND b.barcode = ${f.q ?? null})
        OR (${qLike}::text IS NOT NULL AND (s.code_norm LIKE ${qLike} OR s.ref2_norm LIKE ${qLike} OR s.tecdoc_norm LIKE ${qLike}
          OR EXISTS (SELECT 1 FROM sku_equivalences e JOIN sku_equivalences m ON m.company_id = e.company_id AND m.group_id = e.group_id
             WHERE e.company_id = s.company_id AND e.brand_norm = s.brand_norm AND e.ref_norm = s.code_norm AND m.ref_norm LIKE ${qLike})
          OR EXISTS (SELECT 1 FROM sku_supersessions x WHERE x.new_sku_id = s.id AND x.old_ref_norm LIKE ${qLike}))))
      ${sql.join(
        (f.attr ?? []).map(
          (a) => sql` AND EXISTS (SELECT 1 FROM sku_attribute_values v WHERE v.sku_id = s.id AND v.attribute_id = ${a.attributeId}::uuid
            AND (${a.min}::numeric IS NULL OR v.num_value >= ${a.min}::numeric)
            AND (${a.max}::numeric IS NULL OR v.num_value <= ${a.max}::numeric)
            AND (${a.text}::text IS NULL OR upper(v.text_value) = ${a.text}))`,
        ),
        sql``,
      )}`,
    order: sql`(s.code_norm = ${qn ?? ''}) DESC, (${qn}::text IS NOT NULL AND s.code_norm LIKE ${(qn ?? '') + '%'}) DESC, s.code, s.brand`,
  };
}

/** Margin is a price setting: administrators only. */
const assertMarginAllowed = (actor: Actor, marginPct: unknown) => {
  if (marginPct !== undefined && actor.role !== 'ADMIN') throw new Forbidden('margin_admin_only', 'Só administradores definem a margem');
};

/** Article master use cases: articles, families, minimum stock and equivalences. */
export class SkuService {
  constructor(
    private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * Searches articles. `q` matches the reference, Reference 2 and TecDoc reference ignoring case,
   * spaces and separators, a reference equivalent to the article, an exact barcode, or the
   * description. Exact and prefix reference matches come first.
   */
  async list(actor: Actor, f: z.infer<typeof SkuQuery>) {
    requirePermission(actor, 'wms.view');
    const { where, order } = articleSearch(actor.companyId, f);
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT ${articleColumns(actor.role === 'ADMIN')} FROM ${ARTICLE_FROM}
            WHERE ${where} ORDER BY ${order} LIMIT ${Math.min(Math.max(f.limit, 1), 500)}`,
      ),
    );
  }

  /** One article with its equivalent references (stocked ones carry their article id). */
  async get(actor: Actor, id: string) {
    requirePermission(actor, 'wms.view');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const a = await one<Record<string, unknown>>(
        tx,
        sql`SELECT ${articleColumns(actor.role === 'ADMIN')} FROM ${ARTICLE_FROM} WHERE s.id = ${id}`,
        'Artigo',
      );
      const equivalences = await rows(
        tx,
        sql`SELECT m.id, m.brand, m.reference, m.kind, s2.id AS "skuId", s2.description
            FROM skus s
            JOIN sku_equivalences e ON e.company_id = s.company_id AND e.brand_norm = s.brand_norm AND e.ref_norm = s.code_norm
            JOIN sku_equivalences m ON m.company_id = e.company_id AND m.group_id = e.group_id AND m.id <> e.id
            LEFT JOIN skus s2 ON s2.company_id = m.company_id AND s2.brand_norm = m.brand_norm AND s2.code_norm = m.ref_norm
            WHERE s.id = ${id}
            ORDER BY m.brand_norm, m.ref_norm`,
      );
      const supersessions = await rows(
        tx,
        sql`SELECT id, old_brand AS brand, old_reference AS reference, kind, note FROM sku_supersessions
            WHERE new_sku_id = ${id} ORDER BY old_brand_norm, old_ref_norm`,
      );
      // Attributes that apply to the article (its family, the parent family, or all) and their values.
      const attributes = await rows(
        tx,
        sql`SELECT at.id, at.name, at.unit, at.data_type AS "dataType", at.source, v.num_value::text AS "numValue", v.text_value AS "textValue"
            FROM skus s LEFT JOIN sku_families f ON f.id = s.family_id
            JOIN sku_attributes at ON at.company_id = s.company_id
              AND (at.family_id IS NULL OR at.family_id = s.family_id OR at.family_id = f.parent_id)
            LEFT JOIN sku_attribute_values v ON v.sku_id = s.id AND v.attribute_id = at.id
            WHERE s.id = ${id} AND (at.active OR v.sku_id IS NOT NULL)
            ORDER BY at.family_id NULLS FIRST, at.name_norm`,
      );
      return { ...a, equivalences, supersessions, attributes };
    });
  }

  /**
   * Sale prices without IVA (null = no cost or no margin) of some articles of the caller's
   * company, for another module that has already authorised the caller (Sales, ADR-0038). The
   * last cost is company-wide (any warehouse's receipts), as in the article master; only the
   * computed price leaves this method, never costs, margins or other warehouses' documents.
   */
  async salePrices(actor: Actor, skuIds: string[]): Promise<Map<string, string | null>> {
    if (skuIds.length === 0) return new Map();
    const found = await this.database.tenantTx({ companyId: actor.companyId, whScope: '*' }, (tx) =>
      rows<{ id: string; price: string | null }>(
        tx,
        sql`SELECT s.id, round(lc.unit_cost * (1 + s.margin_pct / 100), 2)::text AS price FROM ${ARTICLE_FROM}
            WHERE s.id IN (${sql.join(
              skuIds.map((x) => sql`${x}`),
              sql`, `,
            )})`,
      ),
    );
    return new Map(found.map((x) => [x.id, x.price]));
  }

  /** Distinct brands in use (for the search filter). */
  async brands(actor: Actor) {
    requirePermission(actor, 'wms.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows<{ brand: string }>(
        tx,
        sql`SELECT DISTINCT ON (brand_norm) brand FROM skus WHERE company_id = ${actor.companyId} ORDER BY brand_norm, brand`,
      ),
    );
  }

  /** Creates an article with optional barcodes and minimum stock per warehouse. */
  async create(actor: Actor, input: SkuInput) {
    requirePermission(actor, 'wms.sku.manage');
    assertMarginAllowed(actor, input.marginPct);
    for (const m of input.minStock) this.assertWarehouse(actor, m.warehouseId);
    return this.database.tenantTx(companyScope(actor), (tx) => this.insert(tx, actor.companyId, input));
  }

  private async insert(tx: Tx, companyId: string, input: SkuInput) {
    const s = await one<{ id: string }>(
      tx,
      sql`INSERT INTO skus (company_id, code, brand, description, ref2, tecdoc_ref, family_id, weight_kg, margin_pct, base_uom, tracking, attributes)
          VALUES (${companyId}, ${input.code}, ${input.brand}, ${input.description}, ${input.ref2 ?? null}, ${input.tecdocRef ?? null},
            ${input.familyId ?? null}, ${input.weightKg ?? null}::numeric, ${input.marginPct ?? null}::numeric, ${input.baseUom}, ${input.tracking},
            ${JSON.stringify(input.attributes ?? {})}::jsonb)
          RETURNING id`,
    );
    for (const b of input.barcodes) {
      await tx.execute(
        sql`INSERT INTO sku_barcodes (company_id, sku_id, barcode, uom, qty_per_uom)
            VALUES (${companyId}, ${s.id}, ${b.barcode}, ${b.uom}, ${b.qtyPerUom}::numeric)`,
      );
    }
    for (const m of input.minStock) {
      await tx.execute(
        sql`INSERT INTO sku_min_stock (company_id, sku_id, warehouse_id, min_qty)
            VALUES (${companyId}, ${s.id}, ${m.warehouseId}, ${m.minQty}::numeric)`,
      );
    }
    return { id: s.id };
  }

  /** Edits an article's data. Equivalences follow the new Brand + Reference automatically. */
  async update(actor: Actor, id: string, input: z.infer<typeof UpdateSkuInput>) {
    requirePermission(actor, 'wms.sku.manage');
    assertMarginAllowed(actor, input.marginPct);
    const cols: Record<string, SQL> = {
      code: sql`code = ${input.code ?? null}`,
      brand: sql`brand = ${input.brand ?? null}`,
      description: sql`description = ${input.description ?? null}`,
      ref2: sql`ref2 = ${input.ref2 ?? null}`,
      tecdocRef: sql`tecdoc_ref = ${input.tecdocRef ?? null}`,
      familyId: sql`family_id = ${input.familyId ?? null}::uuid`,
      weightKg: sql`weight_kg = ${input.weightKg ?? null}::numeric`,
      marginPct: sql`margin_pct = ${input.marginPct ?? null}::numeric`,
    };
    const sets = Object.keys(input).map((k) => cols[k]!);
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await one(tx, sql`UPDATE skus SET ${sql.join(sets, sql`, `)}, updated_at = now() WHERE id = ${id} RETURNING id`, 'Artigo');
      return { id };
    });
  }

  /** Sets (or clears, with null) the minimum stock of an article in one warehouse. */
  async setMinStock(actor: Actor, id: string, input: z.infer<typeof MinStockInput>) {
    requirePermission(actor, 'wms.sku.manage');
    this.assertWarehouse(actor, input.warehouseId);
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await one(tx, sql`SELECT id FROM skus WHERE id = ${id}`, 'Artigo');
      if (input.minQty === null) {
        await tx.execute(sql`DELETE FROM sku_min_stock WHERE sku_id = ${id} AND warehouse_id = ${input.warehouseId}`);
      } else {
        await tx.execute(
          sql`INSERT INTO sku_min_stock (company_id, sku_id, warehouse_id, min_qty)
              VALUES (${actor.companyId}, ${id}, ${input.warehouseId}, ${input.minQty}::numeric)
              ON CONFLICT (sku_id, warehouse_id) DO UPDATE SET min_qty = EXCLUDED.min_qty, updated_at = now()`,
        );
      }
      return { id, warehouseId: input.warehouseId, minQty: input.minQty };
    });
  }

  /** Staff may only set values for their own warehouse; admins for any warehouse of the company. */
  private assertWarehouse(actor: Actor, warehouseId: string) {
    if (actor.role !== 'ADMIN' && actor.warehouseId !== warehouseId) throw new NotFound('Armazém');
  }

  /**
   * Declares the article equivalent to a brand reference (stocked or not). Groups are merged, so
   * equivalence is transitive. Serialised per company so concurrent merges cannot split a group.
   */
  async addEquivalence(actor: Actor, id: string, input: z.infer<typeof AddEquivalenceInput>) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('sku_equivalences:' || ${actor.companyId}))`);
      const a = await one<{ brand: string; code: string; brandNorm: string; codeNorm: string }>(
        tx,
        sql`SELECT brand, code, brand_norm AS "brandNorm", code_norm AS "codeNorm" FROM skus WHERE id = ${id}`,
        'Artigo',
      );
      const otherBrand = await one<{ n: string }>(tx, sql`SELECT ${brandNorm(input.brand)} AS n`);
      if (otherBrand.n === a.brandNorm && normaliseRef(input.reference) === a.codeNorm) {
        throw new Conflict('Um artigo não pode ser equivalente a si próprio', 'EQUIVALENCE_SELF');
      }
      const groupOf = async (bn: string, rn: string) =>
        (
          await row<{ g: string }>(
            tx,
            sql`SELECT group_id AS g FROM sku_equivalences WHERE company_id = ${actor.companyId} AND brand_norm = ${bn} AND ref_norm = ${rn}`,
          )
        )?.g;
      const ga = await groupOf(a.brandNorm, a.codeNorm);
      const gb = await groupOf(otherBrand.n, normaliseRef(input.reference));
      const group = ga ?? gb ?? randomUUID();
      const add = (brand: string, reference: string, kind: string) =>
        tx.execute(
          sql`INSERT INTO sku_equivalences (company_id, group_id, brand, reference, kind, created_by)
              VALUES (${actor.companyId}, ${group}, ${brand}, ${reference}, ${kind}, ${actor.userId})`,
        );
      if (!ga) await add(a.brand, a.code, 'AFTERMARKET');
      if (!gb) await add(input.brand, input.reference, input.kind);
      // An existing reference re-declared as OEM (or back) takes the new kind.
      else
        await tx.execute(sql`UPDATE sku_equivalences SET kind = ${input.kind} WHERE company_id = ${actor.companyId}
            AND brand_norm = ${otherBrand.n} AND ref_norm = ${normaliseRef(input.reference)}`);
      if (ga && gb && ga !== gb) {
        await tx.execute(sql`UPDATE sku_equivalences SET group_id = ${ga} WHERE company_id = ${actor.companyId} AND group_id = ${gb}`);
      }
      return { groupId: group };
    });
  }

  /** Removes one reference from the article's equivalence group (a group left with one member is dropped). */
  async removeEquivalence(actor: Actor, id: string, equivalenceId: string) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('sku_equivalences:' || ${actor.companyId}))`);
      const m = await one<{ g: string }>(
        tx,
        sql`DELETE FROM sku_equivalences m USING skus s, sku_equivalences e
            WHERE s.id = ${id} AND e.company_id = s.company_id AND e.brand_norm = s.brand_norm AND e.ref_norm = s.code_norm
              AND m.id = ${equivalenceId} AND m.group_id = e.group_id AND m.id <> e.id
            RETURNING m.group_id AS g`,
        'Equivalência',
      );
      await tx.execute(
        sql`DELETE FROM sku_equivalences WHERE company_id = ${actor.companyId} AND group_id = ${m.g}
              AND (SELECT count(*) FROM sku_equivalences WHERE company_id = ${actor.companyId} AND group_id = ${m.g}) = 1`,
      );
      return { removed: equivalenceId };
    });
  }

  /** Suppliers of the company (simple list). */
  async suppliers(actor: Actor) {
    requirePermission(actor, 'wms.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(tx, sql`SELECT id, name FROM suppliers WHERE company_id = ${actor.companyId} ORDER BY name_norm`),
    );
  }

  /** Adds a supplier (unique name ignoring case and spaces). */
  async createSupplier(actor: Actor, input: z.infer<typeof CreateSupplierInput>) {
    requirePermission(actor, 'wms.inbound.manage');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string }>(tx, sql`INSERT INTO suppliers (company_id, name) VALUES (${actor.companyId}, ${input.name}) RETURNING id`),
    );
  }

  /** Families and sub-families with their article counts. */
  async families(actor: Actor) {
    requirePermission(actor, 'wms.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT f.id, f.parent_id AS "parentId", f.name, (SELECT count(*)::int FROM skus s WHERE s.family_id = f.id) AS articles
            FROM sku_families f WHERE f.company_id = ${actor.companyId}
            ORDER BY coalesce((SELECT p.name_norm FROM sku_families p WHERE p.id = f.parent_id), f.name_norm), f.parent_id NULLS FIRST, f.name_norm`,
      ),
    );
  }

  /** Creates a family, or a sub-family when `parentId` is given (two levels only). */
  async createFamily(actor: Actor, input: z.infer<typeof CreateFamilyInput>) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string }>(
        tx,
        sql`INSERT INTO sku_families (company_id, parent_id, name) VALUES (${actor.companyId}, ${input.parentId ?? null}, ${input.name}) RETURNING id`,
      ),
    );
  }

  /** Renames a family. */
  async renameFamily(actor: Actor, id: string, input: z.infer<typeof RenameFamilyInput>) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string }>(tx, sql`UPDATE sku_families SET name = ${input.name} WHERE id = ${id} RETURNING id`, 'Família'),
    );
  }

  /** Deletes a family that has no sub-families and no articles. */
  async removeFamily(actor: Actor, id: string) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      await one(tx, sql`SELECT id FROM sku_families WHERE id = ${id}`, 'Família');
      const inUse = await row(
        tx,
        sql`SELECT 1 FROM sku_families WHERE parent_id = ${id} UNION ALL SELECT 1 FROM skus WHERE family_id = ${id} LIMIT 1`,
      );
      if (inUse) throw new Conflict('A família tem subfamílias ou artigos', 'FAMILY_IN_USE');
      await tx.execute(sql`DELETE FROM sku_families WHERE id = ${id}`);
      return { removed: id };
    });
  }

  /**
   * All-or-nothing CSV import of new SKUs. Every cell is validated with the same strict
   * schema as the API; formula-leading cells and malformed rows abort the import with a
   * per-row error list (no partial writes).
   */
  async importCsv(actor: Actor, csvText: string) {
    requirePermission(actor, 'wms.sku.manage');
    let table: string[][];
    try {
      table = parseCsv(csvText);
    } catch (e) {
      throw new ValidationFailed([{ row: 0, message: e instanceof CsvError ? e.message : 'CSV inválido' }], 'CSV inválido');
    }
    const header = (table.shift() ?? []).map((h) => h.trim().toLowerCase());
    const unknown = header.filter((h) => !(SKU_CSV_COLUMNS as readonly string[]).includes(h));
    if (!['code', 'brand', 'description'].every((c) => header.includes(c)) || unknown.length) {
      throw new ValidationFailed([{ row: 1, message: `Cabeçalho inválido. Colunas permitidas: ${SKU_CSV_COLUMNS.join(', ')}` }]);
    }
    const errors: Array<{ row: number; message: string }> = [];
    const parsed: SkuInput[] = [];
    table.forEach((cells, idx) => {
      const rowNo = idx + 2;
      if (cells.some(isFormulaLike)) {
        errors.push({ row: rowNo, message: 'Célula começa por carácter de fórmula (= + - @)' });
        return;
      }
      const rec: Record<string, string> = {};
      header.forEach((h, i) => (rec[h] = (cells[i] ?? '').trim()));
      const candidate = {
        code: rec.code,
        description: rec.description,
        brand: rec.brand,
        ...(rec.base_uom ? { baseUom: rec.base_uom.toUpperCase() } : {}),
        ...(rec.ref2 ? { ref2: rec.ref2 } : {}),
        ...(rec.tecdoc_ref ? { tecdocRef: rec.tecdoc_ref } : {}),
        ...(rec.weight_kg ? { weightKg: rec.weight_kg } : {}),
        barcodes: rec.barcode ? [{ barcode: rec.barcode, uom: (rec.base_uom || 'UN').toUpperCase(), qtyPerUom: 1 }] : [],
      };
      const r = CreateSkuInput.safeParse(candidate);
      if (!r.success) errors.push({ row: rowNo, message: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      else parsed.push(r.data);
    });
    if (errors.length) throw new ValidationFailed(errors.slice(0, 100), `Importação rejeitada: ${errors.length} linha(s) inválida(s)`);
    const result = await this.database.tenantTx(companyScope(actor), async (tx) => {
      const ids: string[] = [];
      for (const p of parsed) {
        try {
          ids.push((await this.insert(tx, actor.companyId, p)).id);
        } catch (e) {
          if ((e as { cause?: { code?: string } }).cause?.code === '23505') {
            throw new Conflict(`Artigo, Referência 2 ou código de barras duplicado: ${p.brand} ${p.code}`, 'DUPLICATE');
          }
          throw e;
        }
      }
      await this.audit.recordInTx(tx, {
        companyId: actor.companyId,
        actorUserId: actor.userId,
        action: 'wms.sku.import',
        outcome: 'SUCCESS',
        requestId: actor.requestId,
        clientIp: actor.clientIp,
        details: { rows: ids.length },
      });
      return { imported: ids.length };
    });
    return result;
  }
}
