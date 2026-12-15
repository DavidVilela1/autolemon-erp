/**
 * @file Sales HTTP endpoints (ADR-0038). Registered only when the `sales` module is enabled.
 * Controllers parse and delegate; SalesService checks sales permissions and warehouse scope,
 * and the WMS services it calls re-check theirs.
 * @module sales/http
 *
 * Company-level:   /api/sales/customers[/:id/visits], /api/sales/price-tables, /api/sales/salespeople
 * Warehouse-level: /api/sales/w/:wh/orders, /api/sales/w/:wh/articles
 */
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req } from '@nestjs/common';
import {
  CreateCustomerInput,
  CreatePriceTableInput,
  CreateSalesOrderInput,
  CustomerQuery,
  CustomerVisitInput,
  ReplaceSalesLinesInput,
  SalesArticleQuery,
  SalesOrderQuery,
  UpdateCustomerInput,
  UpdatePriceTableInput,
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
    const f = parse(SalesArticleQuery, q);
    return this.s.sales.articles(actorOf(req), uuidParam(wh), f.q, f.limit);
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
}
