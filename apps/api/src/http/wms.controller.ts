/**
 * @file WMS HTTP endpoints. Controllers only parse/validate input and delegate; services apply
 * permission checks, warehouse scoping (object-level authorization), RLS and idempotency.
 * @module wms/http
 *
 * Company-level:   /api/wms/skus, /api/wms/brands, /api/wms/families, /api/wms/transfers,
 *                  /api/wms/reports/in-transit
 * Warehouse-level: /api/wms/w/:wh/... (warehouse id is authorised per request; staff may only
 *                  use their assigned warehouse, admins any warehouse of their company).
 * Every mutating WMS command requires an `Idempotency-Key` header.
 */
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  AddEquivalenceInput,
  AddSupersessionInput,
  AttributeQuery,
  CreateAttributeInput,
  CrossReferenceQuery,
  SetAttributeValuesInput,
  UpdateAttributeInput,
  AdjustStockInput,
  ChangeStockStatusInput,
  CloseOutboundInput,
  CompletePutawayInput,
  CreateContainerInput,
  CreateCountInput,
  CreateFamilyInput,
  CreateSupplierInput,
  CreateInboundInput,
  CreateNodeInput,
  CreateOutboundInput,
  CreatePackageInput,
  CreateReturnInput,
  CreateSkuInput,
  CreateTransferInput,
  ExpiryReportQuery,
  DispatchInput,
  DispatchTransferInput,
  ExecuteReplenishmentInput,
  FoundStockInput,
  InboundCostsInput,
  LedgerExportQuery,
  LedgerQuery,
  MinStockInput,
  MoveContainerInput,
  MoveStockInput,
  OpeningStockInput,
  PackInput,
  PickInput,
  ReceiveInput,
  ReceiveTransferInput,
  RecordCountInput,
  RenameFamilyInput,
  SearchQuery,
  SkuQuery,
  StockArticleQuery,
  UnpackInput,
  UnpickInput,
  UpdateNodeInput,
  UpdateSkuInput,
  ReplaceInboundLinesInput,
  ReplaceOutboundLinesInput,
  ReplenishmentRuleInput,
  ReturnDispositionInput,
  ReverseTransactionInput,
  Uuid,
} from '@autolemon/contracts';
import { ValidationFailed } from '../common/errors.js';
import { SERVICES, type Services } from '../composition.js';
import { actorOf, type AppRequest, idemKey, parse, uuidParam } from './http-util.js';

/** Company-level WMS routes. */
@Controller('api/wms')
export class WmsCompanyController {
  constructor(@Inject(SERVICES) private readonly s: Services) {}

  /** Article search (reference, Reference 2, TecDoc, equivalent reference, barcode, description) with brand/family filters. */
  @Get('skus')
  skus(@Req() req: AppRequest, @Query() q: unknown) {
    return this.s.skus.list(actorOf(req), parse(SkuQuery, q));
  }

  /** Create article. */
  @Post('skus')
  createSku(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.skus.create(actorOf(req), parse(CreateSkuInput, body));
  }

  /** Article with its equivalent references. */
  @Get('skus/:id')
  sku(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.skus.get(actorOf(req), uuidParam(id));
  }

  /** Edit article data. */
  @Put('skus/:id')
  updateSku(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.skus.update(actorOf(req), uuidParam(id), parse(UpdateSkuInput, body));
  }

  /** Set or clear (minQty null) the article's minimum stock in a warehouse. */
  @Put('skus/:id/min-stock')
  minStock(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.skus.setMinStock(actorOf(req), uuidParam(id), parse(MinStockInput, body));
  }

  /** Declare the article equivalent to a brand reference (transitive). */
  @Post('skus/:id/equivalences')
  addEquivalence(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.skus.addEquivalence(actorOf(req), uuidParam(id), parse(AddEquivalenceInput, body));
  }

  /** Remove a reference from the article's equivalence group. */
  @Post('skus/:id/equivalences/:eq/remove')
  @HttpCode(200)
  removeEquivalence(@Req() req: AppRequest, @Param('id') id: string, @Param('eq') eq: string) {
    return this.s.skus.removeEquivalence(actorOf(req), uuidParam(id), uuidParam(eq));
  }

  /** Declare an old (replaced or obsolete) reference that now leads to the article. */
  @Post('skus/:id/supersessions')
  addSupersession(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.parts.addSupersession(actorOf(req), uuidParam(id), parse(AddSupersessionInput, body));
  }

