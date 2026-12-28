/**
 * @file Warehouse (WMS) pages, loaded as one chunk on first use (code-splitting by module).
 * @module web/pages
 */
export { InboundPage, PutawayPage } from './Inbound';
export { CountsPage, ReplenishmentPage, ReturnsPage, TransfersPage } from './Operations';
export { OutboundPage } from './Outbound';
export { CorrectionsPage, ReportsPage } from './Reports';
export { LabelsPage, SkusPage } from './Skus';
export { StockPage } from './Stock';
export { StructurePage } from './Structure';
