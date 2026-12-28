/**
 * @file Cores (cascos) and reconstructions (Sales, ADR-0041): deposit on sale, credit on return.
 * @module sales
 *
 * How it works:
 *  - an administrator sets a core value (EUR, without IVA) on articles sold with a core;
 *  - a sales order line copies that value; confirming the order opens one core deposit per line;
 *  - each core handed back is recorded against its deposit and adds to the customer's credit due.
 *
 * Company options (Vendas → Definições, administrators), all off by default:
 *  - option 1 (always on): ACCEPTED returns only — full credit per core;
 *  - core_supplier_returns: accepted cores can be sent to a supplier/reconstructor and the
 *    supplier's credit tracked (SENT → CREDITED);
 *  - core_partial_credit: at inspection a core can be PARTIAL (lower credit) or REJECTED (none).
 * Each deposit copies the options in force when it is opened, so changing them affects only
 * future deposits — never those in progress.
 *
 * Credit due is an internal ledger ("crédito por emitir"): issuing it to the customer needs a
 * credit note, which waits for the certified invoicing module. Physical core stock in the WMS
 * is not tracked in this release.
 */
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  CoreDepositQuery,
  CoreReturnInput,
  CoreSupplierCreditInput,
  CoreSupplierReturnInput,
  CoreValueInput,
  SalesSettingsInput,
} from '@autolemon/contracts';
import { Conflict, ValidationFailed } from '../common/errors.js';
import type { Database } from '../db/database.js';
import { one, row, rows } from '../db/database.js';
import type { AuditService } from '../platform/audit/audit.service.js';
import { type Actor, companyScope, requireAdmin, requirePermission, warehouseScope } from '../platform/authz/actor.js';

/** Cents of a decimal string, for exact comparisons. */
const cents = (s: string) => Math.round(Number(s) * 100);

