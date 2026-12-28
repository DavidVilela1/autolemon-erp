/**
 * @file External data integrations the ERP is prepared for (ADR-0041).
 * @module platform/integrations
 *
 * Each entry names what the integration will supply and where it plugs in. None has a
 * connector in this release, so none can be activated: the status screen says so plainly.
 * When a connector ships, it implements the module's interface (e.g. Sales
 * `VehicleLookupProvider`; TecDoc attributes use source TECDOC in sku_attributes) and its entry
 * here gets `connector: true`. Subscription, billing and one-click activation are a later
 * design (owner, 2026-12-28); credentials will come from the secrets store, never from code.
 */

/** One integration and the data it will supply. */
export interface IntegrationDescriptor {
  id: 'tecdoc' | 'vehicle-data';
  name: string;
  supplier: string;
  supplies: string[];
  /** A connector exists in this build (none yet). */
  connector: boolean;
}

/** Integrations known to this build. */
export const INTEGRATIONS: readonly IntegrationDescriptor[] = [
  {
    id: 'tecdoc',
    name: 'Catálogo TecDoc',
    supplier: 'TecAlliance (licença paga)',
    supplies: ['Atributos técnicos dos artigos', 'Referências OEM e equivalentes', 'Veículos compatíveis (KType)'],
    connector: false,
  },
  {
    id: 'vehicle-data',
    name: 'Identificação por matrícula',
    supplier: 'Fornecedor de dados de veículos com contrato (o IMT não tem acesso aberto)',
    supplies: ['Matrícula → marca, modelo, ano, motor e VIN'],
    connector: false,
  },
];

/** Status of every integration for the company (read-only until connectors exist). */
export function integrationStatus() {
  return INTEGRATIONS.map((i) => ({ ...i, status: i.connector ? 'AVAILABLE' : 'NO_CONNECTOR' }));
}
