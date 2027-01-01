-- ============================================================
-- Migration 102: Orders priced, accepted, measured and paid on the server
-- ============================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS express_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS promo_code TEXT,
  ADD COLUMN IF NOT EXISTS driver_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS measured_at TIMESTAMPTZ;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'order_created', 'driver_assigned', 'pickup_scheduled', 'picked_up', 'in_processing',
  'ready_for_delivery', 'out_for_delivery', 'delivered', 'price_updated', 'general',
  'driver_on_the_way', 'payment_received', 'order_cancelled', 'cash_handin',
  'receipt', 'approval', 'finance'));

CREATE INDEX IF NOT EXISTS idx_orders_unassigned ON public.orders (pickup_date) WHERE driver_id IS NULL AND status IN (1, 2);

-- ---------- Small helpers ----------
CREATE OR REPLACE FUNCTION public.nairobi_today()
RETURNS DATE LANGUAGE sql STABLE AS $$ SELECT (NOW() AT TIME ZONE 'Africa/Nairobi')::DATE $$;

CREATE OR REPLACE FUNCTION public.order_paid_total(p_order_id UUID)
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ROUND(COALESCE(SUM(amount), 0), 2) FROM payments WHERE order_id = p_order_id AND status::TEXT = 'completed'
$$;

CREATE OR REPLACE FUNCTION public.notify_user(
  p_user UUID, p_type TEXT, p_title TEXT, p_message TEXT, p_order_id UUID DEFAULT NULL, p_tracking_code TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO notifications (user_id, type, title, message, order_id, tracking_code, read, created_at)
  SELECT p_user, p_type, p_title, p_message, p_order_id, p_tracking_code, FALSE, NOW() WHERE p_user IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION public.notify_roles(p_roles TEXT[], p_type TEXT, p_title TEXT, p_message TEXT, p_order_id UUID DEFAULT NULL)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO notifications (user_id, type, title, message, order_id, read, created_at)
  SELECT id, p_type, p_title, p_message, p_order_id, FALSE, NOW()
  FROM profiles WHERE role::TEXT = ANY (p_roles) AND is_active
$$;

-- ---------- Status steps ----------
-- A driver can accept a new order in one step, and collect it in one step.
DO $$
DECLARE v_def TEXT; v_new TEXT;
BEGIN
  v_def := pg_get_functiondef('public.validate_order_status_transition()'::regprocedure);
  v_new := replace(v_def, '"1":  [2, 13]', '"1":  [2, 3, 13]');
  v_new := replace(v_new, '"3":  [4, 13]', '"3":  [4, 5, 13]');
  v_new := replace(v_new, 'IF NEW.status = 2 AND OLD.status = 1 THEN', 'IF NEW.status IN (2, 3) AND OLD.status = 1 THEN');
  IF length(v_new) <= length(v_def) + 10 THEN RAISE EXCEPTION 'status steps were not updated'; END IF;
  EXECUTE v_new;

  -- The express fee comes from the price settings.
  v_def := pg_get_functiondef('public.calculate_order_pricing(jsonb,text,text,uuid,text)'::regprocedure);
  v_new := replace(v_def, 'v_express_surcharge := 500;', 'v_express_surcharge := express_fee_setting();');
  v_new := replace(v_new, 'COALESCE((v_item->>''quantity'')::INTEGER, 1);', 'LEAST(GREATEST(COALESCE((v_item->>''quantity'')::INTEGER, 1), 1), 500);');
  IF v_new = v_def OR position('express_fee_setting' IN v_new) = 0 THEN RAISE EXCEPTION 'pricing was not updated'; END IF;
  EXECUTE v_new;
END $$;

CREATE OR REPLACE FUNCTION public.express_fee_setting()
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT (config->>'expressFee')::NUMERIC FROM system_config WHERE id = 'pricing'), 500)
$$;

