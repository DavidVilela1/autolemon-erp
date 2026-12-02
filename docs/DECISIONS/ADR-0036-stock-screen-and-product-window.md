# ADR-0036 — One stock/search screen and the product window

Status: Accepted (v0.6.19). Owning module: wms (stock visibility), web. Gate F-02, F-05.
Owner request of 2026-12-02 (release R3 of the WMS article/stock-screen changes).

**Context.** "Stock" (per-article totals and positions) and "Pesquisa" (cross-document search)
were separate screens. The owner asked for one screen: a search box and a table Reference ·
Description · Stock · Availability; clicking an article opens a product window with the article
data, cost and sale price with and without IVA, total quantity expandable per location, weight,
last supplier, quantity in other warehouses, last entry and last exit, and equivalences.

**Decision.**

- **`GET /api/wms/w/:wh/stock/articles`** (`q`, `brand`, `familyId`, `availability`, `limit`)
  reuses the article search of ADR-0034 (`articleSearch`) and adds, per article, the free
  quantity in allocatable locations of this warehouse (the same figure as "Disponível p/ alocar")
  and an availability from the warehouse minimum: **Sem stock** at 0, **Stock baixo** at or below
  the minimum, **Em stock** otherwise (no minimum → only "Sem stock" / "Em stock"). Articles with
  no stock are listed. `availability=COM_STOCK` = low or in stock.
- **`GET /api/wms/w/:wh/stock/articles/:skuId`**: totals by status here, minimum and
  availability, **last entry** (latest RECEIPT, OPENING, TRANSFER_IN or RETURN_RECEIPT here) and
  **last exit** (latest DISPATCH or TRANSFER_OUT here) with date, type and quantity, **totals in
  every warehouse** of the company, and the free quantity here of each stocked equivalent. Article
  data, last supplier and (administrators) prices come from `GET /api/wms/skus/:id` (ADR-0034/35).
- **Other warehouses for staff.** RLS confines staff to their own warehouse. The owner asked
  that the product window show the other warehouses, so migration 0015 adds a narrow
  `SECURITY DEFINER` function `wms_sku_stock_by_warehouse(sku)` that returns only aggregates
  (warehouse code/name, on hand, free available) of one article for the caller's company
  (`app_company()`). No positions, locations, documents or movements of other warehouses are
  exposed; the warehouse endpoints themselves still refuse other warehouses (404).
- **Web.** "Pesquisa" is merged into "Stock": the search box also lists documents, locations and
  boxes ("Outros resultados", from the existing search endpoint). Search runs as you type
  (250 ms pause). The product window is a modal dialog (focus moved in, Escape closes); the
  per-location list is collapsed by default and keeps the Move and quality-status actions of the
  old Stock screen.

**Alternatives.** Admin-only cross-warehouse totals (rejected: the owner wants the counter to see
them). Granting staff RLS visibility of other warehouses (rejected: far wider than totals).

**Consequences.** `GET /stock/summary` stays for reports and the load harness. Styling to the
owner's template is R4.
