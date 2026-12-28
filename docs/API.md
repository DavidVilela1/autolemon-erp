# API — AutoLemon ERP v0.6.31

Owning module: platform/http. The machine-readable spec is **generated from the code**:
`docs/api/openapi.json` (OpenAPI 3.1, 89 operations). Regenerate with
`pnpm --filter @autolemon/api openapi`; `pnpm api:check` fails when the committed spec drifts.

## Conventions

| Concern     | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transport   | Same-origin `/api/*` behind the web origin (Vite proxy in dev, reverse proxy in prod)                                                                                                                                                                                                                                                                                                                                                                                                                |
| Auth        | Opaque session cookie `__Host-al_sid` (HttpOnly, Secure, SameSite=Strict)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| CSRF        | Every non-GET: `X-Requested-With: autolemon`, matching `Origin`, `X-CSRF-Token` (from login/verify/session responses)                                                                                                                                                                                                                                                                                                                                                                                |
| Idempotency | Every mutating `/api/wms/*` call: `Idempotency-Key` (8–80 `[A-Za-z0-9_-]`). Same key + same payload ⇒ stored result with `replayed: true`; different payload ⇒ 409 `IDEMPOTENCY_KEY_REUSED`                                                                                                                                                                                                                                                                                                          |
| Validation  | Strict Zod schemas; unknown fields ⇒ 400 `VALIDATION_FAILED` with `details[{path,message}]` (values never echoed)                                                                                                                                                                                                                                                                                                                                                                                    |
| Quantities  | JSON number or decimal string, ≤ 3 decimals, returned as decimal strings (`"12.000"`)                                                                                                                                                                                                                                                                                                                                                                                                                |
| IDs         | lower-case UUIDs; invalid ⇒ 400; out of scope ⇒ 404 (indistinguishable from missing)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Errors      | `{ "error": { "code", "message", "details?" }, "requestId" }` — no stack traces                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Step-up     | 403 `STEP_UP_REQUIRED` with `error.action`; call `POST /api/auth/step-up` then retry                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Time limits | 503 `QUERY_TIMEOUT` when a statement exceeds `DB_STATEMENT_TIMEOUT_MS` (retry later or narrow the filter); 503 `BUSY_RETRY` when concurrent work on the same stock kept conflicting after the automatic retries (the request had no effect; repeat it). `GET …/stock/reconciliation` is routine (balances vs. ledger totals, fast); `?full=true` also sums the whole ledger (60 s budget; 409 `RECONCILIATION_RUNNING` while another deep run for the same warehouse is in progress) — ADR-0031/0032 |

## Endpoint groups (see OpenAPI for schemas)

