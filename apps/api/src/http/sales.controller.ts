/**
 * @file Sales HTTP endpoints (ADR-0038). Registered only when the `sales` module is enabled.
 * Controllers parse and delegate; SalesService checks sales permissions and warehouse scope,
 * and the WMS services it calls re-check theirs.
 * @module sales/http
 *
 * Company-level:   /api/sales/customers[/:id/visits], /api/sales/price-tables, /api/sales/salespeople
 * Company-level:   /api/sales/vehicles[/identify], /api/sales/vehicle-searches, /api/sales/settings, /api/sales/core-values
 * Warehouse-level: /api/sales/w/:wh/orders, /api/sales/w/:wh/articles, /api/sales/w/:wh/cores, …/core-supplier-returns
 */
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req } from '@nestjs/common';
import {
  CoreDepositQuery,
  CoreReturnInput,
  CoreSupplierCreditInput,
  CoreSupplierReturnInput,
  CoreValueInput,
  CreateCustomerInput,
  CreatePriceTableInput,
  CreateSalesOrderInput,
  CustomerQuery,
  CustomerVisitInput,
  IdentifyVehicleInput,
  ReplaceSalesLinesInput,
  SalesArticleQuery,
  SalesOrderQuery,
  SalesReturnInput,
  SalesSettingsInput,
  UpdateCustomerInput,
  UpdatePriceTableInput,
  VehicleInput,
  VehicleSearchQuery,
} from '@autolemon/contracts';
import { SERVICES, type Services } from '../composition.js';
import { actorOf, type AppRequest, parse, uuidParam } from './http-util.js';

/** Customers and internal sales orders. */
@Controller('api/sales')
export class SalesController {
  constructor(@Inject(SERVICES) private readonly s: Services) {}

  /** Price tables. */
  @Get('price-tables')
  priceTables(@Req() req: AppRequest) {
    return this.s.sales.priceTables(actorOf(req));
  }

  /** New price table (administrators). */
  @Post('price-tables')
  createPriceTable(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.sales.createPriceTable(actorOf(req), parse(CreatePriceTableInput, body));
  }

  /** Change a price table (administrators). */
  @Put('price-tables/:id')
  updatePriceTable(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.sales.updatePriceTable(actorOf(req), uuidParam(id), parse(UpdatePriceTableInput, body));
  }

  /** People who can be a customer's salesperson. */
  @Get('salespeople')
  salespeople(@Req() req: AppRequest) {
    return this.s.sales.salespeople(actorOf(req));
  }

  /** Customers (search by name, number, NIF or city; filter by salesperson). */
  @Get('customers')
  customers(@Req() req: AppRequest, @Query() q: unknown) {
    return this.s.sales.customers(actorOf(req), parse(CustomerQuery, q));
  }

  /** New customer. */
  @Post('customers')
  createCustomer(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.sales.createCustomer(actorOf(req), parse(CreateCustomerInput, body));
  }

  /** One customer with contact details. */
  @Get('customers/:id')
  customer(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.sales.customer(actorOf(req), uuidParam(id));
  }

  /** Change a customer. */
  @Put('customers/:id')
  updateCustomer(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.sales.updateCustomer(actorOf(req), uuidParam(id), parse(UpdateCustomerInput, body));
  }

  /** Visits to a customer. */
  @Get('customers/:id/visits')
  visits(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.sales.visits(actorOf(req), uuidParam(id));
  }

  /** Record a visit to a customer. */
  @Post('customers/:id/visits')
  addVisit(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.sales.addVisit(actorOf(req), uuidParam(id), parse(CustomerVisitInput, body));
  }

  /** Articles for an order line: free stock here and sale price. */
  @Get('w/:wh/articles')
  articles(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    return this.s.sales.articles(actorOf(req), uuidParam(wh), parse(SalesArticleQuery, q));
  }

  /** Orders of the warehouse. */
  @Get('w/:wh/orders')
  orders(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    return this.s.sales.orders(actorOf(req), uuidParam(wh), parse(SalesOrderQuery, q));
  }

  /** New DRAFT order. */
  @Post('w/:wh/orders')
  createOrder(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.sales.createOrder(actorOf(req), uuidParam(wh), parse(CreateSalesOrderInput, body));
  }

  /** One order with lines, totals and warehouse progress. */
  @Get('w/:wh/orders/:id')
  order(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.sales.order(actorOf(req), uuidParam(wh), uuidParam(id));
  }

  /** Replace the lines of a DRAFT order. */
  @Put('w/:wh/orders/:id/lines')
  replaceLines(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.sales.replaceLines(actorOf(req), uuidParam(wh), uuidParam(id), parse(ReplaceSalesLinesInput, body));
  }