  /** Remove an old reference from the article. */
  @Post('skus/:id/supersessions/:sid/remove')
  @HttpCode(200)
  removeSupersession(@Req() req: AppRequest, @Param('id') id: string, @Param('sid') sid: string) {
    return this.s.parts.removeSupersession(actorOf(req), uuidParam(id), uuidParam(sid));
  }

  /** Set or clear the article's technical attribute values. */
  @Put('skus/:id/attributes')
  setAttributeValues(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.parts.setValues(actorOf(req), uuidParam(id), parse(SetAttributeValuesInput, body));
  }

  /** Everything a reference leads to: articles, replaced/obsolete references, OEM and aftermarket equivalents. */
  @Get('cross-reference')
  crossReference(@Req() req: AppRequest, @Query() q: unknown) {
    return this.s.parts.crossReference(actorOf(req), parse(CrossReferenceQuery, q).ref);
  }

  /** Technical attribute definitions (with familyId: those that apply to that family). */
  @Get('attributes')
  attributes(@Req() req: AppRequest, @Query() q: unknown) {
    return this.s.parts.attributes(actorOf(req), parse(AttributeQuery, q));
  }

  /** New technical attribute. */
  @Post('attributes')
  createAttribute(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.parts.createAttribute(actorOf(req), parse(CreateAttributeInput, body));
  }

  /** Rename, change unit, (de)activate an attribute. */
  @Put('attributes/:id')
  updateAttribute(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.parts.updateAttribute(actorOf(req), uuidParam(id), parse(UpdateAttributeInput, body));
  }

  /** Brands in use. */
  @Get('brands')
  brands(@Req() req: AppRequest) {
    return this.s.skus.brands(actorOf(req));
  }

  /** Suppliers. */
  @Get('suppliers')
  suppliers(@Req() req: AppRequest) {
    return this.s.skus.suppliers(actorOf(req));
  }

  /** Add a supplier. */
  @Post('suppliers')
  createSupplier(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.skus.createSupplier(actorOf(req), parse(CreateSupplierInput, body));
  }

  /** Families and sub-families. */
  @Get('families')
  families(@Req() req: AppRequest) {
    return this.s.skus.families(actorOf(req));
  }

  /** Create a family (or sub-family with parentId). */
  @Post('families')
  createFamily(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.skus.createFamily(actorOf(req), parse(CreateFamilyInput, body));
  }

  /** Rename a family. */
  @Put('families/:id')
  renameFamily(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.skus.renameFamily(actorOf(req), uuidParam(id), parse(RenameFamilyInput, body));
  }

  /** Delete an unused family. */
  @Post('families/:id/remove')
  @HttpCode(200)
  removeFamily(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.skus.removeFamily(actorOf(req), uuidParam(id));
  }

  /** CSV import (Content-Type: text/csv, ≤ 1 MB, ≤ 2000 rows, all-or-nothing). */
  @Post('skus/import')
  @HttpCode(200)
  importSkus(@Req() req: AppRequest, @Body() body: unknown) {
    if (typeof body !== 'string')
      throw new ValidationFailed([{ path: 'body', message: 'Envie text/csv' }], 'Content-Type text/csv obrigatório');
    return this.s.skus.importCsv(actorOf(req), body);
  }

  /** Transfers visible to the caller. */
  @Get('transfers')
  transfers(@Req() req: AppRequest) {
    return this.s.transfers.list(actorOf(req));
  }

  /** Transfer detail. */
  @Get('transfers/:id')
  transfer(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.transfers.get(actorOf(req), uuidParam(id));
  }

  /** Create transfer (source side). */
  @Post('transfers')
  createTransfer(@Req() req: AppRequest, @Body() body: unknown) {
    return this.s.transfers.create(actorOf(req), idemKey(req), parse(CreateTransferInput, body));
  }

  /** Source dispatch. */
  @Post('transfers/:id/dispatch')
  @HttpCode(200)
  dispatchTransfer(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.transfers.dispatch(actorOf(req), uuidParam(id), idemKey(req), parse(DispatchTransferInput, body));
  }

  /** Destination receipt. */
  @Post('transfers/:id/receive')
  @HttpCode(200)
  receiveTransfer(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.s.transfers.receive(actorOf(req), uuidParam(id), idemKey(req), parse(ReceiveTransferInput, body));
  }