| Group            | Paths                                                                                                                                                                                                                                                                                                                                                                       | Permission (service-enforced)                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Auth             | `POST /api/auth/login`, `/mfa/verify`, `/mfa/passkey/options`, `/mfa/passkey/verify`, `/step-up`, `/step-up/passkey/options`, `/step-up/passkey`, `/logout`, `/enrollment/start`, `/enrollment/confirm`, `/password/reset`; `GET /api/auth/session`                                                                                                                         | public / session                                                                             |
| Account          | `GET /api/auth/passkeys`, `POST /passkeys/register/options`, `/passkeys/register`, `/passkeys/{id}/revoke`, `/password/change`, `GET /sessions`, `POST /sessions/{id}/revoke`, `/sessions/revoke-others`, `/recovery-codes/regenerate`                                                                                                                                      | own account only (+step-up for passkeys and recovery codes)                                  |
| Admin            | `GET /api/admin/dashboard` (ADR-0037), `/api/admin/warehouses`, `/api/admin/users[...]`, `/api/admin/keys/rotate`, `/api/admin/audit[/verify]`, `/api/session/warehouse`                                                                                                                                                                                                    | admin.users, admin.security (+step-up), pii.read (+step-up), admin.audit.read                |
| System           | `GET /api/health` (public), `GET /api/system/modules`                                                                                                                                                                                                                                                                                                                       | session                                                                                      |
| Articles         | `GET/POST /api/wms/skus` (`q`, `brand`, `familyId`), `GET/PUT /api/wms/skus/:id`, `PUT /api/wms/skus/:id/min-stock`, `POST /api/wms/skus/:id/equivalences`, `POST /api/wms/skus/:id/equivalences/:eq/remove`, `POST /api/wms/skus/import` (text/csv), `GET /api/wms/brands`, `GET/POST /api/wms/families`, `PUT /api/wms/families/:id`, `POST /api/wms/families/:id/remove` | wms.view (reads) / wms.sku.manage (writes)                                                   |
| Suppliers, costs | `GET/POST /api/wms/suppliers`; `PUT /api/wms/w/:wh/inbound/:id/costs` (administrators; supplier + unit costs). Article responses carry `lastSupplier` for all and `marginPct`, `lastCost`, `lastCostWithVat`, `salePrice`, `salePriceWithVat` for administrators only                                                                                                       | wms.view / wms.inbound.manage / ADMIN                                                        |
| Stock screen     | `GET /api/wms/w/:wh/stock/articles` (`q`, `brand`, `familyId`, `availability` = SEM_STOCK / STOCK_BAIXO / EM_STOCK / COM_STOCK), `GET /api/wms/w/:wh/stock/articles/:skuId` (totals here, last entry/exit, all warehouses' totals, equivalents' free stock)                                                                                                                 | wms.view                                                                                     |
| Topology         | `/api/wms/w/{wh}/nodes`, `/nodes/{nodeId}` (rename/deactivate), `/containers`, `/containers/{id}/move`, `/containers/{id}/close`, `/containers/{id}/history`                                                                                                                                                                                                                | wms.view / wms.topology.manage / wms.putaway                                                 |
| Search           | `/api/wms/w/{wh}/search?q=` (2–64 chars; documents, SKUs, locations, containers)                                                                                                                                                                                                                                                                                            | wms.view                                                                                     |
| Stock            | `/stock`, `/stock/summary`, `/stock/reconciliation`, `/stock/opening`, `/stock/move`, `/stock/status`, `/stock/adjust`, `/transactions/{id}/reverse`                                                                                                                                                                                                                        | wms.view / wms.report / wms.adjust (+step-up for adjust, reversal and release) / wms.putaway |
| Inbound          | `/inbound`, `/inbound/{id}`, `/lines`, `/release`, `/cancel`, `/receive`, `/close`; `/putaway`, `/putaway/{id}/suggestions`, `/complete`                                                                                                                                                                                                                                    | wms.inbound.manage / wms.receive / wms.putaway                                               |
| Outbound         | `/outbound`, `/{id}`, `/lines`, `/allocate`, `/pick`, `/unpick`, `/packages`, `/pack`, `/unpack`, `/dispatch`, `/close`, `/cancel`, `/dispatch-note`                                                                                                                                                                                                                        | wms.outbound.manage / wms.pick / wms.pack / wms.dispatch                                     |
| Transfers        | `/api/wms/transfers`, `/{id}`, `/{id}/dispatch`, `/{id}/cancel` (source), `/{id}/receive` (optional `lot`), `/{id}/close` (destination)                                                                                                                                                                                                                                     | wms.transfer.dispatch (source) / wms.transfer.receive (destination)                          |
| Returns          | `/returns`, `/returns/{id}/disposition`                                                                                                                                                                                                                                                                                                                                     | wms.returns                                                                                  |
| Counts           | `/counts`, `/{id}`, `/lines/{lineId}/count`, `/found`, `/submit`, `/lines/{lineId}/recount`, `/approve`, `/cancel`                                                                                                                                                                                                                                                          | wms.count / wms.count.approve (+step-up, different user)                                     |
| Replenishment    | `/replenishment/rules`, `/suggestions`, `/execute`                                                                                                                                                                                                                                                                                                                          | wms.replenish                                                                                |
| Reports          | `/reports/ledger`, `/reports/discrepancies`, `/reports/stock`, `/reports/stock.csv`, `/reports/ledger.csv?from=&to=&type=&skuId=` (≤ 366 days), `/api/wms/reports/in-transit`                                                                                                                                                                                               | wms.report / wms.export (+step-up, audited)                                                  |

## Sample: receive by scan

```http
POST /api/wms/w/0b9c…/inbound/5f1e…/receive
Cookie: __Host-al_sid=…
Origin: https://erp.example.internal
X-Requested-With: autolemon
X-CSRF-Token: …
Idempotency-Key: example-receive-0001
Content-Type: application/json

{ "stagingNodeId": "9a1c…", "lines": [ { "barcode": "5601234567890", "qty": 20 } ] }
```

