# ADR-0041 — Parts search: vehicle identification, cross-references, attributes and cores

Status: Accepted (v0.6.29, 2026-12-28). Owning module: sales, wms (article master), platform
(integrations registry), web. Extends ADR-0035 (article model) and ADR-0038/0039 (Sales).

Owner request of 2026-12-28 (paraphrased):

- **Identification form.** A plate or a VIN should lead to the exact make, model, year, engine
  and VIN. It should be linked to the Portuguese national databases and be ready for TecDoc.
- **Search history.** Every search in the form is kept, with the user's name and the
  customer's ID.
- **Cross-references.** An OEM reference should lead at once to every equivalent aftermarket
  part, and also to obsolete and replaced references.
- **Technical filters.** The search can be filtered by measurements such as height, width and
  amperage.
- **Cores.** Full control of cores (cascos), reconstructions and the credit for them.

Owner answers:

- **Plate data.** "Build now, provider later".
- **Cores.** All three options are built. Option 1 is the default. Each company can switch
  options at any time. A change affects only future cores, never those in process.
- **Attributes.** Both manual and TecDoc, at each company's choice. The software is prepared for
  "automatic" integration: subscribe, pay AutoLemon, one click. The commercial design comes
  later.

## Decision

**1. Vehicle identification (Sales).**

- **No national database to link to.** Research of 2026-12-28 found that IMT has no open plate
  service. Plate data is sold by commercial providers under contract.
- **Provider interface, none connected.** `VehicleLookupProvider` (`lookup({plate|vin})`) is the
  plug-in point. No provider is configured, and there is never a fake one. A search looks in
  `vehicles` (saved per company). If a provider is ever connected, an unknown vehicle is fetched
  from it, saved with source `PROVIDER` and `provider_ref` (e.g. TecDoc KType), and found locally
  next time. A provider failure gives `NOT_FOUND` and a flag; the counter is never blocked.
- **Typed-in vehicles.** An unknown vehicle is typed in once. The form is pre-filled from an
  offline VIN decode:
  - maker from the WMI;
  - model-year code, shown as indicative because EU makers need not encode it;
  - check digit, which only North American VINs must carry.
- **Inputs accepted.** The four Portuguese plate formats (AA-00-00, 00-00-AA, 00-AA-00, AA-00-AA)
  and ISO 3779 VINs.
- **Search history.** `vehicle_searches` records the user, the customer (optional), the type and
  text of the search, the outcome (FOUND, NOT_FOUND, ADDED) and the vehicle. A NOT_FOUND search
  becomes ADDED when the same user types the vehicle in.
- **Personal data (RGPD).** A plate or VIN tied to a customer identifies a person. Both are
  stored in clear because they are the search key. They are company-isolated by RLS and need
  `sales.view`. How long the search history is kept is an **open owner decision**; no purge
  runs yet.

**2. Cross-references (WMS article master, used by Sales).**

- `sku_equivalences.kind` marks each member of an equivalence group as OEM or AFTERMARKET.
- `sku_supersessions` holds old references that lead to a current article: SUPERSEDED (replaced
  by it) or OBSOLETE (withdrawn, this article is the alternative). The table also allows an
  obsolete reference with no alternative, for a future import; the screen always links one.
- `GET /api/wms/cross-reference?ref=` takes any reference, with no brand needed, and returns:
  - the catalogue articles with that reference;
  - the supersessions, followed through chains (up to 10 steps, loop-safe) to the current
    article;
  - the old references the article replaced;
  - every equivalent, OEM first, from the groups of the reference and of the current article.
- The article search also matches replaced references, so the Sales article picker and the
  parts search find the current article from an old number.
- Managing references needs `wms.sku.manage`; reading needs `wms.view`.

**3. Technical attributes (WMS).**

- `sku_attributes` holds definitions: name, unit, NUMBER or TEXT, for one family (which also
  covers its sub-families) or for all articles. `source` is MANUAL or TECDOC, and `external_ref`
  holds the TecDoc criteria id.
- `sku_attribute_values` holds one value per article and attribute. A decimal comma is accepted.
- The article search takes up to five filters as repeated `attr` parameters: a number range
  `<id>:<min>:<max>` (either bound may be empty) or a text value `<id>=<text>`.

**4. Integrations (platform).**

- `platform/integrations/registry.ts` lists TecDoc and vehicle data: what each will supply, and
  `connector: false`.
- `GET /api/admin/integrations` and the screen Vendas → Definições show them as "Sem conector
  nesta versão". The Ativar button is disabled.
- Subscription, billing and one-click activation are deliberately not designed yet, as the owner
  asked. Credentials will come from the secrets store, never from code or archives.

**5. Cores (Sales).**

- **Core values.** An administrator sets a core value (`core_values`, EUR without IVA) on an
  article. A sales order line copies it into `core_unit_value`.
- **Order totals.** Totals gain `core` = qty × value. IVA is charged on goods plus deposit; see
  Consequences.
- **Deposits.** Confirming an order opens one `core_deposits` row per line with a core, in the
  same transaction that marks the order confirmed. Each row copies the company's options in
  force at that moment (`supplier_returns`, `partial_credit`).
- **Option 1 (always on).** Each core returned and ACCEPTED adds its full value to `credit_due`.
- **Option 2 (`core_supplier_returns`).** Accepted or partial cores can be sent to a WMS supplier
  (reconstructor) with an expected credit, then marked CREDITED with the amount received.
- **Option 3 (`core_partial_credit`).** At inspection a core can be PARTIAL (credit greater than
  0 and less than full) or REJECTED (no credit).
- **Changing options.** Options are kept in `sales_settings` (administrators; audited
  `sales.settings.update`). Because each deposit keeps its own copy, a change never alters cores
  in process. This is enforced in the service and tested.
- **Cancelling.** Cancelling an order cancels its open deposits. It is refused once any core of
  the order has come back.
- **Customer record.** It shows cores still out (quantity and deposit) and credit due.

## Not done / limits

- **No credit notes.** `credit_due` is an internal ledger ("crédito por emitir"). Issuing it
  needs the certified invoicing module.
- **No physical core stock.** Returned cores are not received into WMS stock in this release.
- **No vehicle → parts link.** Parts for an identified vehicle need TecDoc linkage (KType); not
  available without a licence.
- **No imports.** There is no bulk import of cross-references or attribute values yet.

## Alternatives

- **A fake or demo plate provider.** Rejected: it would show invented data as if real.
- **Scraping public sites.** Rejected: terms of use and RGPD.
- **Storing core options only on the company.** Rejected: changing them would silently change
  cores in process, which the owner ruled out.
- **Attributes in the existing `skus.attributes` jsonb.** Rejected: no units, no per-family
  definitions, and range filters would need a jsonb cast per row.

## Consequences

- **VAT on deposits.** Whether IVA applies to the core deposit (as modelled) must be confirmed
  with the company's accountant before invoicing.
- **Yearly spend.** "Spent this year" on the customer record includes deposits, because it is
  the order total.
- **Personal data.** The search history is personal data. It needs a retention period, and the
  privacy notice must mention it.
