# ADR-0037 — ERP home with the module menu and the administrator dashboard

Status: Accepted (v0.6.25). Owning module: platform (monitoring), wms (warehouse figures), web.
Owner request of 2026-12-14, the first step of the multi-module ERP (next module: Sales,
without invoicing).

**Context.** Until now the web app was the warehouse module only: after sign-in everybody landed
on Stock, and company administration (users, audit, security) sat in the warehouse menu. The
owner asked for a main page for administrators only, with a main menu to choose between the ERP
modules, and a dashboard with the important technical and performance figures of every part of
the business.

**Decision.**

- **Two levels in the web shell.** The **ERP level** (administrators only) has the home
  (`#/`, "Início") and company administration (Administração, Auditoria, Segurança, A minha
  conta). The **Armazém** module keeps its own navigation, plus a "Menu principal" link back for
  administrators. Stock moved from `#/` to `#/stock`. Administrators land on the home; staff
  land on Stock and never see the ERP level. The menu lists installed modules as links and
  announced ones (Vendas) as "Em desenvolvimento", never clickable. Invoicing is not listed: it
  will be its own module, built later.
- **`GET /api/admin/dashboard`** (administrators only; `requireAdmin`, 403 for staff whatever
  their permissions) returns:
  - `modules`: the installed modules (registry).
  - `wms` (computed by the WMS module, `WmsDashboard`, company-wide under RLS):
    - per warehouse: articles and units on hand, stock value at the last known unit cost,
      articles with no cost, articles at or under their minimum (`low`), with no free stock
      (`out`), and open work (receipts, putaway tasks, outbound orders, incoming transfers,
      returns in inspection, counts awaiting approval);
    - the flow of goods for the last 14 days (Europe/Lisbon days): units received (RECEIPT,
      RETURN_RECEIPT) and units dispatched (DISPATCH), and movements;
    - 30-day throughput: receipts closed, outbound orders closed and their average lead time;
    - catalogue readiness: articles without cost or without margin (no sale price), suppliers,
      families.
  - `system` (platform, `SystemOverview`): API process (Node version, uptime, memory), HTTP
    traffic of the last 30 minutes (requests per minute, 4xx/5xx, p50/p95/p99 response time,
    event-loop delay), database (ping latency, size, connections, cache hit ratio, pool),
    users (active, admins, invited, without MFA, open sessions) and the 24 h security summary
    reused from the security monitor (sign-ins, denials, open alerts, audit chain, outbox).
- **Request metrics** are collected in process by a Fastify `onResponse` hook into one-minute
  buckets (60 minutes kept, at most 2 000 response-time samples per minute; counts stay exact).
- **Module boundaries hold.** Platform code does not read WMS tables: the controller composes
  the WMS part (from the WMS module) and the technical part (from the platform). A future Sales
  module adds its own part the same way.
- The dashboard refreshes every minute while open. Charts use the validated data-viz palette
  slots 1–2 (`--color-series-1/2`), have a legend, a hover tooltip and a "Ver tabela" table view.

**Alternatives.** A separate metrics stack now (Prometheus/Grafana) — rejected for this step: it
needs infrastructure the owner has deferred; the in-process figures are labelled as such on the
screen. Showing the dashboard to staff — rejected: stock value uses costs, which are admin-only
(ADR-0035).

**Consequences.** Traffic figures are per API process and reset on restart (`shortcut:` comment
in `request-metrics.ts`); production monitoring stays an owner-side control (gate O-05). The
`#/` URL now means "home" (administrators) or Stock (staff); old bookmarks to `#/` still work.
