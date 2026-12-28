/**
 * @file Parts catalogue, cross-reference side (ADR-0041): replaced and obsolete references,
 * technical attributes and the cross-reference lookup used by the Sales parts search.
 * @module wms
 *
 * Equivalence groups (OEM and aftermarket) live in SkuService; this service adds:
 *  - supersessions: an old reference that leads to a current article (SUPERSEDED or OBSOLETE);
 *  - attributes: per-family technical fields (height mm, amperage A …) and their values, which
 *    the article search filters on (`attr` in SkuQuery);
 *  - crossReference: everything one reference leads to, in one call.
 * Attributes with source TECDOC are reserved for a TecDoc connector (none connected yet).
 */
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  type AddSupersessionInput,
  type AttributeQuery,
  type CreateAttributeInput,
  normaliseRef,
  type SetAttributeValuesInput,
  type UpdateAttributeInput,
} from '@autolemon/contracts';
import { Conflict, NotFound, ValidationFailed } from '../common/errors.js';
import type { Database } from '../db/database.js';
import { one, row, rows } from '../db/database.js';
import { type Actor, companyScope, requirePermission } from '../platform/authz/actor.js';

/** Article summary in cross-reference results. */
export interface Article {
  id: string;
  code: string;
  brand: string;
  description: string;
}
const ARTICLE = sql`s.id, s.code, s.brand, s.description`;

/** Supersessions, attributes and cross-reference lookup. */
export class PartsService {
  constructor(private readonly database: Database) {}