/** Core options, values, deposits, returns and supplier credits. */
export class CoresService {
  constructor(
    private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  /** The company's core options (defaults when never saved). */
  async settings(actor: Actor) {
    requirePermission(actor, 'sales.view');
    const s = await this.database.tenantTx(companyScope(actor), (tx) =>
      row<{
        coreSupplierReturns: boolean;
        corePartialCredit: boolean;
        vehicleSearchDays: number | null;
        updatedAt: string;
        updatedBy: string | null;
      }>(
        tx,
        sql`SELECT st.core_supplier_returns AS "coreSupplierReturns", st.core_partial_credit AS "corePartialCredit",
              st.vehicle_search_days AS "vehicleSearchDays", st.updated_at AS "updatedAt", u.display_name AS "updatedBy"
            FROM sales_settings st LEFT JOIN users u ON u.id = st.updated_by`,
      ),
    );
    return s ?? { coreSupplierReturns: false, corePartialCredit: false, vehicleSearchDays: null, updatedAt: null, updatedBy: null };
  }

  /** Changes the core options (administrators). Takes effect for deposits opened from now on. */
  async updateSettings(actor: Actor, input: z.infer<typeof SalesSettingsInput>) {
    requireAdmin(actor, 'Só administradores alteram as opções de cascos');
    await this.database.tenantTx(companyScope(actor), (tx) =>
      tx.execute(
        sql`INSERT INTO sales_settings (company_id, core_supplier_returns, core_partial_credit, vehicle_search_days, updated_by)
            VALUES (${actor.companyId}, ${input.coreSupplierReturns}, ${input.corePartialCredit}, ${input.vehicleSearchDays ?? null}, ${actor.userId})
            ON CONFLICT (company_id) DO UPDATE SET core_supplier_returns = EXCLUDED.core_supplier_returns,
              core_partial_credit = EXCLUDED.core_partial_credit,
              vehicle_search_days = CASE WHEN ${input.vehicleSearchDays === undefined} THEN sales_settings.vehicle_search_days
                ELSE EXCLUDED.vehicle_search_days END,
              updated_by = EXCLUDED.updated_by, updated_at = now()`,
      ),
    );
    await this.audit.record({
      companyId: actor.companyId,
      actorUserId: actor.userId,
      action: 'sales.settings.update',
      resourceType: 'sales_settings',
      outcome: 'SUCCESS',
      requestId: actor.requestId,
      clientIp: actor.clientIp,
      details: { ...input },
    });
    return this.settings(actor);
  }

  /** Articles with a core value. */
  async values(actor: Actor) {
    requirePermission(actor, 'sales.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT s.id AS "skuId", s.code, s.brand, s.description, cv.value::text AS value, cv.updated_at AS "updatedAt"
            FROM core_values cv JOIN skus s ON s.id = cv.sku_id ORDER BY s.code, s.brand`,
      ),
    );
  }

  /** Sets or removes (null) an article's core value (administrators). Existing orders keep theirs. */
  async setValue(actor: Actor, skuId: string, input: z.infer<typeof CoreValueInput>) {
    requireAdmin(actor, 'Só administradores definem valores de casco');
    await this.database.tenantTx(companyScope(actor), async (tx) => {
      await one(tx, sql`SELECT id FROM skus WHERE id = ${skuId}`, 'Artigo');
      if (input.value === null) {
        await tx.execute(sql`DELETE FROM core_values WHERE sku_id = ${skuId}`);
      } else {
        await tx.execute(
          sql`INSERT INTO core_values (company_id, sku_id, value, updated_by) VALUES (${actor.companyId}, ${skuId}, ${input.value}::numeric, ${actor.userId})
              ON CONFLICT (sku_id) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        );
      }
    });
    return { skuId, value: input.value };
  }

  /** Core deposits of a warehouse with their returns and supplier returns. */
  async deposits(actor: Actor, warehouseId: string, f: z.infer<typeof CoreDepositQuery>) {
    requirePermission(actor, 'sales.view');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    return this.database.tenantTx(scope, (tx) =>
      rows(
        tx,
        sql`SELECT d.id, d.status, d.created_at AS "createdAt", d.closed_at AS "closedAt", o.id AS "orderId", o.number AS "orderNumber",
              c.id AS "customerId", c.number AS "customerNumber", c.name AS "customerName",
              s.id AS "skuId", s.code, s.brand, s.description,
              d.qty::text AS qty, d.qty_returned::text AS "qtyReturned", d.unit_value::text AS "unitValue", d.credit_due::text AS "creditDue",
              d.supplier_returns AS "supplierReturns", d.partial_credit AS "partialCredit",
              coalesce((SELECT json_agg(json_build_object('id', r.id, 'qty', r.qty::text, 'result', r.result, 'credit', r.credit::text,
                  'note', r.note, 'createdAt', r.created_at, 'by', u.display_name,
                  'sentQty', (SELECT coalesce(sum(x.qty), 0)::text FROM core_supplier_returns x WHERE x.core_return_id = r.id))
                ORDER BY r.created_at) FROM core_returns r JOIN users u ON u.id = r.created_by WHERE r.deposit_id = d.id), '[]') AS returns
            FROM core_deposits d JOIN sales_orders o ON o.id = d.order_id JOIN customers c ON c.id = d.customer_id
            JOIN skus s ON s.id = d.sku_id
            WHERE d.warehouse_id = ${warehouseId}
              AND (${f.status} = 'ALL' OR d.status = ${f.status})
              AND (${f.customerId ?? null}::uuid IS NULL OR d.customer_id = ${f.customerId ?? null}::uuid)
            ORDER BY d.created_at DESC, d.line_no LIMIT ${f.limit}`,
      ),
    );
  }

  /**
   * Records cores handed back for a deposit. ACCEPTED credits the full value; PARTIAL (a lower
   * credit) and REJECTED (none) need the partial-credit option the deposit was opened with.
   */
  async addReturn(actor: Actor, warehouseId: string, depositId: string, input: z.infer<typeof CoreReturnInput>) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    return this.database.tenantTx(scope, async (tx) => {
      const d = await one<{ qty: string; qtyReturned: string; unitValue: string; status: string; partialCredit: boolean }>(
        tx,
        sql`SELECT qty::text, qty_returned::text AS "qtyReturned", unit_value::text AS "unitValue", status, partial_credit AS "partialCredit"
            FROM core_deposits WHERE id = ${depositId} AND warehouse_id = ${warehouseId} FOR UPDATE`,
        'Casco',
      );
      if (d.status !== 'OPEN') throw new Conflict('Este casco já não está pendente', 'INVALID_STATE');
      if (input.result !== 'ACCEPTED' && !d.partialCredit) {
        throw new Conflict('Este casco foi vendido sem a opção de crédito parcial/rejeição: só pode ser aceite', 'CORE_POLICY');
      }
      const left = Number(d.qty) - Number(d.qtyReturned);
      if (Number(input.qty) > left + 1e-9) {
        throw new ValidationFailed([{ path: 'qty' }], `Só faltam devolver ${left.toLocaleString('pt-PT')} unidade(s)`);
      }
      const full = (Math.round(Number(input.qty) * cents(d.unitValue)) / 100).toFixed(2);
      const credit = input.result === 'ACCEPTED' ? full : input.result === 'REJECTED' ? '0.00' : Number(input.credit).toFixed(2);
      if (input.result === 'PARTIAL' && !(cents(credit) > 0 && cents(credit) < cents(full))) {
        throw new ValidationFailed(
          [{ path: 'credit' }],
          `O crédito parcial tem de ser maior que 0 e menor que ${full.replace('.', ',')} €`,
        );
      }
      const r = await one<{ id: string }>(
        tx,
        sql`INSERT INTO core_returns (company_id, warehouse_id, deposit_id, qty, result, credit, note, created_by)
            VALUES (${actor.companyId}, ${warehouseId}, ${depositId}, ${input.qty}::numeric, ${input.result}, ${credit}::numeric,
              ${input.note ?? null}, ${actor.userId})
            RETURNING id`,
      );
      const after = await one<{ status: string; creditDue: string }>(
        tx,
        sql`UPDATE core_deposits SET qty_returned = qty_returned + ${input.qty}::numeric, credit_due = credit_due + ${credit}::numeric,
              status = CASE WHEN qty_returned + ${input.qty}::numeric >= qty THEN 'CLOSED' ELSE 'OPEN' END,
              closed_at = CASE WHEN qty_returned + ${input.qty}::numeric >= qty THEN now() END
            WHERE id = ${depositId} RETURNING status, credit_due::text AS "creditDue"`,
      );
      return { id: r.id, credit, depositStatus: after.status, creditDue: after.creditDue };
    });
  }

  /** Sends returned (not rejected) cores to a supplier, with the credit expected from it. */
  async sendToSupplier(actor: Actor, warehouseId: string, returnId: string, input: z.infer<typeof CoreSupplierReturnInput>) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    return this.database.tenantTx(scope, async (tx) => {
      const r = await one<{ qty: string; result: string; supplierReturns: boolean; sent: string }>(
        tx,
        sql`SELECT r.qty::text, r.result, d.supplier_returns AS "supplierReturns",
              (SELECT coalesce(sum(x.qty), 0)::text FROM core_supplier_returns x WHERE x.core_return_id = r.id) AS sent
            FROM core_returns r JOIN core_deposits d ON d.id = r.deposit_id
            WHERE r.id = ${returnId} AND r.warehouse_id = ${warehouseId} FOR UPDATE OF d`,
        'Devolução de casco',
      );
      if (!r.supplierReturns) {
        throw new Conflict('Este casco foi vendido sem a opção de devolução ao fornecedor', 'CORE_POLICY');
      }
      if (r.result === 'REJECTED') throw new Conflict('Um casco rejeitado não segue para o fornecedor', 'CORE_REJECTED');
      if (Number(input.qty) > Number(r.qty) - Number(r.sent) + 1e-9) {
        throw new ValidationFailed([{ path: 'qty' }], 'Quantidade superior à que falta enviar');
      }
      return one<{ id: string }>(
        tx,
        sql`INSERT INTO core_supplier_returns (company_id, warehouse_id, core_return_id, supplier_id, qty, expected_credit, status, created_by)
            VALUES (${actor.companyId}, ${warehouseId}, ${returnId}, ${input.supplierId}, ${input.qty}::numeric,
              ${input.expectedCredit}::numeric, 'SENT', ${actor.userId})
            RETURNING id`,
      );
    });
  }

  /** Records the credit a supplier actually gave for cores sent to it. */
  async supplierCredited(actor: Actor, warehouseId: string, id: string, input: z.infer<typeof CoreSupplierCreditInput>) {
    requirePermission(actor, 'sales.manage');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    return this.database.tenantTx(scope, async (tx) => {
      const done = await row<{ id: string }>(
        tx,
        sql`UPDATE core_supplier_returns SET status = 'CREDITED', credited_amount = ${input.amount}::numeric, credited_at = now()
            WHERE id = ${id} AND warehouse_id = ${warehouseId} AND status = 'SENT' RETURNING id`,
      );
      if (done) return done;
      await one(tx, sql`SELECT id FROM core_supplier_returns WHERE id = ${id} AND warehouse_id = ${warehouseId}`, 'Envio ao fornecedor');
      throw new Conflict('Este envio já tem o crédito registado', 'INVALID_STATE');
    });
  }

  /** Cores sent to suppliers: pending credit first. */
  async supplierReturns(actor: Actor, warehouseId: string) {
    requirePermission(actor, 'sales.view');
    const scope = await warehouseScope(this.database, actor, warehouseId);
    return this.database.tenantTx(scope, (tx) =>
      rows(
        tx,
        sql`SELECT x.id, x.status, x.qty::text AS qty, x.expected_credit::text AS "expectedCredit", x.credited_amount::text AS "creditedAmount",
              x.sent_at AS "sentAt", x.credited_at AS "creditedAt", sp.id AS "supplierId", sp.name AS "supplierName",
              s.code, s.brand, s.description, o.number AS "orderNumber"
            FROM core_supplier_returns x JOIN suppliers sp ON sp.id = x.supplier_id JOIN core_returns r ON r.id = x.core_return_id
            JOIN core_deposits d ON d.id = r.deposit_id JOIN skus s ON s.id = d.sku_id JOIN sales_orders o ON o.id = d.order_id
            WHERE x.warehouse_id = ${warehouseId}
            ORDER BY (x.status = 'SENT') DESC, x.sent_at DESC LIMIT 300`,
      ),
    );
  }
}