```json
{ "txnId": "c0f2…", "putawayTaskIds": ["e81a…"] }
```

## Sample: allocate (reservation)

`POST /api/wms/w/{wh}/outbound/{id}/allocate` → `{"id":"…","lines":[{"lineId":"…","allocated":"12","missing":"0"}]}`

## Integration contracts for future modules

Use the WMS application services (in-process) and subscribe to `domain_outbox` events
(`event_type`, `event_version`, `payload`). Event types are listed in
`platform/modules/registry.ts`. Never write WMS tables directly (`docs/EXTENDING_AUTOLEMON.md`).

## Lots and serials (v0.6.2)

- Receipt-like bodies (`/inbound/{id}/receive` lines, `/stock/opening` lines, `/returns` lines,
  `/counts/{id}/found`) accept `lot` (≤ 40 chars) and `expiresOn` (`YYYY-MM-DD`, requires a lot).
  LOT/SERIAL SKUs without a lot → `400`; conflicting expiry → `409 LOT_EXPIRY_MISMATCH`.
- `/outbound` and `/outbound/{id}/lines` lines accept `lot` (must exist for the SKU, else `404`).
- Serial SKUs: `409 SERIAL_QTY` (more than 1 unit per serial), `409 SERIAL_DUPLICATE` (already on
  hand or in transit).
- `GET /stock` rows include `expiresOn` and `expired`; outbound `pickList` rows include `lot`.

## Transfer reservations and expiry report (v0.6.3)

- `POST /api/wms/w/{wh}/transfers/{id}/allocate` (source warehouse, `wms.transfer.dispatch`,
  `Idempotency-Key`) reserves open quantity per line (FEFO; expired lots excluded). Response
  `{ id, lines: [{ lineId, reserved, missing }] }`; shortages are reported, not refused.
- `GET /transfers/{id}` lines include `qtyReserved`; the source also gets `pickList` (reserved
  positions with path, container, lot and quantity). Dispatch consumes reservations first;
  cancel releases them. Destination close while the source holds reservations →
  `409 TRANSFER_RESERVED`.
- `GET /api/wms/w/{wh}/reports/expiry?days=30` (`wms.report`, `days` 0–365) lists positions
  whose lot expires within the window, including expired ones (`expired: true`), ordered by
  expiry; at most 2000 rows.

## Security monitoring (v0.6.4, ADR-0026) — administrators only

- `GET /api/admin/security/overview?windowMinutes=60` (`admin.audit.read`; 5–10 080) →
  `{ windowMinutes, counters: { loginFailure, mfaFailure, accessDenied, recoveryCodeUsed, mfaReset,
passwordChange, passkeyChange, piiRead, export, keyRotation, privilegeChange, loginSuccess },
openAlerts: { CRITICAL, HIGH, MEDIUM, LOW }, auditChain: { verifiedSeq, verifiedAt, result,
brokenAtSeq } | null, outbox: { pending, oldestPendingAt }, monitor: { intervalSeconds,
channels, rules } }`. Never returns the webhook URL or secret.
- `GET /api/admin/security/alerts?status=OPEN|ACKNOWLEDGED|ALL&limit=100` (`admin.audit.read`).
  Only the caller's company; system alerts are not listed.
- `POST /api/admin/security/alerts/{id}/ack` body `{ "note"?: string ≤ 300 }` (`admin.security`
  - step-up `security.alert.ack`). Errors: `403 STEP_UP_REQUIRED`, `404` (unknown or other
    company), `409 ALERT_ALREADY_ACKNOWLEDGED`.
- Webhook payload (optional): `POST` JSON `{ type: "autolemon.security_alert", version: 1, alert:
{ id, rule, severity, companyId, occurrences, windowMinutes, firstSeenAt, details } }` with
  headers `X-AutoLemon-Timestamp` and `X-AutoLemon-Signature: v1=<hex HMAC-SHA256(secret,
timestamp + "." + body)>`. Receivers verify the signature, reject timestamps older than 5 min
  and de-duplicate on `alert.id`.

## Session controls (v0.6.6, ADR-0028)

