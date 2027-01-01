-- A delivery sent out from the warehouse joins a route the driver still has open.
CREATE OR REPLACE FUNCTION public.dispatch_warehouse_order(p_order_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_warehouse_staff() THEN
    RAISE EXCEPTION 'Warehouse staff access required' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status <> 9 THEN
    RAISE EXCEPTION 'Order must be ready for dispatch' USING ERRCODE = '22023';
  END IF;

  IF v_order.driver_id IS NULL THEN
    RAISE EXCEPTION 'Assign a driver before dispatching' USING ERRCODE = '22023';
  END IF;

  UPDATE public.warehouse_dispatch
  SET scheduled_delivery = now(),
      assigned_driver = COALESCE(v_order.driver_name, assigned_driver)
  WHERE order_id = p_order_id;

  IF NOT FOUND THEN
    INSERT INTO public.warehouse_dispatch (
      order_id,
      order_number,
      customer_name,
      zone,
      items,
      total_items,
      ready_since,
      assigned_driver,
      scheduled_delivery
    )
    SELECT
      v_order.id,
      v_order.tracking_code,
      v_order.customer_name,
      v_order.zone,
      array_agg(format('%s x%s', wp.item_name, wp.quantity) ORDER BY wp.item_name),
      sum(wp.quantity)::INTEGER,
      now(),
      v_order.driver_name,
      now()
    FROM public.warehouse_processing AS wp
    WHERE wp.order_id = v_order.id
    GROUP BY v_order.id, v_order.tracking_code, v_order.customer_name,
             v_order.zone, v_order.driver_name;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No warehouse processing record found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  -- Opens a new route for the day when the driver's earlier one is finished.
  PERFORM public.ensure_route_stop(p_order_id, 'delivery');

  UPDATE public.orders
  SET status = 10,
      updated_at = now()
  WHERE id = v_order.id
    AND status = 9;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order status changed before dispatch' USING ERRCODE = '40001';
  END IF;

  RETURN TRUE;
END;
$function$;
