/**
 * @file Composition root: builds every service once from validated configuration.
 * @module platform
 *
 * Services are plain classes wired explicitly here (ADR-0005) instead of relying on decorator
 * metadata reflection. NestJS controllers receive this container through one injection token.
 * This keeps the dependency graph visible in one file and makes services trivially testable.
 */
import type { AppConfig } from './config/env.js';
import { Database } from './db/database.js';
import { AdminService } from './platform/admin/admin.service.js';
import { AuditService } from './platform/audit/audit.service.js';
import { AccountService } from './platform/auth/account.service.js';
import { AuthService } from './platform/auth/auth.service.js';
import { PasskeyService } from './platform/auth/passkey.service.js';
import { ThrottleService } from './platform/auth/throttle.service.js';
import { FieldCrypto } from './platform/crypto/field-crypto.js';
import { ExternalKmsProvider, type KeyProvider, LocalDevKeyProvider } from './platform/crypto/key-provider.js';
import { type ModuleDescriptor, resolveModules } from './platform/modules/registry.js';
import { OutboxDispatcher } from './platform/outbox/outbox.dispatcher.js';
import { RetentionService } from './platform/retention/retention.service.js';
import { RequestMetrics } from './platform/monitoring/request-metrics.js';
import { SecurityMonitor } from './platform/monitoring/security-monitor.js';
import { SystemOverview } from './platform/monitoring/system-overview.js';
import { SecuritySignals } from './platform/audit/security-signals.js';
import { configureBreachedCorpus } from './platform/auth/breached-corpus.js';
import { CoresService } from './sales/cores.service.js';
import { CustomerCareService } from './sales/customer-care.service.js';
import { SalesService } from './sales/sales.service.js';
import { VehicleService } from './sales/vehicle.service.js';
import { CountService } from './wms/count.service.js';
import { WmsDashboard } from './wms/dashboard.service.js';
import { InboundService } from './wms/inbound.service.js';
import { OutboundService } from './wms/outbound.service.js';
import { ReplenishmentService } from './wms/replenishment.service.js';
import { ReportService } from './wms/report.service.js';
import { ReturnsService } from './wms/returns.service.js';
import { WmsRunner } from './wms/runner.js';
import { SkuService } from './wms/sku.service.js';
import { PartsService } from './wms/parts.service.js';
import { StockService } from './wms/stock.service.js';
import { TopologyService } from './wms/topology.service.js';
import { TransferService } from './wms/transfer.service.js';

/** Injection token for the service container. */
export const SERVICES = Symbol('AUTOLEMON_SERVICES');

/** All application services. */
export interface Services {
  cfg: AppConfig;
  modules: ModuleDescriptor[];
  database: Database;
  audit: AuditService;
  crypto: FieldCrypto;
  auth: AuthService;
  passkeys: PasskeyService;
  account: AccountService;
  admin: AdminService;
  outbox: OutboxDispatcher;
  retention: RetentionService;
  monitor: SecurityMonitor;
  signals: SecuritySignals;
  /** In-process HTTP metrics (fed by a Fastify hook in app.ts). */
  metrics: RequestMetrics;
  /** Administrator dashboard, technical part. */
  system: SystemOverview;
  /** Administrator dashboard, warehouse part. */
  wmsDashboard: WmsDashboard;
  topology: TopologyService;
  skus: SkuService;
  stock: StockService;
  inbound: InboundService;
  outbound: OutboundService;
  transfers: TransferService;
  returns: ReturnsService;
  counts: CountService;
  replenishment: ReplenishmentService;
  reports: ReportService;
  /** Replaced/obsolete references, technical attributes, cross-reference lookup. */
  parts: PartsService;
  /** Sales module (its routes exist only when `sales` is enabled). */
  sales: SalesService;
  /** Sales: plate/VIN identification and search history. */
  vehicles: VehicleService;
  /** Sales: cores (cascos) and reconstructions. */
  cores: CoresService;
  /** Sales: customer returns, personal-data export/erasure, dashboard figures. */
  care: CustomerCareService;
}

/** Selects the key provider; local-dev is refused in production by loadConfig. */
export function keyProviderFor(cfg: AppConfig): KeyProvider {
  if (cfg.KEY_PROVIDER === 'local-dev') return new LocalDevKeyProvider(cfg.LOCAL_DEV_KEKS!);
  return new ExternalKmsProvider();
}

/** Builds the service graph. */
export function buildServices(cfg: AppConfig): Services {
  const modules = resolveModules(cfg.ENABLED_MODULES);
  // Fails fast at startup on a malformed corpus rather than silently skipping the check.
  configureBreachedCorpus(cfg.BREACHED_PASSWORD_CORPUS);
  const database = new Database(cfg);
  const audit = new AuditService(database);
  const crypto = new FieldCrypto(database, keyProviderFor(cfg));
  const throttle = new ThrottleService(database, cfg.AUTH_THROTTLE_ENABLED);
  const auth = new AuthService(database, cfg, audit, crypto, throttle);
  const runner = new WmsRunner(database);
  const step = cfg.STEP_UP_MINUTES;
  const monitor = new SecurityMonitor(database, audit, cfg);
  const metrics = new RequestMetrics();
  const skus = new SkuService(database, audit);
  const stock = new StockService(runner, audit, step);
  const outbound = new OutboundService(runner, crypto);
  const returns = new ReturnsService(runner);
  const sales = new SalesService(database, crypto, skus, stock, outbound);
  // No vehicle-data provider is connected (ADR-0041): searches use saved vehicles only.
  const vehicles = new VehicleService(database, null);
  return {
    cfg,
    modules,
    database,
    audit,
    crypto,
    auth,
    passkeys: new PasskeyService(database, cfg, audit, auth, throttle),
    account: new AccountService(database, cfg, audit, auth, throttle),
    admin: new AdminService(database, audit, auth, crypto, step),
    outbox: new OutboxDispatcher(database),
    retention: new RetentionService(database, cfg, audit, { vehicleSearches: () => vehicles.purgeHistory() }),
    monitor,
    signals: new SecuritySignals(audit),
    metrics,
    system: new SystemOverview(database, metrics, monitor),
    wmsDashboard: new WmsDashboard(database),
    topology: new TopologyService(runner),
    skus,
    stock,
    inbound: new InboundService(runner),
    outbound,
    transfers: new TransferService(runner, database, audit),
    returns,
    counts: new CountService(runner, audit, step),
    replenishment: new ReplenishmentService(runner),
    reports: new ReportService(runner, database, audit, step),
    parts: new PartsService(database),
    sales,
    vehicles,
    care: new CustomerCareService(database, sales, outbound, returns, audit, step),
    cores: new CoresService(database, audit),
  };
}
