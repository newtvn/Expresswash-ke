-- ============================================================
-- Migration 107: What a driver still has to collect.
-- ============================================================
CREATE OR REPLACE FUNCTION public.driver_orders_to_collect()
RETURNS TABLE (id UUID, tracking_code TEXT, customer_name TEXT, customer_phone TEXT, status INTEGER, total NUMERIC, paid NUMERIC, due NUMERIC)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.tracking_code, o.customer_name, o.customer_phone, o.status::INTEGER, o.total, p.paid, ROUND(o.total - p.paid, 2)
  FROM orders o CROSS JOIN LATERAL (SELECT order_paid_total(o.id) AS paid) p
  WHERE o.driver_id = auth.uid() AND is_driver() AND o.status BETWEEN 5 AND 12
    AND o.created_at > NOW() - INTERVAL '90 days' AND COALESCE(o.total, 0) - p.paid > 0
  ORDER BY o.status = 11 DESC, o.updated_at DESC
  LIMIT 100
$$;
REVOKE ALL ON FUNCTION public.driver_orders_to_collect() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_orders_to_collect() TO authenticated;
