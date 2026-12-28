# ADR-0042 — Sales: from search to sale, customer returns, personal data, Sales dashboard

Status: Accepted (v0.6.31, 2026-12-28). Owning module: sales, platform (retention hook), web.
Extends ADR-0038, ADR-0039 and ADR-0041.

Owner request of 2026-12-28 ("do all"), on the suggested next Sales slice:

- connect the parts search to selling;
- record the vehicle on the order;
- a one-step counter sale;
- delivery status back to the order;
- customer returns;
- Sales figures on the dashboard;
- the pending RGPD items: export/erasure, and retention of the vehicle search history.

## Decision

**1. From search to sale (web only, no new API).**

- **Order in preparation.** An in-memory "order in preparation" (`apps/web/src/sales-draft.ts`)
  holds the customer, the vehicle and the lines. It is shared by Identificação, Pesquisa de peças
  and Encomendas.
- **Carrying the vehicle.** "Procurar peças para este veículo" carries the customer and the
  vehicle to the parts search.
- **Adding parts.** "Adicionar à encomenda" adds one unit of a priced article.
- **Encomendas.** The page shows the prepared order with the vehicle.
- **Counter sale.** "Venda ao balcão" creates the order and confirms it. If the confirmation
  fails (stock short), the draft stays open with the error shown.
- **Lost on reload.** The order in preparation is lost on reload. It is a convenience, not a
  document.

**2. Vehicle on the order.**

- `sales_orders.vehicle_id` (FK to `vehicles`) is set on creation.
- The order shows the plate and the vehicle.
- The order list shows the plate and finds orders by plate, with or without dashes.

**3. Delivery status.** Already shown since v0.6.26 (`fulfilment`): the WMS request number and
status, and reserved and dispatched quantities per line. No change.

**4. Customer returns of goods.**

- **Recording.** `POST /api/sales/w/{wh}/orders/{id}/returns` takes `{ inspectionNodeId,
lines[{ lineNo, qty }] }`. It is only for confirmed orders.
- **Limits.** Per line: the ordered quantity minus earlier returns. Per article: what the WMS
  dispatched minus earlier returns.
- **WMS side.** The units enter the WMS as a return (`ReturnsService.create`) at the chosen
  inspection node, with the order number as reference. The warehouse then decides the
  disposition as today.
- **Sales side.** The Sales record `sales_returns` (DVC-<WH>-n) keeps the goods value with IVA
  as **credit due**. The credit note waits for invoicing. Core deposits keep their own flow
  (ADR-0041).
- **Known limit (in code).** The WMS return and the Sales record are written in two
  transactions. Two people returning the same order at the same instant could both pass the
  checks. Accepted for now and marked as a `shortcut:` in the code.

**5. Personal data (RGPD; closes the build part of gate SA-08).**

- **Export.** `GET /api/sales/customers/{id}/export` returns one JSON file: record and
  decrypted contact, visits, orders with lines and plate, vehicle searches, cores and returns.
- **Erasure.** `POST /api/sales/customers/{id}/erase` does the following:
  - anonymises the customer: name "Cliente apagado <n.º>", no NIF, contact, note, city or
    region; inactive; `erased_at` set;
  - deletes the visit notes;
  - unlinks the customer's vehicle searches and the vehicle on its orders;
  - keeps the orders (internal records, amounts) attached to the anonymised customer.
- **Refused while something is owed.** Erasure is refused while cores are out, credit is due
  or a draft order exists, because nobody could then be credited.
- **Access.** Both actions need an administrator, a recent step-up (`customer.export`,
  `customer.erase`) and are audited (`sales.customer.export` / `.erase`). The screen asks the
  administrator to type the customer number before erasing.

**6. Search-history retention.**

- **Setting.** `sales_settings.vehicle_search_days` (30–3650; empty = kept) is set in Vendas →
  Definições.
- **Purge.** The retention job (every 6 h) calls `app_sales_retention_purge()`, a SECURITY
  DEFINER function that deletes only `vehicle_searches` rows older than each company's period.
- **Platform hook.** `RetentionService` gained a `moduleJobs` hook, so the platform runs module
  purges without importing modules. Rows deleted are audited with the other purges.
- **Period.** The period itself is the company's decision. The default stays "kept" until the
  owner or DPO chooses.

**7. Dashboard.**

- When Sales is enabled, the admin dashboard adds:
  - sold this month (with IVA) and number of orders;
  - draft orders;
  - credit due (cores plus returns);
  - core deposits still out;
  - vehicle identifications this month;
  - a 6-month bar chart with a table view;
  - the top 5 customers of the year.
- Months follow Europe/Lisbon.

## Consequences

- **No erasure after a credit.** A customer who returned a core or goods cannot be erased until
  invoicing can issue the credit. This is intentional; the error message says what to resolve.
- **Orders survive erasure.** Erased customers keep their order history without personal data,
  so the dashboard and yearly figures stay correct.
- **Returns need WMS permission.** Recording a return also needs the WMS permission
  `wms.returns`; the WMS checks it.