  /** Source reserves stock for the transfer lines (FEFO; dispatch consumes the reservations). */
  @Post('transfers/:id/allocate')
  @HttpCode(200)
  allocateTransfer(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.transfers.allocate(actorOf(req), uuidParam(id), idemKey(req));
  }

  /** Source cancel of a DRAFT transfer (nothing shipped). */
  @Post('transfers/:id/cancel')
  @HttpCode(200)
  cancelTransfer(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.transfers.cancel(actorOf(req), uuidParam(id), idemKey(req));
  }

  /** Destination close (records in-transit loss). */
  @Post('transfers/:id/close')
  @HttpCode(200)
  closeTransfer(@Req() req: AppRequest, @Param('id') id: string) {
    return this.s.transfers.close(actorOf(req), uuidParam(id), idemKey(req));
  }

  /** In-transit report. */
  @Get('reports/in-transit')
  inTransit(@Req() req: AppRequest) {
    return this.s.reports.inTransit(actorOf(req));
  }
}

/** Warehouse-scoped WMS routes. */
@Controller('api/wms/w/:wh')
export class WmsWarehouseController {
  constructor(@Inject(SERVICES) private readonly s: Services) {}

  // ---------------------------------------------------------------- topology
  @Get('nodes')
  nodes(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.topology.listNodes(actorOf(req), uuidParam(wh));
  }
  @Post('nodes')
  createNode(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.topology.createNode(actorOf(req), uuidParam(wh), idemKey(req), parse(CreateNodeInput, body));
  }
  @Post('nodes/:nodeId')
  @HttpCode(200)
  updateNode(@Req() req: AppRequest, @Param('wh') wh: string, @Param('nodeId') nodeId: string, @Body() body: unknown) {
    return this.s.topology.updateNode(actorOf(req), uuidParam(wh), uuidParam(nodeId), idemKey(req), parse(UpdateNodeInput, body));
  }
  @Get('containers')
  containers(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.topology.listContainers(actorOf(req), uuidParam(wh));
  }
  @Post('containers')
  createContainer(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.topology.createContainer(actorOf(req), uuidParam(wh), idemKey(req), parse(CreateContainerInput, body));
  }
  @Post('containers/:id/move')
  @HttpCode(200)
  moveContainer(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.topology.moveContainer(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(MoveContainerInput, body));
  }
  @Post('containers/:id/close')
  @HttpCode(200)
  closeContainer(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.topology.closeContainer(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }
  @Get('containers/:id/history')
  containerHistory(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.topology.containerHistory(actorOf(req), uuidParam(wh), uuidParam(id));
  }

  // ---------------------------------------------------------------- stock
  @Get('stock')
  stock(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    const p = parse(z.object({ skuId: Uuid.optional() }).strict(), q);
    return this.s.stock.positions(actorOf(req), uuidParam(wh), p.skuId);
  }
  /** Stock screen: article search with free stock and availability in this warehouse. */
  @Get('stock/articles')
  stockArticles(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    return this.s.stock.articles(actorOf(req), uuidParam(wh), parse(StockArticleQuery, q));
  }

  /** Product window (warehouse part): totals, last entry/exit, other warehouses, equivalents' stock. */
  @Get('stock/articles/:skuId')
  stockArticle(@Req() req: AppRequest, @Param('wh') wh: string, @Param('skuId') skuId: string) {
    return this.s.stock.article(actorOf(req), uuidParam(wh), uuidParam(skuId));
  }

  @Get('stock/summary')
  summary(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.stock.summary(actorOf(req), uuidParam(wh));
  }
  @Get('stock/reconciliation')
  reconciliation(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    const p = parse(z.object({ full: z.enum(['true', 'false']).optional() }).strict(), q);
    return this.s.stock.reconciliation(actorOf(req), uuidParam(wh), { full: p.full === 'true' });
  }
  @Post('stock/opening')
  opening(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.stock.opening(actorOf(req), uuidParam(wh), idemKey(req), parse(OpeningStockInput, body));
  }
  @Post('stock/move')
  @HttpCode(200)
  move(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.stock.move(actorOf(req), uuidParam(wh), idemKey(req), parse(MoveStockInput, body));
  }
  @Post('stock/status')
  @HttpCode(200)
  changeStatus(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.stock.changeStatus(actorOf(req), uuidParam(wh), idemKey(req), parse(ChangeStockStatusInput, body));
  }
  @Post('stock/adjust')
  @HttpCode(200)
  adjust(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.stock.adjust(actorOf(req), uuidParam(wh), idemKey(req), parse(AdjustStockInput, body));
  }
  @Post('transactions/:id/reverse')
  @HttpCode(200)
  reverse(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.stock.reverse(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(ReverseTransactionInput, body));
  }

  // ---------------------------------------------------------------- inbound & putaway
  @Get('inbound')
  inboundList(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.inbound.list(actorOf(req), uuidParam(wh));
  }
  @Get('inbound/:id')
  inbound(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.inbound.get(actorOf(req), uuidParam(wh), uuidParam(id));
  }
  @Post('inbound')
  createInbound(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.inbound.create(actorOf(req), uuidParam(wh), idemKey(req), parse(CreateInboundInput, body));
  }
  @Put('inbound/:id/lines')
  inboundLines(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.inbound.replaceLines(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(ReplaceInboundLinesInput, body));
  }
  @Put('inbound/:id/costs')
  inboundCosts(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.inbound.setCosts(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(InboundCostsInput, body));
  }
  @Post('inbound/:id/release')
  @HttpCode(200)
  releaseInbound(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.inbound.release(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }
  @Post('inbound/:id/cancel')
  @HttpCode(200)
  cancelInbound(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.inbound.cancel(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }
  @Post('inbound/:id/receive')
  @HttpCode(200)
  receive(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.inbound.receive(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(ReceiveInput, body));
  }
  @Post('inbound/:id/close')
  @HttpCode(200)
  closeInbound(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.inbound.close(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }
  @Get('putaway')
  putaway(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.inbound.putawayTasks(actorOf(req), uuidParam(wh));
  }
  @Get('putaway/:id/suggestions')
  suggestions(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.inbound.suggestions(actorOf(req), uuidParam(wh), uuidParam(id));
  }
  @Post('putaway/:id/complete')
  @HttpCode(200)
  completePutaway(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.inbound.completePutaway(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(CompletePutawayInput, body));
  }

  // ---------------------------------------------------------------- outbound
  @Get('outbound')
  outboundList(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.outbound.list(actorOf(req), uuidParam(wh));
  }
  @Get('outbound/:id')
  outbound(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.outbound.get(actorOf(req), uuidParam(wh), uuidParam(id));
  }
  @Get('outbound/:id/dispatch-note')
  dispatchNote(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.outbound.dispatchNote(actorOf(req), uuidParam(wh), uuidParam(id));
  }
  @Post('outbound')
  createOutbound(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.outbound.create(actorOf(req), uuidParam(wh), idemKey(req), parse(CreateOutboundInput, body));
  }
  @Put('outbound/:id/lines')
  outboundLines(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.replaceLines(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(ReplaceOutboundLinesInput, body));
  }
  @Post('outbound/:id/allocate')
  @HttpCode(200)
  allocate(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.outbound.allocate(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }
  @Post('outbound/:id/pick')
  @HttpCode(200)
  pick(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.pick(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(PickInput, body));
  }
  @Post('outbound/:id/unpick')
  @HttpCode(200)
  unpick(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.unpick(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(UnpickInput, body));
  }
  @Post('outbound/:id/unpack')
  @HttpCode(200)
  unpack(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.unpack(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(UnpackInput, body));
  }
  @Post('outbound/:id/packages')
  createPackage(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.createPackage(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(CreatePackageInput, body));
  }
  @Post('outbound/:id/pack')
  @HttpCode(200)
  pack(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.pack(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(PackInput, body));
  }
  @Post('outbound/:id/dispatch')
  @HttpCode(200)
  dispatch(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.dispatch(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(DispatchInput, body));
  }
  @Post('outbound/:id/close')
  @HttpCode(200)
  closeOutbound(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.outbound.close(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(CloseOutboundInput, body));
  }
  @Post('outbound/:id/cancel')
  @HttpCode(200)
  cancelOutbound(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.outbound.cancel(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }

  // ---------------------------------------------------------------- returns
  @Get('returns')
  returns(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.returns.list(actorOf(req), uuidParam(wh));
  }
  @Post('returns')
  createReturn(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.returns.create(actorOf(req), uuidParam(wh), idemKey(req), parse(CreateReturnInput, body));
  }
  @Post('returns/:id/disposition')
  @HttpCode(200)
  disposition(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.returns.disposition(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(ReturnDispositionInput, body));
  }

  // ---------------------------------------------------------------- counts
  @Get('counts')
  counts(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.counts.list(actorOf(req), uuidParam(wh));
  }
  @Get('counts/:id')
  count(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.counts.get(actorOf(req), uuidParam(wh), uuidParam(id));
  }
  @Post('counts')
  createCount(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.counts.create(actorOf(req), uuidParam(wh), idemKey(req), parse(CreateCountInput, body));
  }
  @Post('counts/:id/lines/:lineId/count')
  @HttpCode(200)
  recordCount(
    @Req() req: AppRequest,
    @Param('wh') wh: string,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
  ) {
    return this.s.counts.record(actorOf(req), uuidParam(wh), uuidParam(id), uuidParam(lineId), idemKey(req), parse(RecordCountInput, body));
  }
  @Post('counts/:id/found')
  found(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.counts.found(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req), parse(FoundStockInput, body));
  }
  @Post('counts/:id/submit')
  @HttpCode(200)
  submitCount(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.counts.submit(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }
  @Post('counts/:id/lines/:lineId/recount')
  @HttpCode(200)
  recount(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string, @Param('lineId') lineId: string) {
    return this.s.counts.recount(actorOf(req), uuidParam(wh), uuidParam(id), uuidParam(lineId), idemKey(req));
  }
  @Post('counts/:id/approve')
  @HttpCode(200)
  approveCount(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.counts.approve(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }
  @Post('counts/:id/cancel')
  @HttpCode(200)
  cancelCount(@Req() req: AppRequest, @Param('wh') wh: string, @Param('id') id: string) {
    return this.s.counts.cancel(actorOf(req), uuidParam(wh), uuidParam(id), idemKey(req));
  }

  // ---------------------------------------------------------------- replenishment
  @Post('replenishment/rules')
  rule(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.replenishment.upsertRule(actorOf(req), uuidParam(wh), idemKey(req), parse(ReplenishmentRuleInput, body));
  }
  @Get('replenishment/suggestions')
  replenishSuggestions(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.replenishment.suggestions(actorOf(req), uuidParam(wh));
  }
  @Post('replenishment/execute')
  @HttpCode(200)
  replenish(@Req() req: AppRequest, @Param('wh') wh: string, @Body() body: unknown) {
    return this.s.replenishment.execute(actorOf(req), uuidParam(wh), idemKey(req), parse(ExecuteReplenishmentInput, body));
  }

  // ---------------------------------------------------------------- reports
  @Get('reports/ledger')
  ledger(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    return this.s.reports.ledger(actorOf(req), uuidParam(wh), parse(LedgerQuery, q));
  }
  @Get('reports/discrepancies')
  discrepancies(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.reports.discrepancies(actorOf(req), uuidParam(wh));
  }
  @Get('reports/stock')
  stockReport(@Req() req: AppRequest, @Param('wh') wh: string) {
    return this.s.reports.stock(actorOf(req), uuidParam(wh));
  }
  @Get('reports/ledger.csv')
  async ledgerCsv(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown, @Res({ passthrough: true }) reply: FastifyReply) {
    const csv = await this.s.reports.exportLedgerCsv(actorOf(req), uuidParam(wh), parse(LedgerExportQuery, q));
    void reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="movimentos.csv"');
    return csv;
  }
  @Get('reports/expiry')
  expiry(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    return this.s.reports.expiry(actorOf(req), uuidParam(wh), parse(ExpiryReportQuery, q));
  }
  @Get('search')
  search(@Req() req: AppRequest, @Param('wh') wh: string, @Query() q: unknown) {
    return this.s.reports.search(actorOf(req), uuidParam(wh), parse(SearchQuery, q));
  }
  @Get('reports/stock.csv')
  async stockCsv(@Req() req: AppRequest, @Param('wh') wh: string, @Res({ passthrough: true }) reply: FastifyReply) {
    const csv = await this.s.reports.exportStockCsv(actorOf(req), uuidParam(wh));
    // Headers set only after authorization succeeded (errors stay JSON).
    void reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="stock.csv"');
    return csv;
  }
}
