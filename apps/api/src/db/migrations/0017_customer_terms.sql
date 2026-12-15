-- =============================================================================
-- Migration 0017_customer_terms — Sales: price tables, salesperson, structured address,
-- commercial terms and visit log per customer (ADR-0039). Owning module: sales.
-- Reviewed: v0.6.27.
--
-- Owner request of 2026-12-14: discounts come from price tables a customer is linked to (not a
-- discount typed per customer); address as country / district-region / city / street; a
-- salesperson per customer; last visit, purchase and payment; yearly spend (kept per year);
-- plafond; invoicing type (Fatura with payment days, or Fatura-Recibo).
--
-- Additive. customers.discount_pct is kept (unused from v0.6.27) so that v0.6.26 still runs
-- after a rollback; each distinct non-zero discount becomes a price table "Desconto N %".
-- =============================================================================

CREATE TABLE price_tables (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id),
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  name_norm     text GENERATED ALWAYS AS (upper(btrim(name))) STORED,
  -- Discount over the article's sale price (without IVA) for every customer on this table.
  discount_pct  numeric(5, 2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, name_norm)
);

ALTER TABLE customers
  ADD COLUMN price_table_id uuid,
  ADD COLUMN salesperson_id uuid,
  ADD COLUMN country        text NOT NULL DEFAULT 'PT' CHECK (country ~ '^[A-Z]{2}$'),
  ADD COLUMN region         text CHECK (length(region) <= 80),
  ADD COLUMN city           text CHECK (length(city) <= 80),
  -- Plafond (credit limit) in EUR; NULL = none set.
  ADD COLUMN credit_limit   numeric(14, 2) CHECK (credit_limit >= 0),
  ADD COLUMN invoice_type   text NOT NULL DEFAULT 'FATURA_RECIBO' CHECK (invoice_type IN ('FATURA', 'FATURA_RECIBO')),
  -- Days to pay a Fatura; a Fatura-Recibo is paid when issued, so it has none.
  ADD COLUMN payment_days   integer CHECK (payment_days BETWEEN 1 AND 365),
  ADD CONSTRAINT customers_payment_terms CHECK ((invoice_type = 'FATURA') = (payment_days IS NOT NULL)),
  ADD FOREIGN KEY (price_table_id, company_id) REFERENCES price_tables (id, company_id),
  ADD FOREIGN KEY (salesperson_id, company_id) REFERENCES users (id, company_id);
COMMENT ON COLUMN customers.discount_pct IS 'Unused since v0.6.27 (price tables); kept for rollback to v0.6.26.';
CREATE INDEX customers_salesperson ON customers (salesperson_id) WHERE salesperson_id IS NOT NULL;

-- Existing per-customer discounts become shared price tables.
INSERT INTO price_tables (company_id, name, discount_pct)
SELECT DISTINCT company_id, 'Desconto ' || replace(rtrim(rtrim(discount_pct::text, '0'), '.'), '.', ',') || ' %', discount_pct
FROM customers WHERE discount_pct > 0;
UPDATE customers c SET price_table_id = p.id
FROM price_tables p WHERE p.company_id = c.company_id AND p.discount_pct = c.discount_pct AND c.discount_pct > 0;

CREATE TABLE customer_visits (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL,
  customer_id   uuid NOT NULL,
  visited_on    date NOT NULL,
  user_id       uuid NOT NULL,
  note          text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 1000),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers (id, company_id),
  FOREIGN KEY (user_id, company_id) REFERENCES users (id, company_id)
);
CREATE INDEX customer_visits_latest ON customer_visits (customer_id, visited_on DESC, created_at DESC);

-- Last purchase and yearly spend read confirmed orders per customer.
CREATE INDEX sales_orders_customer_confirmed ON sales_orders (customer_id, confirmed_at DESC) WHERE status = 'CONFIRMED';

GRANT SELECT, INSERT, UPDATE ON price_tables TO autolemon_app;
GRANT SELECT, INSERT ON customer_visits TO autolemon_app;

ALTER TABLE price_tables ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON price_tables
  USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE customer_visits ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customer_visits
  USING (company_id = app_company()) WITH CHECK (company_id = app_company());
