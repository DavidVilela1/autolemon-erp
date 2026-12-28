/**
 * @file Vehicle identification (Sales, ADR-0041): plate or VIN → vehicle, with a search history
 * (who searched, for which customer, what, and the outcome).
 * @module sales
 *
 * Portugal's IMT offers no open plate lookup; plate data comes from paid providers under
 * contract. Until one is connected (`VehicleLookupProvider`, none by default — never a fake),
 * a search finds the vehicles already saved here, and an unknown vehicle is typed in once
 * (pre-filled from the offline VIN decode) so the next search finds it.
 *
 * Personal data: a plate or VIN tied to a customer identifies a person (RGPD). They are kept in
 * clear because they are the search key; access needs sales.view and is company-isolated (RLS).
 * Retention of the search history is an open owner decision (docs/NEXT_TASKS.md).
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { decodeVin, type IdentifyVehicleInput, normalisePlate, type VehicleInput, type VehicleSearchQuery } from '@autolemon/contracts';
import { NotFound, ValidationFailed } from '../common/errors.js';
import type { Database, Tx } from '../db/database.js';
import { one, row, rows } from '../db/database.js';
import { type Actor, companyScope, requirePermission } from '../platform/authz/actor.js';

/** Vehicle data a provider returns (TecDoc, a plate service). `providerRef` e.g. TecDoc KType. */
export interface VehicleData {
  plate?: string;
  vin?: string;
  make: string;
  model?: string;
  version?: string;
  year?: number;
  engineCode?: string;
  engineCc?: number;
  powerKw?: number;
  fuel?: string;
  providerRef?: string;
}

/** A connected vehicle-data provider. Not configured in this release (see ADR-0041). */
export interface VehicleLookupProvider {
  readonly id: string;
  lookup(q: { plate?: string; vin?: string }): Promise<VehicleData | null>;
}

const VEHICLE = sql`v.id, v.plate, v.vin, v.make, v.model, v.version, v.year, v.engine_code AS "engineCode", v.engine_cc AS "engineCc",
  v.power_kw AS "powerKw", v.fuel, v.source, v.provider, v.provider_ref AS "providerRef", v.updated_at AS "updatedAt"`;

type Input = z.infer<typeof VehicleInput>;

/** Plate/VIN identification and its history. */
export class VehicleService {
  constructor(
    private readonly database: Database,
    private readonly provider: VehicleLookupProvider | null = null,
  ) {}

  /** Identification is offered with a provider only when one is connected. */
  get providerId(): string | null {
    return this.provider?.id ?? null;
  }

  /** Looks a plate or VIN up and records the search. */
  async identify(actor: Actor, input: z.infer<typeof IdentifyVehicleInput>) {
    requirePermission(actor, 'sales.view');
    const plate = normalisePlate(input.query);
    const decoded = plate ? null : decodeVin(input.query);
    if (!plate && !decoded) {
      throw new ValidationFailed([{ path: 'query' }], 'Não é uma matrícula portuguesa nem um VIN (17 caracteres, sem I, O, Q)');
    }
    const queryType = plate ? 'PLATE' : 'VIN';
    const query = plate ?? decoded!.vin;
    const scope = companyScope(actor);
    const find = (tx: Tx) =>
      row<{ id: string; vin: string | null }>(
        tx,
        sql`SELECT ${VEHICLE} FROM vehicles v WHERE ${plate ? sql`v.plate = ${plate}` : sql`v.vin = ${query}`}`,
      );
    let vehicle = await this.database.tenantTx(scope, find);
    let providerError = false;
    if (!vehicle && this.provider) {
      try {
        const got = await this.provider.lookup(plate ? { plate } : { vin: query });
        if (got) {
          await this.database.tenantTx(scope, (tx) =>
            this.insert(tx, actor, { ...got, plate: got.plate ?? plate ?? undefined, vin: got.vin ?? decoded?.vin }, 'PROVIDER'),
          );
          vehicle = await this.database.tenantTx(scope, find);
        }
      } catch {
        // The provider being down must not block the counter: the search is NOT_FOUND, flagged.
        providerError = true;
      }
    }
    const searchId = randomUUID();
    const outcome = vehicle ? 'FOUND' : 'NOT_FOUND';
    await this.database.tenantTx(scope, (tx) =>
      tx.execute(
        sql`INSERT INTO vehicle_searches (id, company_id, user_id, customer_id, query_type, query, outcome, vehicle_id)
            VALUES (${searchId}, ${actor.companyId}, ${actor.userId}, ${input.customerId ?? null}, ${queryType}, ${query}, ${outcome},
              ${vehicle?.id ?? null})`,
      ),
    );
    return {
      searchId,
      queryType,
      query,
      outcome,
      vehicle: vehicle ?? null,
      decoded: decoded ?? (vehicle?.vin ? decodeVin(vehicle.vin) : null),
      provider: this.provider?.id ?? null,
      providerError,
    };
  }

