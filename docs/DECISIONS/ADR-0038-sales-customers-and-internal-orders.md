# ADR-0038 — Sales, first slice: customers and internal orders (no invoicing)

Status: Accepted (v0.6.26). Owning module: sales (new), wms (outbound requests, prices), web.
Owner request of 2026-12-14: "lets do Sales but do not implement invoicing yet. it will
definitely be built by us"; then "keep developing the sales module". The owner did not answer
which customers or documents come first, so this slice takes the common core of an auto-parts
seller (garages, counter customers, other shops) and leaves the rest open.

**Context — Portuguese law.** Invoices must come from AT-certified software (ATCUD, QR code,
SAF-T). Quotes, pro-formas and order notes that are **handed to a customer** are also fiscally
relevant ("documentos de conferência", SAF-T WorkingDocuments) and, for a business obliged to use
certified software, must be issued by it too (Decreto-Lei 28/2019; Portaria 363/2010; OCC
opinions). AutoLemon is not certified. So this slice creates no customer-facing document. This is
an engineering reading of public sources, not legal advice: the owner should confirm it with the
company's certified accountant before quotes or order notes are printed or sent from AutoLemon.

**Decision.**

- **Module `sales`**: installed, optional, requires `wms`; enabled with `ENABLED_MODULES=wms,sales`
  (new default). With `ENABLED_MODULES=wms` its routes do not exist and the WMS runs alone (the
  acceptance suite, gate F-13, runs that way). Permissions `sales.view` and `sales.manage`.
- **Customers** (company-wide, migration 0016): number `CLI-GERAL-000001…`, business/private,
  name, tax id (Portuguese NIF with check digit, or EU VAT number with its country prefix; unique
  per company), usual discount %, note, active flag. Phone, e-mail and address are one encrypted
  value (`FieldCrypto`, field `customers.contact`, in key rotation); the NIF stays in clear because
  it is the search key at the counter.
- **Internal sales orders** (per warehouse, RLS like WMS documents): number `ENC-<WH>-000001`,
  customer, lines (article, quantity, unit price without IVA, discount %, IVA 23 %), states
  DRAFT → CONFIRMED / CANCELLED. Line price defaults to the article's sale price (last cost ×
  (1 + margin)); an article without one needs a typed price. Discount defaults to the customer's.
  Amounts: net per line rounded to cents, IVA per line rounded to cents.
- **WMS integration only through WMS services**:
  - Confirm creates a WMS outbound request (reference = order number, recipient = customer name,
    NIF, phone, address — encrypted by the WMS) and allocates it. Idempotency keys are derived
    from the order id and its revision (bumped on every line change), so a retried or concurrent
    confirm reuses the same request (tested).
  - Cancel cancels that request (the WMS refuses once units are picked).
  - Prices: `SkuService.salePrices` returns only computed sale prices, company-wide, after Sales
    has authorised the caller — no costs or margins.
  - Free stock: `StockService.articles`.
    The WMS still checks its own permissions: viewing stock and progress needs `wms.view`;
    confirming or cancelling needs `wms.outbound.manage` in that warehouse.
- **Prices for staff.** ADR-0035 shows cost, margin and price to administrators only. Selling
  needs the price, so people with `sales.view` see sale prices in Sales (article lookup and order
  lines) — never costs or margins. The owner should confirm this exception.
- **Web.** A Vendas layout (Encomendas, Clientes); administrators reach it from the home menu,
  staff with both modules switch with "Armazém | Vendas" in the sidebar. Orders say "Documento
  interno" on screen and have no print view.

**Alternatives.** Printable quotes now (rejected: certified-software rule above). Sales writing
WMS tables directly (rejected: module boundary). A separate price list per customer (not asked;
the usual discount covers the common case).

**Consequences.** Next slices, after the owner's answers: customer-facing documents only together
with the certified invoicing module; quotes as internal drafts if useful; delivery from another
warehouse; returns linked to orders. The order list shows the WMS status only for the 200 newest
WMS requests of the warehouse (`shortcut:` in `sales.service.ts`).