- `POST /api/admin/users/{id}/sessions/revoke` → `{ userId, revoked }`; `POST
/api/admin/sessions/revoke-all` → `{ revoked }`. Both `admin.security` + step-up
  `users.sessions.revoke`; the caller's current session is kept; audited
  (`admin.user.sessions_revoked`, `admin.sessions.revoke_all`). Errors: `403 STEP_UP_REQUIRED`,
  `404` (user of another company).
- `POST /api/auth/sessions/{id}/revoke` (another own session) and `POST
/api/auth/sessions/revoke-others` now require step-up `account.sessions.revoke` (`403
STEP_UP_REQUIRED`); revoking the current session needs none.
- Every API request with `Sec-Fetch-Site: cross-site` → `403` (reads included).
- `POST /api/auth/logout` adds `Clear-Site-Data: "cache", "storage"`.
- Recovery codes are now `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX` (120 bits); the 4-group format is still
  accepted for codes issued before v0.6.6.

## Recovery proofing and control-bypass signals (v0.6.7, ADR-0029)

- `POST /api/admin/users/{id}/mfa-reset` and `POST /api/admin/users/{id}/password-reset` now
  **require** a body `{ "method": "IN_PERSON" | "VIDEO_CALL" | "KNOWN_PHONE_CALLBACK" |
"MANAGER_CONFIRMATION", "reference": "5–120 characters, no personal data" }`. Errors: `400`
  (missing/invalid), `409 SELF_RECOVERY_FORBIDDEN` (own account), `403 STEP_UP_REQUIRED`, `404`.
- Responses 400/413/415/429 are recorded as audit actions `security.input_rejected` /
  `security.rate_limited` (first per source and 5-minute window + summary); nothing changes for
  clients.

## Administrator dashboard (v0.6.25, ADR-0037) — administrators only

- `GET /api/admin/dashboard` → `{ generatedAt, modules[], wms, system }`. Staff get `403` whatever
  their permissions (`dashboard_admin_only`, audited as a denial).
- `wms.warehouses[]`: `id, code, name, active, articles, units, reserved, blocked, value` (stock
  on hand × last known unit cost, 2 decimals), `withoutCost, low` (free stock > 0 and ≤ minimum),
  `out` (minimum set, no free stock), `inbound, putaway, outbound, incomingTransfers, returns,
countsToApprove` (open work). `wms.flow[]` (14 Europe/Lisbon days): `day, unitsIn` (RECEIPT +
  RETURN_RECEIPT), `unitsOut` (DISPATCH), `movements`. `wms.throughput`: `receiptsClosed,
ordersDispatched, avgOrderHours` (last 30 days). `wms.catalogue`: `articles, withoutCost,
withoutMargin, suppliers, families`.
- `system.api` (Node, uptime, memory), `system.http` (last 30 minutes of THIS API process:
  `requests, perMinute, clientErrors, serverErrors, p50Ms, p95Ms, p99Ms, eventLoopP99Ms,
series[]`), `system.database` (`pingMs, version, sizeMb, connections, cacheHitPct, pool`),
  `system.users` (`active, admins, invited, disabled, withoutMfa, sessions`), `system.security`
  (24 h: `loginSuccess, loginFailure, accessDenied, openAlerts, auditChain, outbox`).

## Sales (v0.6.26–v0.6.29, ADR-0038, ADR-0039, ADR-0041) — module `sales`, no invoicing

Routes exist only with `ENABLED_MODULES` containing `sales` (default `wms,sales`). No
Idempotency-Key header: confirm/cancel derive their WMS keys from the order.

- `GET /api/sales/customers?q=&salespersonId=&includeInactive=&limit=` (`sales.view`; `q`
  matches name, number, NIF or city) → `[{ id, number, kind, name, taxId, country, region, city,
active, invoiceType, paymentDays, priceTableId, priceTable, discountPct, salespersonId,
salesperson }]`.
- `GET /api/sales/customers/{id}` → the above plus `note, creditLimit, createdAt`, decrypted
  `contact { phone, email, address }`, `priceTable { id, name, discountPct }`, `salesperson { id,
name }`, `lastVisit { visitedOn, note, by }`, `lastPurchase { number, at, total }`,
  `lastPayment: null` (until invoicing), `spentThisYear`, `spentByYear[{ year, total, orders }]`
  (confirmed orders with IVA, all warehouses, Europe/Lisbon calendar years).