  /** Saves a vehicle typed in by hand; with `searchId`, that NOT_FOUND search becomes ADDED. */
  async create(actor: Actor, input: Input) {
    requirePermission(actor, 'sales.manage');
    return this.database.tenantTx(companyScope(actor), async (tx) => {
      const { id } = await this.insert(tx, actor, input, 'MANUAL');
      if (input.searchId) {
        await one(
          tx,
          sql`UPDATE vehicle_searches SET outcome = 'ADDED', vehicle_id = ${id}
              WHERE id = ${input.searchId} AND user_id = ${actor.userId} AND outcome = 'NOT_FOUND' RETURNING id`,
          'Pesquisa',
        );
      }
      return { id };
    });
  }

  /** Corrects a saved vehicle (all fields replaced; it becomes a manual record). */
  async update(actor: Actor, id: string, input: Input) {
    requirePermission(actor, 'sales.manage');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      one<{ id: string }>(
        tx,
        sql`UPDATE vehicles SET plate = ${input.plate ?? null}, vin = ${input.vin ?? null}, make = ${input.make.trim()},
              model = ${input.model?.trim() || null}, version = ${input.version?.trim() || null}, year = ${input.year ?? null},
              engine_code = ${input.engineCode?.trim() || null}, engine_cc = ${input.engineCc ?? null}, power_kw = ${input.powerKw ?? null},
              fuel = ${input.fuel ?? null}, source = 'MANUAL', provider = NULL, provider_ref = NULL, updated_at = now()
            WHERE id = ${id} RETURNING id`,
        'Veículo',
      ),
    );
  }

  /** Search history, newest first: who searched, for which customer, what and the result. */
  async searches(actor: Actor, f: z.infer<typeof VehicleSearchQuery>) {
    requirePermission(actor, 'sales.view');
    return this.database.tenantTx(companyScope(actor), (tx) =>
      rows(
        tx,
        sql`SELECT s.id, s.created_at AS "createdAt", s.query_type AS "queryType", s.query, s.outcome,
              u.display_name AS "userName", c.id AS "customerId", c.number AS "customerNumber", c.name AS "customerName",
              v.id AS "vehicleId", v.make, v.model, v.year, v.plate, v.vin
            FROM vehicle_searches s JOIN users u ON u.id = s.user_id
            LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN vehicles v ON v.id = s.vehicle_id
            WHERE (${f.customerId ?? null}::uuid IS NULL OR s.customer_id = ${f.customerId ?? null}::uuid)
            ORDER BY s.created_at DESC, s.id LIMIT ${f.limit}`,
      ),
    );
  }

  /**
   * Deletes vehicle searches older than each company's chosen period (Vendas → Definições;
   * none by default). Run by the retention job, without a tenant context (ADR-0042).
   */
  async purgeHistory(): Promise<number> {
    const r = await this.database.systemTx((tx) => one<{ n: string }>(tx, sql`SELECT app_sales_retention_purge()::text AS n`));
    return Number(r.n);
  }

  /** One saved vehicle. */
  async vehicle(actor: Actor, id: string) {
    requirePermission(actor, 'sales.view');
    const v = await this.database.tenantTx(companyScope(actor), (tx) => row(tx, sql`SELECT ${VEHICLE} FROM vehicles v WHERE v.id = ${id}`));
    if (!v) throw new NotFound('Veículo');
    return v;
  }

  private insert(tx: Tx, actor: Actor, v: VehicleData, source: 'MANUAL' | 'PROVIDER') {
    return one<{ id: string }>(
      tx,
      sql`INSERT INTO vehicles (company_id, plate, vin, make, model, version, year, engine_code, engine_cc, power_kw, fuel, source,
            provider, provider_ref, created_by)
          VALUES (${actor.companyId}, ${v.plate ?? null}, ${v.vin ?? null}, ${v.make.trim()}, ${v.model?.trim() || null},
            ${v.version?.trim() || null}, ${v.year ?? null}, ${v.engineCode?.trim() || null}, ${v.engineCc ?? null}, ${v.powerKw ?? null},
            ${v.fuel ?? null}, ${source}, ${source === 'PROVIDER' ? this.provider!.id : null}, ${v.providerRef ?? null}, ${actor.userId})
          RETURNING id`,
    );
  }
}
