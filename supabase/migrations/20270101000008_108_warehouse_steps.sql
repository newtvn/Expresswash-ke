-- ============================================================
-- Migration 108: Warehouse steps move the items and the order together.
-- An order follows its slowest item, one step at a time, so the customer
-- never sees "ready" while something is still being washed.
-- ============================================================

-- A walk-in is already at the warehouse, so it needs no driver pickup.
CREATE OR REPLACE FUNCTION public.validate_order_status_transition()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_allowed INTEGER[];
BEGIN
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  v_allowed := CASE OLD.status
    WHEN 1 THEN ARRAY[2, 3, 13]  WHEN 2 THEN ARRAY[3, 13]   WHEN 3 THEN ARRAY[4, 5, 13]
    WHEN 4 THEN ARRAY[5, 13]     WHEN 5 THEN ARRAY[6]       WHEN 6 THEN ARRAY[7]
    WHEN 7 THEN ARRAY[8]         WHEN 8 THEN ARRAY[9, 6]    WHEN 9 THEN ARRAY[10]
    WHEN 10 THEN ARRAY[11]       WHEN 11 THEN ARRAY[12]     WHEN 12 THEN ARRAY[14]
    WHEN 13 THEN ARRAY[]::INTEGER[] WHEN 14 THEN ARRAY[]::INTEGER[] END;
  IF v_allowed IS NULL THEN
    RAISE EXCEPTION 'Unknown current status: %. Cannot determine valid transitions.', OLD.status;
  END IF;
  IF OLD.status IN (1, 2) AND OLD.order_source::TEXT = 'walkin' THEN v_allowed := v_allowed || 5; END IF;
  IF NOT NEW.status = ANY (v_allowed) THEN
    RAISE EXCEPTION 'Invalid status transition: % → %. Allowed transitions from % are: %',
      OLD.status, NEW.status, OLD.status, array_to_string(v_allowed, ', ');
  END IF;
  IF NEW.status IN (2, 3, 5) AND OLD.status = 1 THEN
    NEW.sla_deadline := NOW() + INTERVAL '48 hours';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_order_to_warehouse(p_order_id UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_status INTEGER;
  v_target INTEGER;
BEGIN
  SELECT status INTO v_status FROM orders WHERE id = p_order_id FOR UPDATE;
  SELECT MIN(CASE stage::TEXT WHEN 'intake' THEN 5 WHEN 'washing' THEN 6 WHEN 'drying' THEN 7 WHEN 'quality_check' THEN 8 ELSE 9 END)
  INTO v_target FROM warehouse_processing WHERE order_id = p_order_id;
  IF v_target IS NULL OR v_status NOT BETWEEN 5 AND 9 THEN RETURN v_status; END IF;
  IF v_status = 8 AND v_target < 8 THEN
    UPDATE orders SET status = 6, updated_at = NOW() WHERE id = p_order_id;
    v_status := 6;
  END IF;
  WHILE v_status < v_target LOOP
    v_status := v_status + 1;
    UPDATE orders SET status = v_status, updated_at = NOW() WHERE id = p_order_id;
  END LOOP;
  RETURN v_status;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_order_to_warehouse(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.take_in_item(
  p_order_id UUID, p_name TEXT, p_type TEXT, p_quantity INTEGER,
  p_notes TEXT DEFAULT NULL, p_location TEXT DEFAULT NULL, p_image_url TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_who TEXT;
  v_intake UUID;
BEGIN
  IF NOT is_warehouse_staff() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF COALESCE(TRIM(p_name), '') = '' OR COALESCE(TRIM(p_type), '') = '' THEN RAISE EXCEPTION 'Item name and type are required'; END IF;
  IF COALESCE(p_quantity, 0) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Check the quantity'; END IF;
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.status IN (1, 2) AND v_order.order_source::TEXT = 'walkin' THEN
    UPDATE orders SET status = 5, updated_at = NOW() WHERE id = p_order_id;
  ELSIF v_order.status < 5 THEN
    RAISE EXCEPTION 'The driver has not picked this order up yet';
  ELSIF v_order.status > 8 THEN
    RAISE EXCEPTION 'This order has already left cleaning';
  END IF;
  SELECT name INTO v_who FROM profiles WHERE id = auth.uid();

  INSERT INTO warehouse_intake (order_id, order_number, customer_name, item_name, item_type, quantity, condition_notes,
    warehouse_location, received_at, received_by, image_url)
  VALUES (p_order_id, v_order.tracking_code, COALESCE(v_order.customer_name, ''), TRIM(p_name), p_type, p_quantity,
    NULLIF(TRIM(p_notes), ''), NULLIF(TRIM(p_location), ''), NOW(), COALESCE(v_who, 'Warehouse'), p_image_url)
  RETURNING id INTO v_intake;
  INSERT INTO warehouse_processing (order_id, order_number, customer_name, item_name, item_type, quantity, stage, warehouse_location, started_at)
  VALUES (p_order_id, v_order.tracking_code, COALESCE(v_order.customer_name, ''), TRIM(p_name), p_type, p_quantity, 'intake',
    COALESCE(NULLIF(TRIM(p_location), ''), 'Unassigned'), NOW());
  RETURN jsonb_build_object('id', v_intake);
END;
$$;

CREATE OR REPLACE FUNCTION public.move_warehouse_item(p_item_id UUID, p_stage TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item warehouse_processing%ROWTYPE;
  v_status INTEGER;
BEGIN
  IF NOT is_warehouse_staff() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_item FROM warehouse_processing WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
  IF v_item.stage::TEXT = p_stage THEN
    RETURN jsonb_build_object('stage', p_stage, 'order_status', (SELECT status FROM orders WHERE id = v_item.order_id));
  END IF;
  IF (v_item.stage::TEXT, p_stage) NOT IN (('intake', 'washing'), ('washing', 'drying'), ('drying', 'quality_check')) THEN
    RAISE EXCEPTION 'An item moves one stage at a time, and only the quality check makes it ready';
  END IF;
  UPDATE warehouse_processing SET stage = p_stage::processing_stage, updated_at = NOW() WHERE id = p_item_id;
  v_status := sync_order_to_warehouse(v_item.order_id);
  RETURN jsonb_build_object('stage', p_stage, 'order_status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_quality_check(p_item_id UUID, p_passed BOOLEAN, p_notes TEXT DEFAULT NULL, p_issues TEXT[] DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item warehouse_processing%ROWTYPE;
  v_status INTEGER;
BEGIN
  IF NOT is_warehouse_staff() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_item FROM warehouse_processing WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
  IF v_item.stage::TEXT <> 'quality_check' THEN RAISE EXCEPTION 'This item is not waiting for a quality check'; END IF;
  IF NOT p_passed AND COALESCE(TRIM(p_notes), '') = '' AND COALESCE(CARDINALITY(p_issues), 0) = 0 THEN
    RAISE EXCEPTION 'Say what must be cleaned again';
  END IF;
  INSERT INTO quality_checks (item_id, order_id, passed, notes, checked_by, checked_at, issues)
  VALUES (p_item_id, v_item.order_id::TEXT, p_passed, NULLIF(TRIM(p_notes), ''),
    COALESCE((SELECT name FROM profiles WHERE id = auth.uid()), 'Warehouse'), NOW(), p_issues);
  UPDATE warehouse_processing SET stage = CASE WHEN p_passed THEN 'ready_for_dispatch' ELSE 'washing' END::processing_stage, updated_at = NOW()
  WHERE id = p_item_id;
  v_status := sync_order_to_warehouse(v_item.order_id);
  RETURN jsonb_build_object('order_status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_delivery_driver(p_order_id UUID, p_driver_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_driver profiles%ROWTYPE;
BEGIN
  IF NOT is_warehouse_staff() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_driver FROM profiles WHERE id = p_driver_id AND role::TEXT = 'driver' AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver not found'; END IF;
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.status NOT IN (9, 10) THEN RAISE EXCEPTION 'This order is not waiting for delivery'; END IF;
  UPDATE orders SET driver_id = v_driver.id, driver_name = v_driver.name, driver_phone = v_driver.phone,
    driver_started_at = NULL, updated_at = NOW()
  WHERE id = p_order_id;
  UPDATE warehouse_dispatch SET assigned_driver = v_driver.name WHERE order_id = p_order_id;
  IF NOT FOUND THEN
    INSERT INTO warehouse_dispatch (order_id, order_number, customer_name, zone, items, total_items, ready_since, assigned_driver)
    SELECT p_order_id, v_order.tracking_code, COALESCE(v_order.customer_name, ''), COALESCE(v_order.zone, 'Unassigned'),
      ARRAY_AGG(FORMAT('%s x%s', item_name, quantity) ORDER BY item_name), SUM(quantity)::INTEGER, NOW(), v_driver.name
    FROM warehouse_processing WHERE order_id = p_order_id HAVING COUNT(*) > 0;
  END IF;
  IF v_order.status = 10 THEN PERFORM ensure_route_stop(p_order_id, 'delivery'); END IF;
  RETURN jsonb_build_object('driver', v_driver.name);
END;
$$;

DO $$
DECLARE v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['take_in_item(uuid,text,text,integer,text,text,text)', 'move_warehouse_item(uuid,text)',
    'record_quality_check(uuid,boolean,text,text[])', 'assign_delivery_driver(uuid,uuid)'] LOOP
    EXECUTE FORMAT('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', v_fn);
    EXECUTE FORMAT('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', v_fn);
  END LOOP;
END $$;