  /** Confirm: create and allocate the WMS outbound request. */
  @Post('w/:wh/orders/:id/confirm')
  @HttpCode(200)
  confirm(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.sales.confirm(actorOf(req), uuidParam(wh), uuidParam(id));
  }

  /** Cancel (also cancels the WMS request of a confirmed order). */
  @Post('w/:wh/orders/:id/cancel')
  @HttpCode(200)
  cancel(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.sales.cancel(actorOf(req), uuidParam(wh), uuidParam(id));
  }

  // ------------------------------------------------------------ returns and personal data (ADR-0042)

  /** Record goods the customer brought back from a dispatched order. */
  @Post('w/:wh/orders/:id/returns')
  createReturn(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.care.createReturn(actorOf(req), uuidParam(wh), uuidParam(id), parse(SalesReturnInput, body));
  }

  /** Returns of an order. */
  @Get('w/:wh/orders/:id/returns')
  orderReturns(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.care.returns(actorOf(req), uuidParam(wh), uuidParam(id));
  }

  /** Everything held about a customer (administrators, step-up, audited). */
  @Get('customers/:id/export')
  exportCustomer(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.care.exportCustomer(actorOf(req), uuidParam(id));
  }

  /** Erase a customer's personal data (administrators, step-up, audited). */
  @Post('customers/:id/erase')
  @HttpCode(200)
  eraseCustomer(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.care.eraseCustomer(actorOf(req), uuidParam(id));
  }

  // ------------------------------------------------------------ vehicle identification (ADR-0041)

  /** Identify a vehicle by Portuguese plate or VIN (recorded in the search history). */
  @Post('vehicles/identify')
  @HttpCode(200)
  identify(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.vehicles.identify(actorOf(req), parse(IdentifyVehicleInput, body));
  }

  /** Save a vehicle typed in by hand. */
  @Post('vehicles')
  createVehicle(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.vehicles.create(actorOf(req), parse(VehicleInput, body));
  }

  /** One saved vehicle. */
  @Get('vehicles/:id')
  vehicle(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.vehicles.vehicle(actorOf(req), uuidParam(id));
  }

  /** Correct a saved vehicle. */
  @Put('vehicles/:id')
  updateVehicle(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.vehicles.update(actorOf(req), uuidParam(id), parse(VehicleInput, body));
  }

  /** Identification history: user, customer, query, result. */
  @Get('vehicle-searches')
  vehicleSearches(@Req() req: AppRequest, @Query() q: unknown) {
    return this.s.vehicles.searches(actorOf(req), parse(VehicleSearchQuery, q));
  }

  // ------------------------------------------------------------ cores / cascos (ADR-0041)

  /** Company core options. */
  @Get('settings')
  settings(@Req() req: AppRequest) {
    return this.s.cores.settings(actorOf(req));
  }

  /** Change the core options (administrators; affects future deposits only). */
  @Put('settings')
  updateSettings(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.cores.updateSettings(actorOf(req), parse(SalesSettingsInput, body));
  }

  /** Articles with a core value. */
  @Get('core-values')
  coreValues(@Req() req: AppRequest) {
    return this.s.cores.values(actorOf(req));
  }

  /** Set or remove an article's core value (administrators). */
  @Put('core-values/:skuId')
  setCoreValue(@Req() req: AppRequest, @Param('skuId') skuId: string, @Body() body: unknown) {
    return this.s.cores.setValue(actorOf(req), uuidParam(skuId), parse(CoreValueInput, body));
  }

  /** Core deposits of the warehouse (default: still open). */
  @Get('w/:wh/cores')
  cores(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    return this.s.cores.deposits(actorOf(req), uuidParam(wh), parse(CoreDepositQuery, q));
  }

  /** Record cores handed back for a deposit. */
  @Post('w/:wh/cores/:id/returns')
  addCoreReturn(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.cores.addReturn(actorOf(req), uuidParam(wh), uuidParam(id), parse(CoreReturnInput, body));
  }

  /** Send returned cores to a supplier. */
  @Post('w/:wh/core-returns/:id/supplier')
  sendCoreToSupplier(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.cores.sendToSupplier(actorOf(req), uuidParam(wh), uuidParam(id), parse(CoreSupplierReturnInput, body));
  }

  /** Cores sent to suppliers. */
  @Get('w/:wh/core-supplier-returns')
  coreSupplierReturns(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.cores.supplierReturns(actorOf(req), uuidParam(wh));
  }

  /** Record the supplier's credit for cores sent. */
  @Post('w/:wh/core-supplier-returns/:id/credited')
  @HttpCode(200)
  coreSupplierCredited(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.cores.supplierCredited(actorOf(req), uuidParam(wh), uuidParam(id), parse(CoreSupplierCreditInput, body));
  }
}