-- ---------- Place an order ----------
CREATE OR REPLACE FUNCTION public.place_order(p_order JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  v_admin BOOLEAN := is_admin();
  v_customer UUID;
  v_profile profiles%ROWTYPE;
  v_price JSONB;
  v_order orders%ROWTYPE;
  v_code TEXT;
  v_items JSONB := p_order->'items';
  v_service TEXT := COALESCE(NULLIF(p_order->>'service_type', ''), 'standard');
  v_promo promotions%ROWTYPE;
  v_min NUMERIC;
  v_pickup DATE;
  v_request TEXT := NULLIF(p_order->>'request_id', '');
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in to place an order' USING ERRCODE = '42501'; END IF;
  IF COALESCE(jsonb_typeof(v_items), '') <> 'array' OR jsonb_array_length(v_items) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Add between 1 and 50 items';
  END IF;
  IF v_service NOT IN ('standard', 'express') THEN RAISE EXCEPTION 'Choose standard or express'; END IF;
  IF COALESCE(TRIM(p_order->>'pickup_address'), '') = '' THEN RAISE EXCEPTION 'Add the pickup address'; END IF;
  IF COALESCE(TRIM(p_order->>'zone'), '') = '' THEN RAISE EXCEPTION 'Choose your area'; END IF;
  v_pickup := (p_order->>'pickup_date')::DATE;
  IF v_pickup IS NULL OR v_pickup < nairobi_today() THEN RAISE EXCEPTION 'Choose a pickup date from today onwards'; END IF;

  -- The office may order for a registered customer or for a walk-in.
  IF v_admin AND p_order ? 'customer_name' THEN
    v_customer := NULLIF(p_order->>'customer_id', '')::UUID;
  ELSE
    v_customer := v_me;
  END IF;

  -- Pressing the button twice returns the first order.
  IF v_request IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_request, 1));
    SELECT * INTO v_order FROM orders WHERE request_id = v_request AND placed_by = v_me;
    IF FOUND THEN RETURN to_jsonb(v_order); END IF;
  END IF;

  IF v_customer IS NOT NULL THEN
    SELECT * INTO v_profile FROM profiles WHERE id = v_customer AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer account not found'; END IF;
  END IF;

  v_price := calculate_order_pricing(v_items, p_order->>'zone', NULLIF(p_order->>'promo_code', ''), v_customer, v_service);

  SELECT (config->>'minimumOrder')::NUMERIC INTO v_min FROM system_config WHERE id = 'pricing';
  IF NOT v_admin AND v_min IS NOT NULL AND (v_price->>'subtotal')::NUMERIC < v_min THEN
    RAISE EXCEPTION 'The smallest order is KES %', v_min;
  END IF;

  LOOP
    v_code := 'EW-' || TO_CHAR(nairobi_today(), 'YYYY') || '-'
      || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM orders WHERE tracking_code = v_code);
  END LOOP;

  INSERT INTO orders (
    tracking_code, customer_id, customer_name, customer_phone, status, pickup_date, estimated_delivery,
    zone, pickup_address, pickup_lat, pickup_lng, notes, service_type, order_source,
    subtotal, delivery_fee, express_fee, discount, promo_code, vat, total, request_id, placed_by
  ) VALUES (
    v_code, v_customer,
    CASE WHEN v_admin THEN COALESCE(NULLIF(TRIM(p_order->>'customer_name'), ''), v_profile.name) ELSE v_profile.name END,
    COALESCE(CASE WHEN v_admin THEN NULLIF(TRIM(p_order->>'customer_phone'), '') END, v_profile.phone),
    1, v_pickup::TEXT, NULLIF(p_order->>'estimated_delivery', ''),
    TRIM(p_order->>'zone'), LEFT(TRIM(p_order->>'pickup_address'), 500),
    (p_order->>'pickup_lat')::DOUBLE PRECISION, (p_order->>'pickup_lng')::DOUBLE PRECISION,
    LEFT(NULLIF(TRIM(p_order->>'notes'), ''), 1000), v_service,
    CASE WHEN v_admin THEN COALESCE(NULLIF(p_order->>'order_source', ''), 'app') ELSE 'app' END,
    (v_price->>'subtotal')::NUMERIC, (v_price->>'delivery_fee')::NUMERIC,
    (v_price->>'express_surcharge')::NUMERIC, (v_price->>'discount')::NUMERIC,
    CASE WHEN (v_price->>'discount')::NUMERIC > 0 THEN UPPER(p_order->>'promo_code') END,
    (v_price->>'vat_amount')::NUMERIC, (v_price->>'total')::NUMERIC, v_request, v_me
  ) RETURNING * INTO v_order;

  PERFORM write_order_items(v_order.id, v_items, v_price->'items');

  IF v_order.discount > 0 THEN
    SELECT * INTO v_promo FROM promotions WHERE code = v_order.promo_code FOR UPDATE;
    IF v_promo.usage_limit IS NOT NULL AND COALESCE(v_promo.times_used, 0) >= v_promo.usage_limit THEN
      RAISE EXCEPTION 'This code has been used up';
    END IF;
    UPDATE promotions SET times_used = COALESCE(times_used, 0) + 1 WHERE id = v_promo.id;
    IF v_customer IS NOT NULL THEN
      INSERT INTO promotion_usage (promotion_id, customer_id, order_id, discount_applied)
      VALUES (v_promo.id, v_customer, v_order.id, v_order.discount);
    END IF;
  END IF;

  IF v_customer IS NOT NULL THEN
    UPDATE profiles SET total_orders = COALESCE(total_orders, 0) + 1 WHERE id = v_customer;
    PERFORM notify_user(v_customer, 'order_created', 'Order placed',
      'We have your order ' || v_code || '. Pickup is set for ' || TO_CHAR(v_pickup, 'FMDD Mon YYYY') || '.', v_order.id, v_code);
  END IF;
  PERFORM notify_roles(ARRAY['admin', 'super_admin'], 'order_created', 'New order',
    v_code || ' from ' || v_order.customer_name || ' in ' || v_order.zone || ', KES ' || TO_CHAR(v_order.total, 'FM999,999,990') || '.', v_order.id);

  RETURN to_jsonb(v_order);
END;
$$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS request_id TEXT,
  ADD COLUMN IF NOT EXISTS placed_by UUID;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_request ON public.orders (placed_by, request_id) WHERE request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.write_order_items(p_order_id UUID, p_items JSONB, p_priced JSONB)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM order_items WHERE order_id = p_order_id;
  INSERT INTO order_items (order_id, name, quantity, item_type, length_inches, width_inches, unit_price, total_price)
  SELECT p_order_id, LEFT(COALESCE(NULLIF(TRIM(i.v->>'name'), ''), INITCAP(p.v->>'item_type')), 120),
    (p.v->>'quantity')::INT, p.v->>'item_type', (p.v->>'length_inches')::NUMERIC, (p.v->>'width_inches')::NUMERIC,
    (p.v->>'unit_price')::NUMERIC, (p.v->>'total')::NUMERIC
  FROM jsonb_array_elements(p_priced) WITH ORDINALITY p(v, n)
  JOIN jsonb_array_elements(p_items) WITH ORDINALITY i(v, n) USING (n);
$$;

-- ---------- Public tracking ----------
-- Anyone with the code sees progress only: no address, phone or price.
CREATE OR REPLACE FUNCTION public.track_order(p_code TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'tracking_code', o.tracking_code, 'status', o.status, 'zone', o.zone,
    'service_type', o.service_type, 'pickup_date', o.pickup_date, 'estimated_delivery', o.estimated_delivery,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'driver_first_name', CASE WHEN o.status IN (3, 4, 11) THEN split_part(COALESCE(o.driver_name, ''), ' ', 1) END,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity)) FROM order_items i WHERE i.order_id = o.id), '[]'),
    'history', COALESCE((SELECT jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.created_at) ORDER BY h.created_at)
                         FROM order_status_history h WHERE h.order_id = o.id), '[]'))
  FROM orders o
  WHERE LENGTH(TRIM(p_code)) >= 12 AND o.tracking_code = UPPER(TRIM(p_code))
