-- =============================================================================
-- Migration 0018_parts_search_and_cores — vehicle identification and search history,
-- cross-references, technical attributes, and core (casco) management (ADR-0041).
-- Owning module: wms (cross-references, attributes — article master) and sales (vehicles,
-- searches, cores). Reviewed: v0.6.29.
--
-- Owner request of 2026-12-28. No external data provider is connected: plate/VIN lookups use
-- saved vehicles, and a provider (e.g. TecDoc) plugs in later. Core credits are an internal
-- ledger ("credit due"): issuing the credit needs a credit note, which waits for invoicing.
-- Additive only. Rollback: redeploy v0.6.28 (it ignores the new tables and columns).
-- =============================================================================

-- ---------------------------------------------------------------- WMS: cross-references

-- OEM = original-equipment reference; AFTERMARKET = equivalent from another maker.
ALTER TABLE sku_equivalences ADD COLUMN kind text NOT NULL DEFAULT 'AFTERMARKET' CHECK (kind IN ('OEM', 'AFTERMARKET'));

-- An old reference replaced by (SUPERSEDED) or withdrawn in favour of (OBSOLETE) an article.
CREATE TABLE sku_supersessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies(id),
  old_brand       text NOT NULL CHECK (length(btrim(old_brand)) BETWEEN 1 AND 80),
  old_reference   text NOT NULL CHECK (old_reference ~ '^[A-Z0-9][A-Z0-9 ._/-]{0,39}$'),
  old_brand_norm  text GENERATED ALWAYS AS (regexp_replace(upper(btrim(old_brand)), '\s+', ' ', 'g')) STORED,
  old_ref_norm    text GENERATED ALWAYS AS (regexp_replace(upper(old_reference), '[^A-Z0-9]', '', 'g')) STORED,
  kind            text NOT NULL CHECK (kind IN ('SUPERSEDED', 'OBSOLETE')),
  -- The current article; an OBSOLETE reference may have no alternative.
  new_sku_id      uuid,
  note            text CHECK (length(note) <= 300),
  created_by      uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'OBSOLETE' OR new_sku_id IS NOT NULL),
  UNIQUE (company_id, old_brand_norm, old_ref_norm),
  FOREIGN KEY (new_sku_id, company_id) REFERENCES skus (id, company_id)
);
CREATE INDEX sku_supersessions_ref ON sku_supersessions (company_id, old_ref_norm);
CREATE INDEX sku_supersessions_new ON sku_supersessions (new_sku_id) WHERE new_sku_id IS NOT NULL;

-- ---------------------------------------------------------------- WMS: technical attributes

-- Attribute definitions (e.g. "Altura" mm, "Amperagem" A) for a family, or for all articles.
CREATE TABLE sku_attributes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id),
  family_id     uuid,
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  name_norm     text GENERATED ALWAYS AS (upper(btrim(name))) STORED,
  unit          text CHECK (length(unit) <= 12),
  data_type     text NOT NULL CHECK (data_type IN ('NUMBER', 'TEXT')),
  -- MANUAL = typed by the company; TECDOC = filled by the TecDoc connector (criteria id below).
  source        text NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'TECDOC')),
  external_ref  text CHECK (length(external_ref) <= 40),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE NULLS NOT DISTINCT (company_id, family_id, name_norm),
  FOREIGN KEY (family_id, company_id) REFERENCES sku_families (id, company_id)
);

CREATE TABLE sku_attribute_values (
  company_id    uuid NOT NULL,
  sku_id        uuid NOT NULL,
  attribute_id  uuid NOT NULL,
  num_value     numeric(14, 4),
  text_value    text CHECK (length(btrim(text_value)) BETWEEN 1 AND 80),
  source        text NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'TECDOC')),
  updated_by    uuid NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sku_id, attribute_id),
  CHECK ((num_value IS NULL) <> (text_value IS NULL)),
  FOREIGN KEY (sku_id, company_id) REFERENCES skus (id, company_id),
  FOREIGN KEY (attribute_id, company_id) REFERENCES sku_attributes (id, company_id)
);
CREATE INDEX sku_attribute_values_num ON sku_attribute_values (attribute_id, num_value);

GRANT SELECT, INSERT, UPDATE, DELETE ON sku_supersessions, sku_attribute_values TO autolemon_app;
GRANT SELECT, INSERT, UPDATE ON sku_attributes TO autolemon_app;

