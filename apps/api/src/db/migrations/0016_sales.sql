-- =============================================================================
-- Migration 0016_sales — Sales module, first slice: customers and INTERNAL sales orders
-- (ADR-0038). Owning module: sales. Reviewed: v0.6.26.
--
-- No invoicing and no customer-facing documents: in Portugal quotes and order notes handed to
-- a customer are fiscally relevant ("documentos de conferência") and must come from certified
-- software, which AutoLemon is not yet. Orders here are internal: they reserve stock by creating
-- a WMS outbound request through the WMS services (never by writing WMS tables).
-- Additive only. Rollback: redeploy v0.6.25 (it ignores the new tables).
-- =============================================================================

CREATE TABLE customers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id),
  number        text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('BUSINESS', 'PRIVATE')),
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  name_norm     text GENERATED ALWAYS AS (upper(btrim(name))) STORED,
  -- Portuguese NIF (9 digits, check digit verified by the API) or an EU VAT number with prefix.
  tax_id        text CHECK (tax_id ~ '^([0-9]{9}|[A-Z]{2}[A-Z0-9]{2,18})$'),
  -- Phone, e-mail and address as one AES-256-GCM envelope (FieldCrypto, field "contact").
  contact_enc   text,
  discount_pct  numeric(5, 2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  note          text CHECK (length(note) <= 500),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, number)
);
CREATE UNIQUE INDEX customers_tax_id ON customers (company_id, tax_id) WHERE tax_id IS NOT NULL;
CREATE INDEX customers_name ON customers (company_id, name_norm);

CREATE TABLE sales_orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL,
  warehouse_id  uuid NOT NULL,
  number        text NOT NULL,
  customer_id   uuid NOT NULL,
  status        text NOT NULL CHECK (status IN ('DRAFT', 'CONFIRMED', 'CANCELLED')),
  -- Bumped on every line change: part of the idempotency keys sent to the WMS on confirm.
  revision      integer NOT NULL DEFAULT 1,
  outbound_id   uuid,
  note          text CHECK (length(note) <= 500),
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  confirmed_at  timestamptz,
  cancelled_at  timestamptz,
  UNIQUE (id, company_id),
  UNIQUE (id, company_id, warehouse_id),
  UNIQUE (company_id, number),
  CHECK (status <> 'CONFIRMED' OR (confirmed_at IS NOT NULL AND outbound_id IS NOT NULL)),
  FOREIGN KEY (warehouse_id, company_id) REFERENCES warehouses (id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers (id, company_id),
  FOREIGN KEY (outbound_id, company_id, warehouse_id) REFERENCES outbound_orders (id, company_id, warehouse_id)
);
CREATE INDEX sales_orders_list ON sales_orders (warehouse_id, created_at DESC);
CREATE INDEX sales_orders_customer ON sales_orders (customer_id, created_at DESC);

CREATE TABLE sales_order_lines (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL,
  warehouse_id  uuid NOT NULL,
  order_id      uuid NOT NULL,
  line_no       integer NOT NULL CHECK (line_no > 0),
  sku_id        uuid NOT NULL,
  qty           numeric(18, 3) NOT NULL CHECK (qty > 0),
  -- EUR per base unit without IVA, after rounding to cents (as the article's sale price).
  unit_price    numeric(14, 4) NOT NULL CHECK (unit_price >= 0),
  discount_pct  numeric(5, 2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  vat_pct       numeric(5, 2) NOT NULL CHECK (vat_pct >= 0 AND vat_pct <= 100),
  UNIQUE (order_id, line_no),
  FOREIGN KEY (order_id, company_id, warehouse_id) REFERENCES sales_orders (id, company_id, warehouse_id),
  FOREIGN KEY (sku_id, company_id) REFERENCES skus (id, company_id)
);

-- A sales order is linked to at most one WMS outbound request.
CREATE UNIQUE INDEX sales_orders_outbound ON sales_orders (outbound_id) WHERE outbound_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ON customers, sales_orders TO autolemon_app;
-- Lines of DRAFT orders are rebuilt on edit (the service refuses it for other states).
GRANT SELECT, INSERT, UPDATE, DELETE ON sales_order_lines TO autolemon_app;

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customers
  USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON sales_orders
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));
ALTER TABLE sales_order_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON sales_order_lines
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));
