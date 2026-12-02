# ADR-0035 — Costs, suppliers and sale prices (markup per article)

Status: Accepted (v0.6.18). Owning module: wms (receiving, article master). Gate F-02, F-04.
Owner requests and answers of 2026-12-02 (release R2 of the WMS article/stock-screen changes).

**Context.** The owner wants, per article: last cost and last supplier (captured at receiving),
a sale price derived from a margin typed by whoever creates the article, prices with and without
IVA 23 % (mainland Portugal only), and cost/price visible to administrators only. No delivery fee,
no average cost yet (a later module), and no purchasing module.

**Decision.**

- **Suppliers**: a simple company list (`suppliers`, name unique ignoring case and spaces);
  created by users with `wms.inbound.manage`. An inbound document may name its supplier.
- **Cost** is a **unit cost in EUR without IVA, per base unit**, on the inbound line
  (`inbound_lines.unit_cost`, 4 decimals). It is set by an **administrator** when creating the
  document or later with `PUT /inbound/:id/costs` (any state but cancelled — invoices often arrive
  after the goods). Staff sending a cost get 403.
- **Last cost / last supplier are derived, not stored**: each receipt stamps
  `inbound_lines.last_received_at`; the last cost is the cost of the most recent receipt line that
  has one, the last supplier the supplier of the most recent receipt line whose document has one.
  A cost added after receipt is therefore picked up automatically, with no second copy to keep in
  sync. Index `inbound_lines_last_receipt`. Within RLS, staff see the last supplier of their own
  warehouse's receipts; administrators see all warehouses.
- **Margin is a markup on cost** (owner's answer): sale price without IVA = last cost × (1 +
  margin/100), **rounded to cents**; with IVA = rounded net × 1.23, rounded to cents (IVA on the
  rounded net, as on an invoice line). No margin, or no cost → no sale price. `skus.margin_pct`
  (0–10 000 %, 2 decimals) is set and seen by administrators only.
- **Admin-only visibility** is enforced in the API: for non-administrators the article responses
  do not contain `marginPct`, `lastCost`, `lastCostWithVat`, `salePrice`, `salePriceWithVat`, and
  inbound lines do not contain `unitCost`. The UI hides the fields too, but the API is the control.
- `VAT_RATE = 0.23` lives in the contracts package; computations run in SQL `numeric` (no
  floating point).

**Alternatives.** Storing last cost/supplier on the article at receipt (rejected: a later cost
entry would need a second update path and could disagree). Entering the cost at scan time
(rejected: receiving staff must not see costs). A company-wide default margin (owner chose "no
margin = no sale price").

**Consequences.** Additive migration 0014; rollback = redeploy v0.6.17. Average cost, delivery
fees, multiple price lists and supplier details (NIF, contacts) belong to later modules.