-- ---------------------------------------------------------------- Sales: vehicles and searches

CREATE TABLE vehicles (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id),
  -- Portuguese plate, normalised "AA-00-00" (any of the four national formats).
  plate         text CHECK (plate ~ '^[A-Z0-9]{2}-[A-Z0-9]{2}-[A-Z0-9]{2}$'),
  vin           text CHECK (vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
  make          text NOT NULL CHECK (length(btrim(make)) BETWEEN 1 AND 40),
  model         text CHECK (length(model) <= 60),
  version       text CHECK (length(version) <= 80),
  year          integer CHECK (year BETWEEN 1900 AND 2100),
  engine_code   text CHECK (length(engine_code) <= 30),
  engine_cc     integer CHECK (engine_cc BETWEEN 1 AND 20000),
  power_kw      integer CHECK (power_kw BETWEEN 1 AND 2000),
  fuel          text CHECK (fuel IN ('GASOLINA', 'GASOLEO', 'GPL', 'GNV', 'ELETRICO', 'HIBRIDO', 'HIBRIDO_PLUGIN', 'OUTRO')),
  -- MANUAL = typed here; PROVIDER = from a connected data provider (provider_ref, e.g. TecDoc KType).
  source        text NOT NULL CHECK (source IN ('MANUAL', 'PROVIDER')),
  provider      text CHECK (length(provider) <= 40),
  provider_ref  text CHECK (length(provider_ref) <= 40),
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (plate IS NOT NULL OR vin IS NOT NULL),
  UNIQUE (id, company_id)
);
CREATE UNIQUE INDEX vehicles_plate ON vehicles (company_id, plate) WHERE plate IS NOT NULL;
CREATE UNIQUE INDEX vehicles_vin ON vehicles (company_id, vin) WHERE vin IS NOT NULL;

-- Every identification attempt: who searched, for which customer, what, and the outcome.
CREATE TABLE vehicle_searches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL,
  user_id       uuid NOT NULL,
  customer_id   uuid,
  query_type    text NOT NULL CHECK (query_type IN ('PLATE', 'VIN')),
  query         text NOT NULL CHECK (length(query) BETWEEN 1 AND 17),
  -- FOUND (saved vehicle or provider), NOT_FOUND, ADDED (typed in after a NOT_FOUND).
  outcome       text NOT NULL CHECK (outcome IN ('FOUND', 'NOT_FOUND', 'ADDED')),
  vehicle_id    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, company_id) REFERENCES users (id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers (id, company_id),
  FOREIGN KEY (vehicle_id, company_id) REFERENCES vehicles (id, company_id)
);
CREATE INDEX vehicle_searches_latest ON vehicle_searches (company_id, created_at DESC);
CREATE INDEX vehicle_searches_customer ON vehicle_searches (customer_id, created_at DESC) WHERE customer_id IS NOT NULL;

-- ---------------------------------------------------------------- Sales: cores (cascos)

-- Deposit charged per unit when an article with a core is sold (EUR without IVA).
CREATE TABLE core_values (
  company_id    uuid NOT NULL,
  sku_id        uuid PRIMARY KEY,
  value         numeric(14, 2) NOT NULL CHECK (value > 0),
  updated_by    uuid NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (sku_id, company_id) REFERENCES skus (id, company_id)
);

ALTER TABLE sales_order_lines ADD COLUMN core_unit_value numeric(14, 2) CHECK (core_unit_value > 0);

-- Company choices for cores. The base (deposit on sale, credit on return) is always on.
CREATE TABLE sales_settings (
  company_id              uuid PRIMARY KEY REFERENCES companies(id),
  core_supplier_returns   boolean NOT NULL DEFAULT false,
  core_partial_credit     boolean NOT NULL DEFAULT false,
  updated_by              uuid,
  updated_at              timestamptz NOT NULL DEFAULT now()
);