  /** Declares an old reference that now leads to this article. */
  async addSupersession(actor: Actor, skuId: string, input: z.infer<typeof AddSupersessionInput>) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const a = await one<{ codeNorm: string; brandNorm: string }>(
        tx,
        sql`SELECT code_norm AS "codeNorm", brand_norm AS "brandNorm" FROM skus WHERE id = ${skuId}`,
        'Artigo',
      );
      const bn = await one<{ n: string }>(tx, sql`SELECT regexp_replace(upper(btrim(${input.brand}::text)), '\\s+', ' ', 'g') AS n`);
      if (bn.n === a.brandNorm && normaliseRef(input.reference) === a.codeNorm) {
        throw new Conflict('Um artigo não pode substituir a sua própria referência', 'SUPERSESSION_SELF');
      }
      return one<{ id: string }>(
        tx,
        sql`INSERT INTO sku_supersessions (company_id, old_brand, old_reference, kind, new_sku_id, note, created_by)
            VALUES (${actor.companyId}, ${input.brand}, ${input.reference}, ${input.kind}, ${skuId}, ${input.note ?? null}, ${actor.userId})
            RETURNING id`,
      );
    });
  }

  /** Removes an old reference from this article. */
  async removeSupersession(actor: Actor, skuId: string, id: string) {
    requirePermission(actor, 'wms.sku.manage');
    await this.database.tenantTx(companyScope(actor), (tx) =>
      one(tx, sql`DELETE FROM sku_supersessions WHERE id = ${id} AND new_sku_id = ${skuId} RETURNING id`, 'Referência substituída'),
    );
    return { removed: id };
  }

  /**
   * Everything a reference leads to: catalogue articles with that reference, old references it
   * replaces or was replaced by (followed to the current article), and the equivalence groups
   * (OEM and aftermarket) of both. Brand-independent: a bare OEM number is enough.
   */
  async crossReference(actor: Actor, ref: string) {
    requirePermission(actor, 'wms.view');
    const rn = normaliseRef(ref);
    if (!rn) throw new ValidationFailed([{ path: 'ref' }], 'Referência inválida');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const articles = await rows<Article>(
        tx,
        sql`SELECT ${ARTICLE} FROM skus s WHERE s.code_norm = ${rn} OR s.ref2_norm = ${rn} OR s.tecdoc_norm = ${rn} ORDER BY s.brand_norm`,
      );
      const found = await rows<{ oldBrand: string; oldReference: string; kind: string; note: string | null; newSkuId: string | null }>(
        tx,
        sql`SELECT old_brand AS "oldBrand", old_reference AS "oldReference", kind, note, new_sku_id AS "newSkuId"
            FROM sku_supersessions WHERE old_ref_norm = ${rn} ORDER BY old_brand_norm`,
      );
      // Follow a replacement that was itself replaced, to the current article (max 10 steps, no loops).
      const supersessions = [];
      for (const s of found) {
        const via: Article[] = [];
        let current = s.newSkuId ? await row<Article>(tx, sql`SELECT ${ARTICLE} FROM skus s WHERE s.id = ${s.newSkuId}`) : undefined;
        while (current && via.length < 10) {
          const next: Article | undefined = await row<Article>(
            tx,
            sql`SELECT ${ARTICLE} FROM sku_supersessions x JOIN skus o ON o.id = ${current.id} JOIN skus s ON s.id = x.new_sku_id
                WHERE x.old_brand_norm = o.brand_norm AND x.old_ref_norm = o.code_norm LIMIT 1`,
          );
          if (!next || next.id === current.id || via.some((v) => v.id === next.id)) break;
          via.push(current);
          current = next;
        }
        supersessions.push({ ...s, current: current ?? null, via });
      }
      // Articles whose old reference is the one searched (this reference was replaced by…) are in
      // `supersessions`; the reverse — this article replaced older references — comes with it.
      const replaces = articles.length
        ? await rows(
            tx,
            sql`SELECT old_brand AS "oldBrand", old_reference AS "oldReference", kind, new_sku_id AS "newSkuId" FROM sku_supersessions
                WHERE new_sku_id IN (${sql.join(
                  articles.map((a) => sql`${a.id}::uuid`),
                  sql`, `,
                )}) ORDER BY old_brand_norm, old_ref_norm`,
          )
        : [];
      const anchors = [...articles, ...supersessions.flatMap((s) => (s.current ? [s.current] : []))];
      const equivalents = await rows<{ brand: string; reference: string; kind: string; skuId: string | null; description: string | null }>(
        tx,
        sql`WITH g AS (
              SELECT e.group_id FROM sku_equivalences e WHERE e.ref_norm = ${rn}
              ${
                anchors.length
                  ? sql`UNION SELECT e.group_id FROM sku_equivalences e JOIN skus s ON s.brand_norm = e.brand_norm AND s.code_norm = e.ref_norm
                        WHERE s.id IN (${sql.join(
                          anchors.map((a) => sql`${a.id}::uuid`),
                          sql`, `,
                        )})`
                  : sql``
              })
            SELECT DISTINCT ON (m.brand_norm, m.ref_norm) m.brand, m.reference, m.kind, s2.id AS "skuId", s2.description
            FROM sku_equivalences m JOIN g ON g.group_id = m.group_id
            LEFT JOIN skus s2 ON s2.company_id = m.company_id AND s2.brand_norm = m.brand_norm AND s2.code_norm = m.ref_norm
            WHERE m.ref_norm <> ${rn}
            ORDER BY m.brand_norm, m.ref_norm`,
      );
      // OEM references first, then aftermarket; within each, by brand.
      equivalents.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'OEM' ? -1 : 1));
      return { ref: rn, articles, supersessions, replaces, equivalents };
    });
  }

  /** Attribute definitions; with a family, those of that family, of its parent and global ones. */
  async attributes(actor: Actor, f: z.infer<typeof AttributeQuery>) {
    requirePermission(actor, 'wms.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT a.id, a.name, a.unit, a.data_type AS "dataType", a.family_id AS "familyId", fa.name AS "familyName",
              a.source, a.active
            FROM sku_attributes a LEFT JOIN sku_families fa ON fa.id = a.family_id
            WHERE (${f.includeInactive ?? false} OR a.active)
              AND (${f.familyId ?? null}::uuid IS NULL OR a.family_id IS NULL OR a.family_id = ${f.familyId ?? null}::uuid
                OR a.family_id = (SELECT parent_id FROM sku_families WHERE id = ${f.familyId ?? null}::uuid))
            ORDER BY a.family_id NULLS FIRST, fa.name, a.name_norm`,
      ),
    );
  }

  /** New attribute definition. */
  async createAttribute(actor: Actor, input: z.infer<typeof CreateAttributeInput>) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string }>(
        tx,
        sql`INSERT INTO sku_attributes (company_id, family_id, name, unit, data_type)
            VALUES (${actor.companyId}, ${input.familyId ?? null}, ${input.name.trim()}, ${input.unit?.trim() || null}, ${input.dataType})
            RETURNING id`,
      ),
    );
  }

  /** Renames, changes the unit of, or (de)activates an attribute. The data type is fixed. */
  async updateAttribute(actor: Actor, id: string, input: z.infer<typeof UpdateAttributeInput>) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string }>(
        tx,
        sql`UPDATE sku_attributes SET name = coalesce(${input.name?.trim() ?? null}, name),
              unit = CASE WHEN ${input.unit === undefined} THEN unit ELSE ${input.unit?.trim() || null} END,
              active = coalesce(${input.active ?? null}::boolean, active)
            WHERE id = ${id} RETURNING id`,
        'Atributo',
      ),
    );
  }

  /** Sets (or clears, with null) attribute values of an article. */
  async setValues(actor: Actor, skuId: string, input: z.infer<typeof SetAttributeValuesInput>) {
    requirePermission(actor, 'wms.sku.manage');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      for (const v of input.values) {
        const a = await row<{ dataType: string }>(
          tx,
          sql`SELECT a.data_type AS "dataType" FROM sku_attributes a, skus s LEFT JOIN sku_families f ON f.id = s.family_id
              WHERE a.id = ${v.attributeId} AND s.id = ${skuId}
                AND (a.family_id IS NULL OR a.family_id = s.family_id OR a.family_id = f.parent_id)`,
        );
        if (!a) throw new NotFound('Atributo deste artigo');
        const text = v.value?.trim() ?? '';
        if (!text) {
          await tx.execute(sql`DELETE FROM sku_attribute_values WHERE sku_id = ${skuId} AND attribute_id = ${v.attributeId}`);
          continue;
        }
        const num = a.dataType === 'NUMBER' ? text.replace(',', '.') : null;
        if (num !== null && !/^-?\d{1,10}(\.\d{1,4})?$/.test(num)) {
          throw new ValidationFailed([{ attributeId: v.attributeId }], 'Valor numérico inválido (máx. 4 casas decimais)');
        }
        await tx.execute(
          sql`INSERT INTO sku_attribute_values (company_id, sku_id, attribute_id, num_value, text_value, updated_by)
              VALUES (${actor.companyId}, ${skuId}, ${v.attributeId}, ${num}::numeric, ${num === null ? text : null}, ${actor.userId})
              ON CONFLICT (sku_id, attribute_id) DO UPDATE SET num_value = EXCLUDED.num_value, text_value = EXCLUDED.text_value,
                source = 'MANUAL', updated_by = EXCLUDED.updated_by, updated_at = now()`,
        );
      }
      return { skuId, values: input.values.length };
    });
  }
}