- `POST /api/sales/customers` / `PUT /api/sales/customers/{id}` (`sales.manage`): `{ kind:
BUSINESS|PRIVATE, name, taxId?, contact?, country? (ISO, default PT), region?, city?,
priceTableId?, salespersonId?, creditLimit?, invoiceType? FATURA|FATURA_RECIBO (default),
paymentDays? (FATURA only, default 30), note?, active? (PUT) }`; `null` clears a field on PUT.
  `taxId`: NIF with a valid check digit (a leading `PT` is dropped) or an EU VAT number with its
  prefix; `409` when another customer has it. Salesperson: a non-disabled admin or `sales.view`
  holder (`400` otherwise); price table: active (`409` otherwise).
- `GET|POST /api/sales/customers/{id}/visits` (`sales.view` / `sales.manage`): `{ visitedOn
(YYYY-MM-DD, not in the future), note }`.
- `GET /api/sales/price-tables` (`sales.view`) → `[{ id, name, discountPct, active, customers }]`;
  `POST /api/sales/price-tables` `{ name, discountPct }` and `PUT …/{id}` `{ name?, discountPct?,
active? }` — **administrators only**; `409` for a duplicate name.
- `GET /api/sales/salespeople` (`sales.view`) → `[{ id, name }]`.
- `GET /api/sales/w/{wh}/articles?q=` (`sales.view` + `wms.view`) → articles with `available`
  (free stock here), `salePrice` and `salePriceWithVat` (null when the article has no price).
- `GET /api/sales/w/{wh}/orders?status=&customerId=&q=` → orders with `lines, net, vat, total`
  and `fulfilment` (WMS status, needs `wms.view`). `GET …/orders/{id}` → header, customer, lines
  (`unitPrice, discountPct, vatPct, net, vat, total`), totals and `fulfilment { number, status,
lines[qtyRequested, qtyAllocated, qtyPicked, qtyDispatched, qtyShort] }`.
- `POST …/orders` `{ customerId, lines[{ skuId, qty, unitPrice?, discountPct? }], note? }` →
  DRAFT (`400` for an article without a price and no `unitPrice`; `409 CUSTOMER_INACTIVE`).
  `discountPct` defaults to the customer's active price table (0 without one). `PUT
