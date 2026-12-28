# ADR-0040 — Governance v0.7: multi-module development, production release still gated

Status: Accepted (v0.6.28, 2026-12-15). Owning module: release management. Amends ADR-0021.

**Context.** The product owner's Reusable Continuation Prompt v0.6 and WMS Production Readiness
Gate v0.6 allowed no other ERP module until the WMS passed its production gate. On 2026-12-02 the
owner decided: "WMS code-complete; development of other modules may proceed; environment
verification and independent review deferred until the full system is usable; no production
release until the gate passes." Sales was then authorized on 2026-12-14, without invoicing. The
v0.6 documents contradicted that decision.

**Decision.** The owner's governing documents are now kept in the repository, in
`docs/governance/`:

- `AutoLemon_ERP_Reusable_Continuation_Prompt_v0.7.md`:
  - work only on modules the owner authorized (recorded in ADRs), with a module status table;
  - the WMS stays autonomous (`ENABLED_MODULES=wms`, gate F-13);
  - no invoicing, other fiscal documents or customer-facing working documents until an approved,
    certified plan exists;
  - no production release until the gate passes for every module that will be enabled;
  - the owner's handover conventions (Windows commands, full commit messages without
    attribution lines, full suite before handover, clean room that also seeds an empty database).
- `AutoLemon_ERP_Production_Readiness_Gate_v0.7.md`:
  - the WMS items unchanged, with IDs and a status snapshot;
  - a module authorization log;
  - readiness sections for Sales (SA-xx) and Invoicing (IN-xx, planning only).

`docs/WMS_RELEASE_STATUS.json` stays the source of truth for the WMS items. Its `gateSource` now
points to v0.7. The gate states `AWAITING_NEXT_MODULE_SELECTION` and `NEXT_MODULE_AUTHORIZED` are
retired: authorization is the owner's explicit decision, logged in the gate document and the ADRs.

**Alternatives.** Keeping the documents outside the repository (rejected: the owner wants them
versioned with the code, and they drift otherwise). Adding the Sales and Invoicing items to the
status file now (deferred: they are mostly owner decisions, and are tracked in the gate document
until Sales approaches release).

**Consequences.** Every release that changes module status, gate snapshot or conventions updates
both documents in `docs/governance/`. Superseded versions stay in git history, not as files.
