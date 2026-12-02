-- =============================================================================
-- Migration 0013_article_model — articles identified by Brand + Reference, in-house and TecDoc
-- references, family tree, weight, minimum stock per warehouse, equivalences (ADR-0034).
-- Owning module: wms. Reviewed: v0.6.17.
--
-- Identity: an article is unique per company by (brand, reference) compared normalised —
-- case, spaces and separators ignored — so "0 986 494 123" and "0986494123" of the same brand are
-- the same article. `code` keeps its role as the article's Reference (the brand's reference);
-- every other table references articles by id, so nothing else changes.
-- Equivalences are between brand references, not between rows: a group holds stocked and
-- non-stocked (brand, reference) pairs; an article belongs to the group that holds its own pair.
-- All existing data at this point is test data (owner, 2026-12-02): articles without a brand get
-- "SEM MARCA"; `manufacturer_ref` is dropped.
-- Rollback: restore the pre-upgrade backup (this migration drops a column).
-- =============================================================================

-- ------------------------------------------------------------------ families (two levels)
CREATE TABLE sku_families (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id),
  parent_id   uuid,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  name_norm   text GENERATED ALWAYS AS (upper(btrim(name))) STORED,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  FOREIGN KEY (parent_id, company_id) REFERENCES sku_families (id, company_id),
  UNIQUE NULLS NOT DISTINCT (company_id, parent_id, name_norm)
);

-- Family → sub-family only: a parent must itself be top level, and a family with sub-families
-- cannot become a sub-family.
CREATE FUNCTION sku_families_depth_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    IF NEW.parent_id = NEW.id
       OR EXISTS (SELECT 1 FROM sku_families WHERE id = NEW.parent_id AND parent_id IS NOT NULL)
       OR EXISTS (SELECT 1 FROM sku_families WHERE parent_id = NEW.id) THEN
      RAISE EXCEPTION 'families have at most two levels' USING ERRCODE = 'check_violation', CONSTRAINT = 'family_depth';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sku_families_depth_guard BEFORE INSERT OR UPDATE ON sku_families
  FOR EACH ROW EXECUTE FUNCTION sku_families_depth_guard();

-- ------------------------------------------------------------------ article fields
UPDATE skus SET brand = 'SEM MARCA' WHERE brand IS NULL OR btrim(brand) = '';
ALTER TABLE skus
  DROP CONSTRAINT skus_company_id_code_key,
  DROP CONSTRAINT skus_code_check,
  DROP COLUMN manufacturer_ref,
  ALTER COLUMN brand SET NOT NULL,
  ADD CONSTRAINT skus_code_check CHECK (code ~ '^[A-Z0-9][A-Z0-9 ._/-]{0,39}$' AND code !~ '\s$'),
  ADD COLUMN ref2       text CHECK (ref2 ~ '^[A-Z0-9][A-Z0-9 ._/-]{0,39}$'),
  ADD COLUMN tecdoc_ref text CHECK (tecdoc_ref ~ '^[A-Z0-9][A-Z0-9 ._/-]{0,39}$'),
  ADD COLUMN family_id  uuid,
  ADD COLUMN weight_kg  numeric(10, 3) CHECK (weight_kg > 0),
  ADD COLUMN code_norm   text GENERATED ALWAYS AS (regexp_replace(upper(code), '[^A-Z0-9]', '', 'g')) STORED,
  ADD COLUMN brand_norm  text GENERATED ALWAYS AS (regexp_replace(upper(btrim(brand)), '\s+', ' ', 'g')) STORED,
  ADD COLUMN ref2_norm   text GENERATED ALWAYS AS (regexp_replace(upper(ref2), '[^A-Z0-9]', '', 'g')) STORED,
  ADD COLUMN tecdoc_norm text GENERATED ALWAYS AS (regexp_replace(upper(tecdoc_ref), '[^A-Z0-9]', '', 'g')) STORED,
  ADD FOREIGN KEY (family_id, company_id) REFERENCES sku_families (id, company_id);
-- Codes that differed only by separators ("A-1", "A1") were distinct before and collide now:
-- keep the oldest, mark the others' brand so the upgrade never fails (test data only).
UPDATE skus s SET brand = left(s.brand, 60) || ' (DUPLICADO ' || d.n || ')'
  FROM (SELECT id, row_number() OVER (PARTITION BY company_id, brand_norm, code_norm ORDER BY created_at, id) - 1 AS n
          FROM skus) d
 WHERE d.id = s.id AND d.n > 0;
ALTER TABLE skus ADD CONSTRAINT skus_brand_reference_key UNIQUE (company_id, brand_norm, code_norm);
-- The in-house reference identifies one article when it is used.
CREATE UNIQUE INDEX skus_ref2 ON skus (company_id, ref2_norm) WHERE ref2 IS NOT NULL;
CREATE INDEX skus_family ON skus (family_id) WHERE family_id IS NOT NULL;

-- ------------------------------------------------------------------ minimum stock
CREATE TABLE sku_min_stock (
  company_id    uuid NOT NULL,
  sku_id        uuid NOT NULL,
  warehouse_id  uuid NOT NULL,
  min_qty       numeric(18, 3) NOT NULL CHECK (min_qty > 0),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sku_id, warehouse_id),
  FOREIGN KEY (sku_id, company_id) REFERENCES skus (id, company_id),
  FOREIGN KEY (warehouse_id, company_id) REFERENCES warehouses (id, company_id)
);

-- ------------------------------------------------------------------ equivalences
CREATE TABLE sku_equivalences (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id),
  group_id    uuid NOT NULL,
  brand       text NOT NULL CHECK (length(btrim(brand)) BETWEEN 1 AND 80),
  reference   text NOT NULL CHECK (reference ~ '^[A-Z0-9][A-Z0-9 ._/-]{0,39}$'),
  brand_norm  text GENERATED ALWAYS AS (regexp_replace(upper(btrim(brand)), '\s+', ' ', 'g')) STORED,
  ref_norm    text GENERATED ALWAYS AS (regexp_replace(upper(reference), '[^A-Z0-9]', '', 'g')) STORED,
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, brand_norm, ref_norm)
);
CREATE INDEX sku_equivalences_group ON sku_equivalences (company_id, group_id);
CREATE INDEX sku_equivalences_ref ON sku_equivalences (company_id, ref_norm);

-- ------------------------------------------------------------------ grants and RLS
GRANT SELECT, INSERT, UPDATE, DELETE ON sku_families, sku_min_stock, sku_equivalences TO autolemon_app;

ALTER TABLE sku_families ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sku_families
  USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE sku_equivalences ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sku_equivalences
  USING (company_id = app_company()) WITH CHECK (company_id = app_company());
ALTER TABLE sku_min_stock ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_isolation ON sku_min_stock
  USING (company_id = app_company() AND app_wh_visible(warehouse_id))
  WITH CHECK (company_id = app_company() AND app_wh_visible(warehouse_id));
