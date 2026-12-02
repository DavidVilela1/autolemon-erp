# ADR-0034 — Article model: Brand + Reference, families, minimum stock, equivalences

Status: Accepted (v0.6.17). Owning module: wms (article master). Gate F-02. Owner requests of
2026-12-02 (release R1 of the WMS article/stock-screen changes).

**Context.** Until v0.6.16 an article was identified by a company-unique `code` and carried an
optional brand and manufacturer reference. Automotive parts are identified by the brand's own
reference: the same reference can exist under two brands, and brands print references with
spaces or separators ("0 986 494 123"). The owner asked for: Reference + Brand as the unique pair;
an optional in-house Reference 2; families with user-created sub-families; an optional TecDoc
reference (text only, no catalogue integration); weight; an optional minimum quantity per article
per warehouse ("Stock baixo"); equivalences that include references not in stock and are
transitive; and a search that finds a reference typed in any form. All data at this point is test
data (owner, 2026-12-02).

**Decision.**

- `skus.code` is the **Reference**; `brand` becomes mandatory (`SEM MARCA` for existing rows);
  `manufacturer_ref` is dropped. Uniqueness is `(company, brand_norm, code_norm)` where the stored
  generated columns compare the brand case-insensitively (inner spaces collapsed) and the reference
  by letters and digits only. References may contain single inner spaces (`ArticleRef` contract).
- **Reference 2** (`ref2`) is unique per company when set; **TecDoc reference** and **weight**
  (`numeric(10,3)` kg) are optional.
- **Families**: `sku_families` with `parent_id`; two levels enforced by a trigger
  (`family_depth`); names unique per level ignoring case; a family with sub-families or articles
  cannot be removed. Filtering by a family includes its sub-families.
- **Minimum stock**: `sku_min_stock (sku, warehouse, min_qty)`, warehouse-scoped RLS; staff may
  set it only for their own warehouse. The stock screen (R3) shows "Sem stock" at 0, "Stock
  baixo" at or below the minimum, "Em stock" otherwise.
- **Equivalences** are between **brand references**, not rows: `sku_equivalences` holds
  `(group, brand, reference)` members; an article belongs to the group holding its own pair, so
  references not in stock are first-class and an article created later joins automatically.
  Linking merges the two groups (transitivity); edits are serialised per company with a
  transaction advisory lock. Removing a member leaves the rest of the group linked; a group left
  with one member is deleted.
- **Search** (`GET /api/wms/skus?q&brand&familyId`) matches the reference, Reference 2, TecDoc
  reference and equivalent references by their normalised form (substring), the exact barcode, or
  the description; exact and prefix reference matches first.
- **Scanning** a reference (receiving, picking, packing) compares normalised forms. Resolving an
  unplanned scan: barcode, then Reference 2, then the reference only if a single brand has it —
  otherwise "not found" rather than guessing the brand. Scan payloads may contain inner spaces.

**Alternatives.** Keeping a company-unique code with brand as an attribute (rejected: the owner's
identity is the brand's reference). Pairwise equivalence rows with graph traversal at query time
(rejected: groups give transitivity with one join and make merges explicit). Trigram indexes for
substring search (deferred: `shortcut:` comment in `sku.service.ts`; add `pg_trgm` past ~50k
articles).

**Consequences.** Labels and selects show `Reference · Brand · Description`. Migration 0013
drops a column: rollback is restoring the pre-upgrade backup. Prices, costs and suppliers are
release R2; the merged stock screen and product window are R3.
