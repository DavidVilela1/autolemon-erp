# ADR-0039 — Customer record: price tables, salesperson, address, terms, visits and activity

Status: Accepted (v0.6.27). Owning module: sales, web. Extends ADR-0038.
Owner request of 2026-12-14 (paraphrased): discounts come from **price tables** that customers
are linked to, not from a discount typed on each customer. The address is broken down into
country, district/region, city and address. Each customer has a **salesperson** from the company.
The record shows the last visit (date and details), last purchase and last payment, the creation
date, the money spent in the year (resets on 31 December, history kept), the **plafond** (credit
or store credit), and the invoicing type: Fatura (30 days to pay) or Fatura-Recibo.

**Decision.**

- **Price tables** (`price_tables`, migration 0017): a name and a discount % over the article's
  sale price. A customer has at most one active table; without one it pays the base price. New
  order lines default to that discount and can still be changed per line. Creating or changing
  tables is for **administrators only** (commercial policy, like margins in ADR-0035); sales staff
  pick a table for a customer. A changed discount applies to new orders; existing orders keep
  their lines. Migration: each distinct non-zero `customers.discount_pct` becomes a table named
  "Desconto N %" and those customers are linked to it. The column is kept, unused, so that
  v0.6.26 still runs after a rollback.
- **Address**: `country` (ISO 3166 alpha-2, default PT), `region` (district or autonomous region
  for PT, chosen from a list on screen; free text elsewhere) and `city` are stored in clear, so
  they can be searched and grouped. The street address stays encrypted together with the phone
  and e-mail (ADR-0038).
- **Salesperson**: a user of the company who is not disabled (an invited seller can be assigned
  before their first sign-in) and is an administrator or holds `sales.view`; enforced in the
  service and by a composite foreign key. The customer list can be
  filtered by salesperson.
- **Terms**:
  - `invoice_type` is FATURA (paid within `payment_days`, default 30, 1–365) or FATURA_RECIBO
    (paid when issued, so it has no payment days); a database check enforces the pair.
  - `credit_limit` (plafond, EUR) is optional.
  - These are stored for the future invoicing module. Nothing issues invoices yet.
- **Visits** (`customer_visits`): date (not in the future), what happened, and who recorded it.
  The record shows the latest; a log lists them all.
- **Activity on the record** (computed, never stored):
  - Last purchase and spend per calendar year (Europe/Lisbon), from **confirmed** orders of every
    warehouse, with IVA. Cancelled orders never count.
  - "Spent this year" starts again on 1 January because it is the current year's row. Past
    years stay in the history, because orders are never deleted.
  - Last payment shows "no payments recorded": payments come with the invoicing module.

**Not done (needs invoicing).** The plafond is not enforced on confirm: the amount a customer owes
only exists once invoices and payments exist. "Store credit" (a balance in the customer's favour)
is the same: it needs credit notes or payments. The screen says so.

**Alternatives.** Per-family or per-brand rules inside a price table, or a fixed price per
article: not asked; the table's single discount covers what was asked, and rules can be added to
the same table later. A yearly-spend column reset by a job on 31 December: rejected, because
computing it from orders gives the same figure, keeps history and has no job to fail.

**Consequences.** Staff in one warehouse see a customer's totals across every warehouse
(aggregates, numbers and dates only), like stock totals in ADR-0036. A visit note is free text:
users should not put sensitive personal data in it (data classification: internal).