-- One per confirmed order line with a core. The options in force when it was created are
-- copied here, so a later change of settings never alters a deposit already in progress.
CREATE TABLE core_deposits (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid NOT NULL,
  warehouse_id      uuid NOT NULL,
  order_id          uuid NOT NULL,
  line_no           integer NOT NULL,
  customer_id       uuid NOT NULL,
  sku_id            uuid NOT NULL,
  qty               numeric(18, 3) NOT NULL CHECK (qty > 0),
  unit_value        numeric(14, 2) NOT NULL CHECK (unit_value > 0),
  qty_returned      numeric(18, 3) NOT NULL DEFAULT 0 CHECK (qty_returned >= 0),
  credit_due        numeric(14, 2) NOT NULL DEFAULT 0 CHECK (credit_due >= 0),
  supplier_returns  boolean NOT NULL,
  partial_credit    boolean NOT NULL,
  status            text NOT NULL CHECK (status IN ('OPEN', 'CLOSED', 'CANCELLED')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  closed_at         timestamptz,
  CHECK (qty_returned <= qty),
  CHECK (credit_due <= round(qty * unit_value, 2)),
  UNIQUE (id, company_id, warehouse_id),
  UNIQUE (order_id, line_no),
  FOREIGN KEY (order_id, company_id, warehouse_id) REFERENCES sales_orders (id, company_id, warehouse_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers (id, company_id),
  FOREIGN KEY (sku_id, company_id) REFERENCES skus (id, company_id)
);
CREATE INDEX core_deposits_open ON core_deposits (warehouse_id, created_at DESC) WHERE status = 'OPEN';
CREATE INDEX core_deposits_customer ON core_deposits (customer_id);

-- Each core handed back: ACCEPTED (full credit), PARTIAL (lower credit), REJECTED (no credit).
CREATE TABLE core_returns (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL,
  warehouse_id  uuid NOT NULL,
  deposit_id    uuid NOT NULL,
  qty           numeric(18, 3) NOT NULL CHECK (qty > 0),
  result        text NOT NULL CHECK (result IN ('ACCEPTED', 'PARTIAL', 'REJECTED')),
  credit        numeric(14, 2) NOT NULL CHECK (credit >= 0),
  note          text CHECK (length(note) <= 300),
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (result <> 'REJECTED' OR credit = 0),
  UNIQUE (id, company_id, warehouse_id),
  FOREIGN KEY (deposit_id, company_id, warehouse_id) REFERENCES core_deposits (id, company_id, warehouse_id)
);
CREATE INDEX core_returns_deposit ON core_returns (deposit_id);

-- Accepted cores sent back to the reconstructor/supplier, and the credit they owe us.
CREATE TABLE core_supplier_returns (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL,
  warehouse_id     uuid NOT NULL,
  core_return_id   uuid NOT NULL,
  supplier_id      uuid NOT NULL,
  qty              numeric(18, 3) NOT NULL CHECK (qty > 0),
  expected_credit  numeric(14, 2) NOT NULL CHECK (expected_credit >= 0),
  status           text NOT NULL CHECK (status IN ('SENT', 'CREDITED')),
  credited_amount  numeric(14, 2) CHECK (credited_amount >= 0),
  sent_at          timestamptz NOT NULL DEFAULT now(),
  credited_at      timestamptz,
  created_by       uuid NOT NULL,
  CHECK ((status = 'CREDITED') = (credited_amount IS NOT NULL AND credited_at IS NOT NULL)),
  FOREIGN KEY (core_return_id, company_id, warehouse_id) REFERENCES core_returns (id, company_id, warehouse_id),
  FOREIGN KEY (supplier_id, company_id) REFERENCES suppliers (id, company_id)
);
CREATE INDEX core_supplier_returns_open ON core_supplier_returns (warehouse_id, sent_at DESC);

GRANT SELECT, INSERT, UPDATE ON vehicles, vehicle_searches, sales_settings, core_deposits, core_supplier_returns TO autolemon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON core_values TO autolemon_app;
GRANT SELECT, INSERT ON core_returns TO autolemon_app;

-- ---------------------------------------------------------------- RLS

ALTER TABLE sku_supersessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sku_supersessions USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE sku_attributes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sku_attributes USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE sku_attribute_values ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sku_attribute_values USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vehicles USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE vehicle_searches ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vehicle_searches USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE core_values ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON core_values USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE sales_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sales_settings USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE core_deposits ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON core_deposits
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));
ALTER TABLE core_returns ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON core_returns
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));
ALTER TABLE core_supplier_returns ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON core_supplier_returns
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));
