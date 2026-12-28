-- =============================================================================
-- Migration 0019_sales_returns_and_privacy — Sales: vehicle on the order, customer returns of
-- goods, and personal-data controls (export, erasure, search-history retention) (ADR-0042).
-- Owning module: sales. Reviewed: v0.6.31.
--
-- Additive. Rollback: redeploy v0.6.30 (it ignores the new tables and columns; erased
-- customers stay anonymised).
-- =============================================================================

-- The vehicle the order is for ("what did we sell for AA-12-BC").
ALTER TABLE sales_orders ADD COLUMN vehicle_id uuid;
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_vehicle FOREIGN KEY (vehicle_id, company_id) REFERENCES vehicles (id, company_id);
CREATE INDEX sales_orders_vehicle ON sales_orders (vehicle_id) WHERE vehicle_id IS NOT NULL;

-- Goods the customer brought back from a confirmed, dispatched order. The units enter the WMS
-- as a return (inspection); the value is internal credit due until invoicing issues a credit note.
CREATE TABLE sales_returns (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL,
  warehouse_id   uuid NOT NULL,
  number         text NOT NULL,
  order_id       uuid NOT NULL,
  customer_id    uuid NOT NULL,
  wms_return_id  uuid NOT NULL,
  credit_due     numeric(14, 2) NOT NULL CHECK (credit_due >= 0),
  note           text CHECK (length(note) <= 300),
  created_by     uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id, warehouse_id),
  UNIQUE (company_id, number),
  FOREIGN KEY (order_id, company_id, warehouse_id) REFERENCES sales_orders (id, company_id, warehouse_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers (id, company_id)
);
CREATE INDEX sales_returns_order ON sales_returns (order_id);
CREATE INDEX sales_returns_customer ON sales_returns (customer_id);

CREATE TABLE sales_return_lines (
  company_id     uuid NOT NULL,
  warehouse_id   uuid NOT NULL,
  return_id      uuid NOT NULL,
  order_line_no  integer NOT NULL,
  sku_id         uuid NOT NULL,
  qty            numeric(18, 3) NOT NULL CHECK (qty > 0),
  -- Goods value with IVA for the returned units (the core deposit has its own flow).
  value          numeric(14, 2) NOT NULL CHECK (value >= 0),
  PRIMARY KEY (return_id, order_line_no),
  FOREIGN KEY (return_id, company_id, warehouse_id) REFERENCES sales_returns (id, company_id, warehouse_id),
  FOREIGN KEY (sku_id, company_id) REFERENCES skus (id, company_id)
);

-- Days the vehicle search history is kept (NULL = kept until the company decides).
ALTER TABLE sales_settings ADD COLUMN vehicle_search_days integer CHECK (vehicle_search_days BETWEEN 30 AND 3650);
-- When a customer's personal data was erased (the record stays, anonymised, for the orders).
ALTER TABLE customers ADD COLUMN erased_at timestamptz;

GRANT SELECT, INSERT ON sales_returns, sales_return_lines TO autolemon_app;
-- Erasure removes the customer's visit notes and unlinks searches/vehicles from the customer.
GRANT DELETE ON customer_visits TO autolemon_app;

ALTER TABLE sales_returns ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON sales_returns
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));
ALTER TABLE sales_return_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON sales_return_lines
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));

-- Scheduled purge of the vehicle search history, per company setting. Runs without a tenant
-- context (retention job), so it is SECURITY DEFINER and touches only this one table.
CREATE FUNCTION app_sales_retention_purge() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n bigint;
BEGIN
  DELETE FROM vehicle_searches v USING sales_settings st
    WHERE st.company_id = v.company_id AND st.vehicle_search_days IS NOT NULL
      AND v.created_at < now() - make_interval(days => st.vehicle_search_days);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app_sales_retention_purge() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_sales_retention_purge() TO autolemon_app;