…/orders/{id}/lines` replaces the lines of a DRAFT (`409 INVALID_STATE` otherwise).
- `POST …/orders/{id}/confirm` → creates and allocates the WMS outbound request; returns
  `{ outboundId, outboundNumber, lines[{ allocated, missing }] }`. Needs `wms.outbound.manage`
  (`403` otherwise). `POST …/orders/{id}/cancel` → also cancels the WMS request (`409` once
  picked).

## Parts search, vehicles and cores (v0.6.29, ADR-0041)

WMS article master (`wms.view` to read, `wms.sku.manage` to write):

- `POST /api/wms/skus/{id}/equivalences` now takes `kind: OEM|AFTERMARKET` (default
  AFTERMARKET); `GET /api/wms/skus/{id}` returns `equivalences[].kind`, `supersessions[{ id,
brand, reference, kind, note }]` and `attributes[{ id, name, unit, dataType, source, numValue,
textValue }]`.
- `POST /api/wms/skus/{id}/supersessions` `{ brand, reference, kind: SUPERSEDED|OBSOLETE, note?
}` (`409` duplicate or the article's own reference); `POST …/supersessions/{sid}/remove`.
- `GET /api/wms/cross-reference?ref=` → `{ ref, articles[], supersessions[{ oldBrand,
oldReference, kind, note, current, via[] }], replaces[], equivalents[{ brand, reference, kind,
skuId, description }] }` (OEM first).
- `GET /api/wms/attributes?familyId=&includeInactive=`; `POST /api/wms/attributes` `{ name, unit?,
dataType: NUMBER|TEXT, familyId? }`; `PUT /api/wms/attributes/{id}` `{ name?, unit?, active? }`;
  `PUT /api/wms/skus/{id}/attributes` `{ values[{ attributeId, value | null }] }` (`404` when the
  attribute does not apply to the article's family; `400` for a non-number).
- Article searches (`/api/wms/skus`, `/api/wms/w/{wh}/stock/articles`,
  `/api/sales/w/{wh}/articles`) accept up to five repeated `attr` filters: `<attributeId>:<min>:<max>`
  (bounds optional, decimal comma allowed) or `<attributeId>=<text>`; `q` also matches replaced
  references. `/api/sales/w/{wh}/articles` now needs `q`, `familyId` or `attr`.

Sales (`sales.view` to read, `sales.manage` to write unless noted):

- `POST /api/sales/vehicles/identify` `{ query (plate or VIN), customerId? }` → `{ searchId,
queryType, query, outcome FOUND|NOT_FOUND, vehicle, decoded { wmi, make, modelYear,
checkDigitOk }, provider, providerError }`; every call is recorded. `400` when the text is
  neither a Portuguese plate nor a VIN.
- `POST /api/sales/vehicles` `{ plate?, vin?, make, model?, version?, year?, engineCode?,
engineCc?, powerKw?, fuel?, searchId? }` (one of plate/VIN required; `409` duplicate);
  `GET|PUT /api/sales/vehicles/{id}`.
- `GET /api/sales/vehicle-searches?customerId=&limit=` → `[{ createdAt, userName, customerNumber,
customerName, queryType, query, outcome, make, model, year, plate, vin }]`.
- `GET /api/sales/settings` → `{ coreSupplierReturns, corePartialCredit, updatedAt, updatedBy }`;
  `PUT` (administrators; audited) — applies to deposits opened afterwards.
- `GET /api/sales/core-values`; `PUT /api/sales/core-values/{skuId}` `{ value | null }`
  (administrators).
- Orders: lines carry `coreUnitValue` and `core`; totals `net, core, vat, total` (IVA on net +
  core). Confirm opens the core deposits; cancel cancels them (`409 CORES_RETURNED` once any came
  back).
- `GET /api/sales/w/{wh}/cores?status=OPEN|CLOSED|CANCELLED|ALL&customerId=` → deposits with
  `returns[]`; `POST …/cores/{id}/returns` `{ qty, result: ACCEPTED|PARTIAL|REJECTED, credit?
(PARTIAL only), note? }` (`409 CORE_POLICY` when the deposit was sold without option 3).
- `POST /api/sales/w/{wh}/core-returns/{id}/supplier` `{ supplierId, qty, expectedCredit }` (needs
  option 2 on the deposit; not for REJECTED); `GET …/core-supplier-returns`; `POST
…/core-supplier-returns/{id}/credited` `{ amount }`.
- `GET /api/sales/customers/{id}` adds `cores { pendingQty, pendingValue, creditDue }`.
- `GET /api/admin/integrations` (administrators) → TecDoc and vehicle data, `status: NO_CONNECTOR`.

## Sales after the sale (v0.6.31, ADR-0042)

- `POST /api/sales/w/{wh}/orders` takes `vehicleId?`; orders return `vehicle` (detail) and
  `plate` (list); `q` also matches the plate (with or without dashes).
- `POST /api/sales/w/{wh}/orders/{id}/returns` `{ inspectionNodeId, lines[{ lineNo, qty }], note? }`
  → `{ id, number (DVC-…), wmsReturnNumber, creditDue }`; `400` above what was ordered or dispatched
  minus earlier returns; `409` for an order that is not confirmed. Also needs `wms.returns`.
  `GET …/orders/{id}/returns` → returns with lines and the WMS return status.
- `GET /api/sales/customers/{id}` adds `returnsCreditDue` and `erasedAt`.
- `GET /api/sales/customers/{id}/export` → JSON with the record, visits, orders, vehicle searches,
  cores and returns; `POST /api/sales/customers/{id}/erase` → `{ erased, visits, searches }`.
  Both: administrators, step-up (`customer.export` / `customer.erase`), audited; erase `409
CUSTOMER_HAS_OPEN_ITEMS` while cores, credit or drafts are open, `409 ALREADY_ERASED`.
- `PUT /api/sales/settings` takes `vehicleSearchDays` (30–3650, `null` = kept, omitted = unchanged).
- `GET /api/admin/dashboard` adds `sales { thisMonth, drafts, byMonth[6], topCustomers[5], credit,
vehicleSearchesThisMonth }` when Sales is enabled (else `null`).