$$;

-- ---------- Driver: available work, accept, set off, measure ----------
CREATE OR REPLACE FUNCTION public.list_available_pickups()
RETURNS TABLE (id UUID, tracking_code TEXT, zone TEXT, pickup_date TEXT, service_type TEXT, item_count BIGINT, area TEXT, same_zone BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.tracking_code, o.zone, o.pickup_date, o.service_type,
    (SELECT COALESCE(SUM(quantity), 0) FROM order_items i WHERE i.order_id = o.id),
    split_part(COALESCE(o.pickup_address, ''), ',', 1),
    LOWER(o.zone) = LOWER(COALESCE(p.zone, ''))
  FROM orders o CROSS JOIN profiles p
  WHERE p.id = auth.uid() AND is_driver() AND o.driver_id IS NULL AND o.status IN (1, 2)
  ORDER BY (LOWER(o.zone) = LOWER(COALESCE(p.zone, ''))) DESC, o.service_type = 'express' DESC, o.pickup_date, o.created_at
  LIMIT 100
$$;

CREATE OR REPLACE FUNCTION public.ensure_route_stop(p_order_id UUID, p_type route_stop_type)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_route UUID;
  v_day TEXT;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  IF v_order.driver_id IS NULL THEN RETURN; END IF;
  -- A new driver takes over the work that is still open.
  UPDATE route_stops s SET status = 'skipped' FROM driver_routes r
  WHERE r.id = s.route_id AND s.order_id = p_order_id::TEXT AND s.type = p_type
    AND s.status = 'pending' AND r.driver_id <> v_order.driver_id;
  IF EXISTS (SELECT 1 FROM route_stops s JOIN driver_routes r ON r.id = s.route_id
             WHERE s.order_id = p_order_id::TEXT AND s.type = p_type AND s.status = 'pending' AND r.driver_id = v_order.driver_id) THEN
    RETURN;
  END IF;
  v_day := CASE WHEN p_type = 'pickup' THEN GREATEST(COALESCE(v_order.pickup_date, ''), nairobi_today()::TEXT) ELSE nairobi_today()::TEXT END;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_order.driver_id::TEXT || v_day, 2));
  SELECT id INTO v_route FROM driver_routes
  WHERE driver_id = v_order.driver_id AND date = v_day AND status <> 'completed' ORDER BY created_at LIMIT 1;
  IF v_route IS NULL THEN
    INSERT INTO driver_routes (driver_id, date, zone, status) VALUES (v_order.driver_id, v_day, v_order.zone, 'planned') RETURNING id INTO v_route;
  END IF;
  INSERT INTO route_stops (route_id, order_id, customer_name, address, type, scheduled_time, status, sort_order)
  VALUES (v_route, p_order_id::TEXT, v_order.customer_name, COALESCE(v_order.pickup_address, v_order.zone), p_type,
    v_day, 'pending', (SELECT COUNT(*) FROM route_stops WHERE route_id = v_route));
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_order_driver(p_order_id UUID, p_driver_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_driver profiles%ROWTYPE;
BEGIN
  IF NOT (is_admin() OR (is_driver() AND p_driver_id = auth.uid())) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_driver FROM profiles WHERE id = p_driver_id AND role::TEXT = 'driver' AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver not found'; END IF;
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.status >= 12 THEN RAISE EXCEPTION 'This order is closed'; END IF;
  IF NOT is_admin() THEN
    IF v_order.driver_id = p_driver_id THEN RETURN jsonb_build_object('success', true, 'order_id', v_order.id, 'tracking_code', v_order.tracking_code); END IF;
    IF v_order.driver_id IS NOT NULL OR v_order.status NOT IN (1, 2) THEN
      RAISE EXCEPTION 'Another driver has taken this order';
    END IF;
  END IF;

  UPDATE orders SET driver_id = v_driver.id, driver_name = v_driver.name, driver_phone = v_driver.phone,
    status = CASE WHEN status IN (1, 2) THEN 3 ELSE status END, driver_started_at = NULL, updated_at = NOW()
  WHERE id = p_order_id RETURNING * INTO v_order;
  IF v_order.status IN (3, 4) THEN PERFORM ensure_route_stop(p_order_id, 'pickup'); END IF;
  IF v_order.status IN (10, 11) THEN PERFORM ensure_route_stop(p_order_id, 'delivery'); END IF;
  RETURN jsonb_build_object('success', true, 'order_id', v_order.id, 'tracking_code', v_order.tracking_code);
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_order(p_order_id UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT assign_order_driver(p_order_id, auth.uid())
$$;

-- "I am on my way": starts the live map for this customer.
CREATE OR REPLACE FUNCTION public.start_own_stop(p_stop_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_stop route_stops%ROWTYPE;
  v_order orders%ROWTYPE;
BEGIN
  SELECT s.* INTO v_stop FROM route_stops s JOIN driver_routes r ON r.id = s.route_id
  WHERE s.id = p_stop_id AND s.status = 'pending' AND r.driver_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'This stop is not on your route'; END IF;
  SELECT * INTO v_order FROM orders WHERE id::TEXT = v_stop.order_id FOR UPDATE;
  IF v_order.driver_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'This order has moved to another driver'; END IF;
  UPDATE driver_routes SET status = 'in_progress' WHERE id = v_stop.route_id AND status = 'planned';

  IF v_stop.type = 'delivery' THEN
    IF v_order.status NOT IN (10, 11) THEN RAISE EXCEPTION 'This order is not ready for delivery'; END IF;
    UPDATE orders SET status = 11, driver_started_at = NOW(), updated_at = NOW() WHERE id = v_order.id;
  ELSE
    IF v_order.status NOT IN (3, 4) THEN RAISE EXCEPTION 'This order is not waiting for pickup'; END IF;
    UPDATE orders SET driver_started_at = NOW(), updated_at = NOW() WHERE id = v_order.id;
    IF v_order.driver_started_at IS NULL THEN
      PERFORM notify_user(v_order.customer_id, 'driver_on_the_way', 'Your driver is on the way',
        split_part(v_order.driver_name, ' ', 1) || ' is coming to collect order ' || v_order.tracking_code || '. Follow along on the map.',
        v_order.id, v_order.tracking_code);
    END IF;
  END IF;
  RETURN jsonb_build_object('success', true);
END;
$$;

-- Measured at the door. The price is worked out again from the real sizes,
-- keeping the discount and fees that the customer was given.
CREATE OR REPLACE FUNCTION public.pick_up_order(p_order_id UUID, p_items JSONB DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_price JSONB;
  v_promo promotions%ROWTYPE;
  v_sub NUMERIC; v_discount NUMERIC := 0; v_vat NUMERIC; v_total NUMERIC;
  v_old_total NUMERIC;
  v_repriced BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT (is_admin() OR (is_driver() AND v_order.driver_id = auth.uid())) THEN
    RAISE EXCEPTION 'This order is not on your route' USING ERRCODE = '42501';
  END IF;
  IF v_order.status >= 5 THEN
    IF v_order.status = 5 THEN RETURN jsonb_build_object('success', true, 'total', v_order.total, 'repriced', false); END IF;
    RAISE EXCEPTION 'This order has already been collected';
  END IF;
  v_old_total := v_order.total;

  -- A price that has been paid stays as it is.
  IF p_items IS NOT NULL AND jsonb_array_length(p_items) > 0 AND order_paid_total(p_order_id) = 0 THEN
    v_price := calculate_order_pricing(p_items, v_order.zone, NULL, NULL, 'standard');
    v_sub := (v_price->>'subtotal')::NUMERIC;
    IF v_order.promo_code IS NOT NULL THEN
      SELECT * INTO v_promo FROM promotions WHERE code = v_order.promo_code;
      IF v_promo.discount_type = 'percentage' THEN
        v_discount := LEAST(ROUND(v_sub * v_promo.discount_value / 100), COALESCE(v_promo.max_discount_amount, v_sub));
      ELSE
        v_discount := LEAST(COALESCE(v_promo.discount_value, v_order.discount), v_sub);
      END IF;
    END IF;
    v_vat := ROUND((v_sub - v_discount + COALESCE(v_order.delivery_fee, 0) + v_order.express_fee) * 0.16);
    v_total := v_sub - v_discount + COALESCE(v_order.delivery_fee, 0) + v_order.express_fee + v_vat;
    PERFORM write_order_items(p_order_id, p_items, v_price->'items');
    UPDATE orders SET subtotal = v_sub, discount = v_discount, vat = v_vat, total = v_total, measured_at = NOW()
    WHERE id = p_order_id;
    v_repriced := v_total IS DISTINCT FROM v_old_total;
  ELSE
    v_total := v_old_total;
  END IF;

  UPDATE orders SET status = 5, driver_started_at = NULL, updated_at = NOW() WHERE id = p_order_id;
  UPDATE route_stops SET status = 'completed', completed_time = NOW()::TEXT
  WHERE order_id = p_order_id::TEXT AND type = 'pickup' AND status = 'pending';
  UPDATE driver_routes r SET status = 'completed'
  WHERE r.driver_id = v_order.driver_id AND r.status <> 'completed'
    AND EXISTS (SELECT 1 FROM route_stops s WHERE s.route_id = r.id AND s.order_id = p_order_id::TEXT)
    AND NOT EXISTS (SELECT 1 FROM route_stops s WHERE s.route_id = r.id AND s.status = 'pending');

  IF v_repriced THEN
    PERFORM notify_user(v_order.customer_id, 'price_updated', 'Price confirmed after measuring',
      'Order ' || v_order.tracking_code || ' is now KES ' || TO_CHAR(v_total, 'FM999,999,990')
      || ' (it was KES ' || TO_CHAR(v_old_total, 'FM999,999,990') || ').', v_order.id, v_order.tracking_code);
  END IF;
  RETURN jsonb_build_object('success', true, 'total', v_total, 'previous_total', v_old_total, 'repriced', v_repriced);
END;
$$;

-- ---------- Payment status on the order ----------
CREATE OR REPLACE FUNCTION public.update_order_payment_status()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_paid NUMERIC;
BEGIN
  IF NEW.order_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.status = OLD.status) THEN RETURN NEW; END IF;
  SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_paid := order_paid_total(NEW.order_id);

  IF NEW.status::TEXT = 'completed' THEN
    UPDATE orders SET payment_status = CASE WHEN v_paid >= COALESCE(total, 0) THEN 'paid' ELSE 'partial' END,
      payment_method = NEW.method, status = CASE WHEN status = 1 THEN 2 ELSE status END, updated_at = NOW()
    WHERE id = NEW.order_id;
    PERFORM notify_user(v_order.customer_id, 'payment_received', 'Payment received',
      'We received KES ' || TO_CHAR(NEW.amount, 'FM999,999,990') || ' for order ' || v_order.tracking_code || '. Thank you.',
      v_order.id, v_order.tracking_code);
  ELSIF NEW.status::TEXT = 'failed' AND v_paid = 0 THEN
    UPDATE orders SET payment_status = 'failed' WHERE id = NEW.order_id;
  ELSIF NEW.status::TEXT = 'refunded' THEN
    UPDATE orders SET payment_status = CASE WHEN v_paid = 0 THEN 'refunded' ELSE 'partial' END WHERE id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trigger_update_order_on_payment ON public.payments;
CREATE TRIGGER trigger_update_order_on_payment
  AFTER INSERT OR UPDATE OF status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.update_order_payment_status();

-- One confirmation for each completed payment, whatever the method.
CREATE OR REPLACE FUNCTION public.notify_on_payment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name TEXT; v_email TEXT; v_phone TEXT; v_customer UUID;
  v_order TEXT; v_invoice TEXT; v_method TEXT;
  v_tpl notification_templates%ROWTYPE;
  v_body TEXT; v_subject TEXT;
  v_prefs notification_preferences%ROWTYPE;
BEGIN
  IF NEW.status::TEXT <> 'completed' OR (TG_OP = 'UPDATE' AND OLD.status::TEXT = 'completed') THEN RETURN NEW; END IF;

  SELECT COALESCE(NEW.customer_id, o.customer_id, i.customer_id), COALESCE(o.customer_name, i.customer_name, NEW.customer_name),
    COALESCE(i.customer_email, p.email), COALESCE(o.customer_phone, p.phone), o.tracking_code, i.invoice_number
  INTO v_customer, v_name, v_email, v_phone, v_order, v_invoice
  FROM (SELECT 1) one
  LEFT JOIN orders o ON o.id = NEW.order_id
  LEFT JOIN LATERAL (SELECT * FROM invoices x WHERE x.id = NEW.invoice_id OR (NEW.invoice_id IS NULL AND x.order_id = NEW.order_id)
                     ORDER BY x.created_at DESC LIMIT 1) i ON TRUE
  LEFT JOIN profiles p ON p.id = COALESCE(NEW.customer_id, o.customer_id, i.customer_id);

  v_method := CASE NEW.method::TEXT WHEN 'mpesa' THEN 'M-Pesa' WHEN 'cash' THEN 'Cash' WHEN 'card' THEN 'Card'
    WHEN 'bank_transfer' THEN 'Bank transfer' WHEN 'qr_code' THEN 'QR code' ELSE 'Payment' END;
  SELECT * INTO v_prefs FROM notification_preferences WHERE profile_id = v_customer;

  FOR v_tpl IN SELECT * FROM notification_templates WHERE name = 'Payment Confirmation' AND is_active LOOP
    CONTINUE WHEN v_tpl.channel::TEXT = 'email' AND (v_email IS NULL OR NOT COALESCE(v_prefs.email_enabled, TRUE));
    CONTINUE WHEN v_tpl.channel::TEXT = 'sms' AND (v_phone IS NULL OR NOT COALESCE(v_prefs.sms_enabled, TRUE));
    CONTINUE WHEN v_tpl.channel::TEXT NOT IN ('email', 'sms');
    v_body := v_tpl.body;
    v_body := REPLACE(v_body, '{{customerName}}', COALESCE(v_name, 'Customer'));
    v_body := REPLACE(v_body, '{{amount}}', TO_CHAR(NEW.amount, 'FM999,999,990'));
    v_body := REPLACE(v_body, '{{orderNumber}}', COALESCE(v_order, ''));
    v_body := REPLACE(v_body, '{{invoiceNumber}}', COALESCE(v_invoice, v_order, ''));
    v_body := REPLACE(v_body, '{{paymentMethod}}', v_method);
    v_subject := REPLACE(COALESCE(v_tpl.subject, 'Payment received'), '{{invoiceNumber}}', COALESCE(v_invoice, v_order, ''));
    INSERT INTO notification_history (recipient_id, recipient_name, recipient_contact, channel, template_id, template_name, subject, body, status)
    VALUES (COALESCE(v_customer::TEXT, ''), COALESCE(v_name, 'Customer'),
      CASE WHEN v_tpl.channel::TEXT = 'email' THEN v_email ELSE v_phone END,
      v_tpl.channel, v_tpl.id, v_tpl.name, CASE WHEN v_tpl.channel::TEXT = 'email' THEN v_subject END, v_body, 'pending');
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'payment message skipped for %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_notify_on_payment ON public.payments;
CREATE TRIGGER trg_notify_on_payment
  AFTER INSERT OR UPDATE OF status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_payment();

-- ---------- Cash at the door ----------
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS request_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_request ON public.payments (recorded_by, request_id) WHERE request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.collect_cash(p_order_id UUID, p_amount NUMERIC, p_request_id TEXT, p_notes TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_due NUMERIC;
  v_payment payments%ROWTYPE;
  v_claims TEXT := current_setting('request.jwt.claims', TRUE);
  v_me UUID := auth.uid();
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT (is_admin() OR (is_driver() AND v_order.driver_id = v_me)) THEN
    RAISE EXCEPTION 'This order is not on your route' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_request_id, '') = '' THEN RAISE EXCEPTION 'Request id is required'; END IF;
  SELECT * INTO v_payment FROM payments WHERE recorded_by = v_me::TEXT AND request_id = p_request_id;
  IF NOT FOUND THEN
    IF v_order.status NOT BETWEEN 5 AND 12 THEN RAISE EXCEPTION 'Collect the items before taking cash'; END IF;
    v_due := ROUND(COALESCE(v_order.total, 0) - order_paid_total(p_order_id), 2);
    IF ROUND(COALESCE(p_amount, 0), 2) <= 0 THEN RAISE EXCEPTION 'Enter the amount received'; END IF;
    IF p_amount > v_due THEN RAISE EXCEPTION 'Only KES % is still owed on this order', v_due; END IF;

    -- The posting functions run as the payment service.
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'service_role', 'sub', v_me)::TEXT, TRUE);
    INSERT INTO payments (order_id, amount, method, status, completed_at, customer_id, customer_name, phone_number,
      recorded_by, reference, notes, provider, business, request_id)
    VALUES (p_order_id, ROUND(p_amount, 2), 'cash', 'completed', NOW(), v_order.customer_id, v_order.customer_name,
      v_order.customer_phone, v_me::TEXT, 'CASH-' || v_order.tracking_code, LEFT(p_notes, 500), 'cash', 'expresswash', p_request_id)
    RETURNING * INTO v_payment;
    PERFORM set_config('request.jwt.claims', COALESCE(v_claims, ''), TRUE);
  END IF;
  RETURN jsonb_build_object('success', true, 'payment_id', v_payment.id, 'amount', v_payment.amount,
    'outstanding', ROUND(v_order.total - order_paid_total(p_order_id), 2));
END;
$$;

-- Cash handed to the office, paid into the till or banked.
CREATE TABLE IF NOT EXISTS public.cash_handins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID NOT NULL REFERENCES public.profiles(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('office', 'mpesa', 'bank')),
  reference TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  decision_note TEXT,
  posted_journal_entry_id UUID REFERENCES public.ledger_journal_entries(id),
  UNIQUE (driver_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_cash_handins_status ON public.cash_handins (status, created_at DESC);
ALTER TABLE public.cash_handins ENABLE ROW LEVEL SECURITY;
CREATE POLICY cash_handins_read ON public.cash_handins FOR SELECT TO authenticated
  USING (driver_id = auth.uid() OR accounting_can_see_business('expresswash'));
REVOKE INSERT, UPDATE, DELETE ON public.cash_handins FROM anon, authenticated;

DROP FUNCTION IF EXISTS public.get_driver_cash_summary(UUID, DATE);
CREATE FUNCTION public.get_driver_cash_summary(p_driver_id UUID, p_day DATE DEFAULT NULL)
RETURNS TABLE (total_collected NUMERIC, remitted NUMERIC, to_remit NUMERIC, waiting NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_day DATE := COALESCE(p_day, nairobi_today());
  v_all NUMERIC; v_confirmed NUMERIC;
BEGIN
  IF p_driver_id IS DISTINCT FROM auth.uid() AND NOT accounting_can_see_business('expresswash') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(SUM(amount), 0), COALESCE(SUM(amount) FILTER (WHERE (created_at AT TIME ZONE 'Africa/Nairobi')::DATE = v_day), 0)
    INTO v_all, total_collected
  FROM payments WHERE recorded_by = p_driver_id::TEXT AND method = 'cash' AND status::TEXT = 'completed';
  SELECT COALESCE(SUM(amount) FILTER (WHERE status = 'confirmed'), 0),
         COALESCE(SUM(amount) FILTER (WHERE status = 'confirmed' AND (decided_at AT TIME ZONE 'Africa/Nairobi')::DATE = v_day), 0),
         COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0)
    INTO v_confirmed, remitted, waiting
  FROM cash_handins WHERE driver_id = p_driver_id;
  to_remit := v_all - v_confirmed - waiting;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.hand_in_cash(p_amount NUMERIC, p_method TEXT, p_request_id TEXT, p_reference TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  v_due NUMERIC;
  v_row cash_handins%ROWTYPE;
BEGIN
  IF NOT is_driver() THEN RAISE EXCEPTION 'Driver access required' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_me::TEXT, 3));
  SELECT * INTO v_row FROM cash_handins WHERE driver_id = v_me AND request_id = p_request_id;
  IF NOT FOUND THEN
    SELECT to_remit INTO v_due FROM get_driver_cash_summary(v_me);
    IF ROUND(COALESCE(p_amount, 0), 2) <= 0 THEN RAISE EXCEPTION 'Enter the amount'; END IF;
    IF p_amount > v_due THEN RAISE EXCEPTION 'You are holding KES %', v_due; END IF;
    IF p_method IN ('mpesa', 'bank') AND COALESCE(TRIM(p_reference), '') = '' THEN
      RAISE EXCEPTION 'Add the M-Pesa or bank reference';
    END IF;
    INSERT INTO cash_handins (driver_id, amount, method, reference, note, request_id)
    VALUES (v_me, ROUND(p_amount, 2), p_method, NULLIF(TRIM(p_reference), ''), LEFT(p_note, 500), p_request_id)
    RETURNING * INTO v_row;
    PERFORM notify_roles(ARRAY['admin', 'super_admin', 'finance'], 'cash_handin', 'Cash handed in',
      (SELECT name FROM profiles WHERE id = v_me) || ' handed in KES ' || TO_CHAR(v_row.amount, 'FM999,999,990') || '. Please confirm it.');
  END IF;
  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_cash_handin(p_id UUID, p_confirm BOOLEAN, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row cash_handins%ROWTYPE;
  v_entry UUID;
BEGIN
  IF NOT accounting_can_see_business('expresswash') THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_row FROM cash_handins WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hand-in not found'; END IF;
  IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'This hand-in was already %', v_row.status; END IF;
  IF v_row.driver_id = auth.uid() THEN RAISE EXCEPTION 'Someone else must confirm your hand-in' USING ERRCODE = '42501'; END IF;
  IF NOT p_confirm AND COALESCE(TRIM(p_note), '') = '' THEN RAISE EXCEPTION 'Say why it is rejected'; END IF;

  IF p_confirm AND v_row.method <> 'office' THEN
    v_entry := post_journal_entry('manual_adjustment', v_row.id, nairobi_today(),
      'Driver cash paid in' || COALESCE(' ' || v_row.reference, ''),
      jsonb_build_array(
        jsonb_build_object('account_id', accounting_system_account_id(v_row.method), 'debit', v_row.amount, 'description', 'Cash paid in'),
        jsonb_build_object('account_id', accounting_system_account_id('cash'), 'credit', v_row.amount, 'description', 'Cash paid in')),
      'expresswash');
  END IF;
  UPDATE cash_handins SET status = CASE WHEN p_confirm THEN 'confirmed' ELSE 'rejected' END, decided_by = auth.uid(),
    decided_at = NOW(), decision_note = NULLIF(TRIM(p_note), ''), posted_journal_entry_id = v_entry
  WHERE id = p_id RETURNING * INTO v_row;
  PERFORM notify_user(v_row.driver_id, 'cash_handin',
    CASE WHEN p_confirm THEN 'Cash hand-in confirmed' ELSE 'Cash hand-in not accepted' END,
    'KES ' || TO_CHAR(v_row.amount, 'FM999,999,990') || COALESCE('. ' || v_row.decision_note, ''));
  RETURN to_jsonb(v_row);
END;
$$;

-- ---------- Invoice lines for express service and discounts ----------
DO $$
DECLARE v_def TEXT; v_new TEXT; v_a TEXT; v_b TEXT;
BEGIN
  v_def := pg_get_functiondef('public.create_invoice_from_delivered_order(uuid,date,boolean,text)'::regprocedure);
  v_new := v_def;

  v_new := replace(v_new, 'v_vat NUMERIC(12,2) := 0;',
    'v_vat NUMERIC(12,2) := 0;
  v_express NUMERIC(12,2) := 0;
  v_discount NUMERIC(12,2) := 0;
  v_items_total NUMERIC(12,2) := 0;
  v_line_discount NUMERIC(12,2);
  v_discount_left NUMERIC(12,2);
  v_items_left INTEGER;');
  v_new := replace(v_new, 'v_vat := ROUND(COALESCE(v_order.vat, 0), 2);',
    'v_vat := ROUND(COALESCE(v_order.vat, 0), 2);
  v_express := ROUND(COALESCE(v_order.express_fee, 0), 2);
  v_discount := ROUND(COALESCE(v_order.discount, 0), 2);');
  v_a := '  IF v_delivery_fee > 0 THEN
    v_component_count := v_component_count + 1;
    v_base_total := v_base_total + v_delivery_fee;
  END IF;';
  v_b := '  v_items_total := v_base_total;
  v_items_left := v_component_count;
  v_discount := LEAST(v_discount, v_items_total);
  v_discount_left := v_discount;
  v_base_total := v_base_total - v_discount;
' || v_a || '
  IF v_express > 0 THEN
    v_component_count := v_component_count + 1;
    v_base_total := v_base_total + v_express;
  END IF;';
  IF position(v_a IN v_new) = 0 THEN RAISE EXCEPTION 'invoice: fee block not found'; END IF;
  v_new := replace(v_new, v_a, v_b);

  v_a := '    v_base := ROUND(COALESCE(v_item.total_price, v_item.unit_price * v_item.quantity), 2);';
  IF position(v_a IN v_new) = 0 THEN RAISE EXCEPTION 'invoice: item block not found'; END IF;
  v_new := replace(v_new, v_a, v_a || '
    v_items_left := v_items_left - 1;
    v_line_discount := CASE WHEN v_items_left = 0 THEN v_discount_left
      ELSE ROUND(v_discount * v_base / NULLIF(v_items_total, 0), 2) END;
    v_discount_left := v_discount_left - v_line_discount;
    v_base := v_base - v_line_discount;');
  v_new := replace(v_new, 'COALESCE(v_item.unit_price, v_base / NULLIF(v_item.quantity, 0)),
      ''discount_amount'', 0,', 'COALESCE(v_item.unit_price, (v_base + v_line_discount) / NULLIF(v_item.quantity, 0)),
      ''discount_amount'', v_line_discount,');
  IF position('''discount_amount'', v_line_discount' IN v_new) = 0 THEN RAISE EXCEPTION 'invoice: discount not set'; END IF;

  v_a := '    v_tax := v_vat - v_allocated_tax;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      ''description'', ''Delivery fee''';
  IF position(v_a IN v_new) = 0 THEN RAISE EXCEPTION 'invoice: delivery block not found'; END IF;
  v_new := replace(v_new, v_a, '    v_tax := CASE WHEN v_component_index = v_component_count THEN v_vat - v_allocated_tax
      ELSE ROUND(v_vat * v_delivery_fee / v_base_total, 2) END;
    v_allocated_tax := v_allocated_tax + v_tax;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      ''description'', ''Delivery fee''');

  v_a := '  v_result := create_invoice_with_lines(';
  v_new := replace(v_new, v_a, '  IF v_express > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      ''description'', ''Express service'', ''quantity'', 1, ''unit_price'', v_express,
      ''discount_amount'', 0, ''tax_amount'', v_vat - v_allocated_tax,
      ''metadata'', jsonb_build_object(''source'', ''order_express_fee'')));
  END IF;

' || v_a);
  EXECUTE v_new;

  -- Links in messages open the order's own page.
  v_def := pg_get_functiondef('public.queue_order_notification()'::regprocedure);
  v_new := replace(v_def, '''https://expresswash.co.ke/track?code='' ||', 'app_url() || ''/track/'' ||');
  v_new := replace(v_new, 'WHEN 4  THEN ''Pickup Reminder''',
    'WHEN 3  THEN ''Driver Assigned''
    WHEN 5  THEN ''Items Collected''
    WHEN 11 THEN ''Out for Delivery''
    WHEN 13 THEN ''Order Cancelled''');
  v_new := replace(v_new, 'WHEN 4  THEN ''order_updates''', 'WHEN 3 THEN ''order_updates''
    WHEN 5 THEN ''order_updates''
    WHEN 11 THEN ''order_updates''
    WHEN 13 THEN ''order_updates''');
  IF position('/track/' IN v_new) = 0 OR position('Items Collected' IN v_new) = 0 THEN RAISE EXCEPTION 'order messages were not updated'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('public.notify_customer_in_app_status_change()'::regprocedure);
  v_new := replace(v_def, '      (4,  ''pickup_scheduled''', '      (13, ''order_cancelled'',    ''Order Cancelled'',   ''Order '' || NEW.tracking_code || '' has been cancelled.''),
      (4,  ''pickup_scheduled''');
  IF v_new = v_def THEN RAISE EXCEPTION 'in-app messages were not updated'; END IF;
  EXECUTE v_new;
END $$;

INSERT INTO public.notification_templates (name, channel, subject, body, variables, is_active)
SELECT t.name, 'email', t.subject, email_page(t.title, '<p>Hello {{customerName}},</p><p>' || t.body || '</p>', 'See your order', '{{trackingLink}}'),
  ARRAY['customerName', 'orderNumber', 'trackingLink', 'driverName'], TRUE
FROM (VALUES
  ('Driver Assigned', 'A driver has your Expresswash order', 'Your driver is set', '{{driverName}} will collect order {{orderNumber}}. You can follow them on the map when they set off.'),
  ('Items Collected', 'We have collected your items', 'Items collected', 'Your items for order {{orderNumber}} are on their way to our facility. The total is KES {{amount}}.'),
  ('Out for Delivery', 'Your items are on the way', 'Out for delivery', '{{driverName}} is bringing order {{orderNumber}} back to you now.')
) t(name, subject, title, body)
WHERE NOT EXISTS (SELECT 1 FROM public.notification_templates n WHERE n.name = t.name AND n.channel = 'email');

-- ---------- Live location ----------
CREATE OR REPLACE FUNCTION public.update_my_location(p_lat DOUBLE PRECISION, p_lng DOUBLE PRECISION)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'Location is not valid'; END IF;
  UPDATE drivers SET current_lat = p_lat, current_lng = p_lng, location_updated_at = NOW()
  WHERE id = auth.uid() AND is_online AND is_driver();
  RETURN FOUND;
END;
$$;

-- The location is removed as soon as the driver goes offline.
CREATE OR REPLACE FUNCTION public.clear_location_when_offline()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.is_online THEN
    NEW.current_lat := NULL; NEW.current_lng := NULL; NEW.location_updated_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS clear_location_when_offline ON public.drivers;
CREATE TRIGGER clear_location_when_offline BEFORE INSERT OR UPDATE OF is_online ON public.drivers
  FOR EACH ROW EXECUTE FUNCTION public.clear_location_when_offline();

CREATE OR REPLACE FUNCTION public.get_order_live(p_order_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'status', o.status, 'on_the_way', w.on_the_way, 'started_at', o.driver_started_at,
    'driver_name', split_part(COALESCE(o.driver_name, ''), ' ', 1),
    'driver_phone', CASE WHEN w.on_the_way THEN o.driver_phone END,
    'vehicle_plate', CASE WHEN w.on_the_way THEN d.vehicle_plate END,
    'lat', CASE WHEN w.on_the_way THEN d.current_lat END,
    'lng', CASE WHEN w.on_the_way THEN d.current_lng END,
    'seen_at', CASE WHEN w.on_the_way THEN d.location_updated_at END,
    'to_lat', o.pickup_lat, 'to_lng', o.pickup_lng, 'address', o.pickup_address)
  FROM orders o
  LEFT JOIN drivers d ON d.id = o.driver_id AND d.is_online
  CROSS JOIN LATERAL (SELECT (o.status IN (3, 4) AND o.driver_started_at IS NOT NULL) OR o.status = 11 AS on_the_way) w
  WHERE o.id = p_order_id AND (o.customer_id = auth.uid() OR o.driver_id = auth.uid() OR is_admin())
$$;

CREATE OR REPLACE FUNCTION public.get_live_drivers()
RETURNS TABLE (id UUID, name TEXT, phone TEXT, zone TEXT, status TEXT, vehicle_plate TEXT, lat DOUBLE PRECISION, lng DOUBLE PRECISION,
  seen_at TIMESTAMPTZ, open_stops BIGINT, now_on TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.name, p.phone, p.zone, d.status::TEXT, d.vehicle_plate, d.current_lat, d.current_lng, d.location_updated_at,
    (SELECT COUNT(*) FROM route_stops s JOIN driver_routes r ON r.id = s.route_id WHERE r.driver_id = p.id AND s.status = 'pending'),
    (SELECT o.tracking_code FROM orders o WHERE o.driver_id = p.id AND ((o.status IN (3, 4) AND o.driver_started_at IS NOT NULL) OR o.status = 11)
     ORDER BY o.driver_started_at DESC NULLS LAST LIMIT 1)
  FROM drivers d JOIN profiles p ON p.id = d.id
  WHERE d.is_online AND p.is_active AND is_admin()
  ORDER BY p.name
$$;

-- ---------- Who may call these ----------
REVOKE ALL ON FUNCTION public.notify_user(UUID, TEXT, TEXT, TEXT, UUID, TEXT), public.notify_roles(TEXT[], TEXT, TEXT, TEXT, UUID),
  public.write_order_items(UUID, JSONB, JSONB), public.ensure_route_stop(UUID, route_stop_type), public.order_paid_total(UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.place_order(JSONB), public.list_available_pickups(), public.assign_order_driver(UUID, UUID),
  public.accept_order(UUID), public.start_own_stop(UUID), public.pick_up_order(UUID, JSONB),
  public.collect_cash(UUID, NUMERIC, TEXT, TEXT), public.hand_in_cash(NUMERIC, TEXT, TEXT, TEXT, TEXT),
  public.decide_cash_handin(UUID, BOOLEAN, TEXT), public.update_my_location(DOUBLE PRECISION, DOUBLE PRECISION),
  public.get_order_live(UUID), public.get_live_drivers(), public.get_driver_cash_summary(UUID, DATE)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_order(JSONB), public.list_available_pickups(), public.assign_order_driver(UUID, UUID),
  public.accept_order(UUID), public.start_own_stop(UUID), public.pick_up_order(UUID, JSONB),
  public.collect_cash(UUID, NUMERIC, TEXT, TEXT), public.hand_in_cash(NUMERIC, TEXT, TEXT, TEXT, TEXT),
  public.decide_cash_handin(UUID, BOOLEAN, TEXT), public.update_my_location(DOUBLE PRECISION, DOUBLE PRECISION),
  public.get_order_live(UUID), public.get_live_drivers(), public.get_driver_cash_summary(UUID, DATE)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.track_order(TEXT) TO anon, authenticated;
