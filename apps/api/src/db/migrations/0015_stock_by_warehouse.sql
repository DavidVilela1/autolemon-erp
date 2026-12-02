-- =============================================================================
-- Migration 0015_stock_by_warehouse — per-warehouse stock totals of one article (ADR-0036).
-- Owning module: wms. Reviewed: v0.6.19.
--
-- The product window shows "quantity in other warehouses" (owner request, 2026-12-02). Staff are
-- confined to their own warehouse by RLS, so this narrow SECURITY DEFINER function returns only
-- aggregated totals (warehouse code/name, on hand, free available) of one article, for the
-- caller's company (`app_company()`, set per transaction). No positions, locations or documents
-- of other warehouses are exposed.
-- Rollback: redeploy v0.6.18 (it does not call the function).
-- =============================================================================

CREATE FUNCTION wms_sku_stock_by_warehouse(p_sku uuid)
RETURNS TABLE (warehouse_id uuid, code text, name text, on_hand numeric, available numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT w.id, w.code, w.name,
         coalesce(sum(p.qty_on_hand), 0),
         coalesce(sum(p.qty_on_hand - p.qty_reserved) FILTER (WHERE p.stock_status = 'AVAILABLE'), 0)
    FROM warehouses w
    LEFT JOIN stock_positions p ON p.warehouse_id = w.id AND p.sku_id = p_sku AND p.company_id = w.company_id
   WHERE w.company_id = app_company() AND w.active
   GROUP BY w.id, w.code, w.name
   ORDER BY w.code
$$;
REVOKE ALL ON FUNCTION wms_sku_stock_by_warehouse(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wms_sku_stock_by_warehouse(uuid) TO autolemon_app;
