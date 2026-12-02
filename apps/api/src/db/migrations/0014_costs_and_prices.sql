-- =============================================================================
-- Migration 0014_costs_and_prices — suppliers, unit cost per receipt line, margin per article
-- (ADR-0035). Owning module: wms. Reviewed: v0.6.18.
--
-- The last cost and last supplier of an article are read from its most recent receipt line
-- (`last_received_at`), not stored on the article, so a cost entered after the goods arrived
-- (when the invoice comes) is picked up without a second copy to keep in sync.
-- Additive only. Rollback: redeploy v0.6.17 (it ignores the new table and columns).
-- =============================================================================

CREATE TABLE suppliers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  name_norm   text GENERATED ALWAYS AS (regexp_replace(upper(btrim(name)), '\s+', ' ', 'g')) STORED,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, name_norm)
);

ALTER TABLE inbound_orders
  ADD COLUMN supplier_id uuid,
  ADD FOREIGN KEY (supplier_id, company_id) REFERENCES suppliers (id, company_id);

-- Unit cost in EUR without IVA, per base unit; set by an administrator.
ALTER TABLE inbound_lines
  ADD COLUMN unit_cost numeric(14, 4) CHECK (unit_cost >= 0),
  ADD COLUMN last_received_at timestamptz;
-- Existing receipts: the document's creation time is the best available receipt time.
UPDATE inbound_lines l SET last_received_at = o.created_at
  FROM inbound_orders o WHERE o.id = l.inbound_id AND l.qty_received > 0;
CREATE INDEX inbound_lines_last_receipt ON inbound_lines (sku_id, last_received_at DESC) WHERE last_received_at IS NOT NULL;

-- Markup on cost in percent: sale price without IVA = cost × (1 + margin / 100). NULL = no price.
ALTER TABLE skus ADD COLUMN margin_pct numeric(7, 2) CHECK (margin_pct >= 0 AND margin_pct <= 10000);

GRANT SELECT, INSERT, UPDATE ON suppliers TO autolemon_app;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON suppliers
  USING (company_id = app_company()) WITH CHECK (company_id = app_company());
