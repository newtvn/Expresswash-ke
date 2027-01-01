-- Runs against a local database built from every migration.
-- Everything is rolled back at the end.
\set ON_ERROR_STOP 1
BEGIN;
CREATE SCHEMA t;
CREATE FUNCTION t.be(who UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', CASE WHEN who IS NULL THEN 'anon' ELSE 'authenticated' END)::TEXT, TRUE);
  EXECUTE CASE WHEN who IS NULL THEN 'SET LOCAL ROLE anon' ELSE 'SET LOCAL ROLE authenticated' END;
END $$;
CREATE FUNCTION t.ok(what TEXT, pass BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF pass IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF; RAISE NOTICE 'ok  %', what; END $$;
CREATE FUNCTION t.refused(what TEXT, stmt TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE n INT := 0;
BEGIN
  BEGIN EXECUTE stmt; GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'ok  % (%)', what, SQLERRM; RETURN; END;
  IF n = 0 THEN RAISE NOTICE 'ok  % (nothing changed)', what; RETURN; END IF;
  RAISE EXCEPTION 'FAILED: % was allowed', what;
END $$;
GRANT USAGE ON SCHEMA t TO anon, authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO anon, authenticated;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test', '{"name":"Olive Owner"}'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin@t.test', '{"name":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000000c1', 'cust@t.test', '{"name":"Cara Customer","phone":"0712000001","role":"super_admin"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'other@t.test', '{"name":"Ola Other"}'),
  ('00000000-0000-0000-0000-0000000000d1', 'd1@t.test', '{"name":"Dan Driver","phone":"0712000002","zone":"Kitengela"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'd2@t.test', '{"name":"Dee Driver"}');
-- A local build has the signup trigger on auth.users only when the migration makes it.
INSERT INTO profiles (id, email, name, role) SELECT id, email, raw_user_meta_data->>'name', 'customer' FROM auth.users ON CONFLICT DO NOTHING;
SELECT t.ok('a signup cannot choose its own role', (SELECT role = 'customer' FROM profiles WHERE email = 'cust@t.test'));
UPDATE profiles SET role = 'super_admin' WHERE email = 'owner@t.test';
UPDATE profiles SET role = 'admin' WHERE email = 'admin@t.test';
UPDATE profiles SET role = 'driver', phone = '0712000002' WHERE email IN ('d1@t.test', 'd2@t.test');
INSERT INTO drivers (id, status, is_online) SELECT id, 'available', TRUE FROM profiles WHERE role = 'driver';
INSERT INTO promotions (name, code, discount_type, discount_value, usage_per_customer, usage_limit, times_used, valid_from, valid_until, is_active, created_by)
VALUES ('Ten', 'TEN', 'percentage', 10, 1, 100, 0, NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 day', TRUE, '00000000-0000-0000-0000-0000000000a1');

-- Customer
SELECT t.be('00000000-0000-0000-0000-0000000000c1');
SELECT place_order(jsonb_build_object('items', '[{"name":"Persian rug","item_type":"rug","length_inches":100,"width_inches":80,"quantity":1},{"name":"Sofa","item_type":"sofa","length_inches":70,"width_inches":30,"quantity":2}]'::jsonb,
  'zone', 'Kitengela', 'pickup_address', 'Plot 1, Namanga Road', 'pickup_date', nairobi_today()::text, 'service_type', 'express', 'promo_code', 'ten', 'request_id', 'r1')) AS o \gset
SELECT t.ok('same button twice gives one order', place_order(jsonb_build_object('items', '[{"item_type":"rug","length_inches":1,"width_inches":1}]'::jsonb, 'zone', 'Kitengela', 'pickup_address', 'x', 'pickup_date', nairobi_today()::text, 'request_id', 'r1'))->>'id' = :'o'::jsonb->>'id');
SELECT :'o'::jsonb->>'id' AS oid, :'o'::jsonb->>'tracking_code' AS code, :'o'::jsonb->>'total' AS total \gset
SELECT t.ok('server price adds up', total = subtotal - discount + delivery_fee + express_fee + vat AND discount = ROUND(subtotal * 0.1) AND express_fee = 500 AND service_type = 'express') FROM orders WHERE id = :'oid';
SELECT t.refused('customer changes the price', format('UPDATE orders SET total = 1 WHERE id = %L', :'oid'));
SELECT t.refused('customer marks it paid', format('UPDATE orders SET payment_status = ''paid'' WHERE id = %L', :'oid'));
SELECT t.refused('customer inserts an order directly', 'INSERT INTO orders (tracking_code, customer_id, customer_name, zone, status) VALUES (''X'', auth.uid(), ''a'', ''b'', 12)');
SELECT t.refused('customer becomes admin', 'UPDATE profiles SET role = ''admin'' WHERE id = auth.uid()');
SELECT t.refused('customer adds points', 'UPDATE profiles SET loyalty_points = 9999 WHERE id = auth.uid()');
UPDATE profiles SET phone = '0712000009' WHERE id = auth.uid();
SELECT t.ok('customer edits own phone', (SELECT phone = '0712000009' FROM profiles WHERE id = auth.uid()));
SELECT t.ok('customer sees one profile', (SELECT COUNT(*) = 1 FROM profiles));
SELECT t.ok('customer sees no drivers', (SELECT COUNT(*) = 0 FROM drivers));
UPDATE orders SET notes = 'Gate 2' WHERE id = :'oid';
SELECT t.ok('customer edits own notes', (SELECT notes = 'Gate 2' FROM orders WHERE id = :'oid'));

RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000c2');
SELECT t.ok('another customer cannot see it', (SELECT COUNT(*) = 0 FROM orders) AND get_order_live(:'oid') IS NULL);

RESET ROLE; SELECT t.be(NULL);
SELECT t.ok('public cannot list orders', (SELECT COUNT(*) = 0 FROM orders));
SELECT t.ok('public tracking shows progress only', (SELECT (x->>'status')::int = 1 AND NOT x ?| ARRAY['total', 'pickup_address', 'customer_name'] FROM track_order(LOWER(:'code')) x));

-- Driver
RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000d1');
SELECT t.ok('driver sees available work', (SELECT COUNT(*) = 1 FROM list_available_pickups()));
SELECT accept_order(:'oid');
RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000d2');
SELECT t.refused('second driver takes the same order', format('SELECT accept_order(%L)', :'oid'));
SELECT t.refused('other driver collects cash', format('SELECT collect_cash(%L, 10, ''z'')', :'oid'));
RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000d1');
SELECT t.ok('one pickup stop on the route', (SELECT COUNT(*) = 1 FROM route_stops WHERE type = 'pickup'));
SELECT t.refused('driver edits the total', format('UPDATE orders SET total = 1 WHERE id = %L', :'oid'));
SELECT t.refused('driver adds a payment directly', format('INSERT INTO payments (order_id, amount, method, status, provider) VALUES (%L, 5, ''cash'', ''completed'', ''cash'')', :'oid'));
SELECT update_my_location(-1.47, 36.96);
SELECT start_own_stop(id) FROM route_stops;
RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000c1');
SELECT t.ok('customer sees the driver on the way', (SELECT (x->>'on_the_way')::bool AND (x->>'lat')::numeric = -1.47 FROM get_order_live(:'oid') x));
RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000d1');
SELECT pick_up_order(:'oid', '[{"name":"Persian rug","item_type":"rug","length_inches":120,"width_inches":80,"quantity":1},{"name":"Sofa","item_type":"sofa","length_inches":70,"width_inches":30,"quantity":2}]'::jsonb) AS pu \gset
SELECT t.ok('price follows the real size', (:'pu'::jsonb->>'repriced')::bool AND (:'pu'::jsonb->>'total')::numeric > :total);
SELECT t.ok('total still adds up', total = subtotal - discount + delivery_fee + express_fee + vat AND status = 5 AND driver_started_at IS NULL) FROM orders WHERE id = :'oid';
SELECT :'pu'::jsonb->>'total' AS total \gset
SELECT t.refused('more cash than is owed', format('SELECT collect_cash(%L, %s, ''big'')', :'oid', :total + 1));
SELECT collect_cash(:'oid', 1000, 'c1');
SELECT collect_cash(:'oid', 1000, 'c1');
SELECT t.ok('part payment is shown as partial', (SELECT payment_status = 'partial' FROM orders WHERE id = :'oid'));
SELECT collect_cash(:'oid', :total - 1000, 'c2');
SELECT t.ok('full payment is shown as paid', (SELECT payment_status = 'paid' FROM orders WHERE id = :'oid'));
SELECT t.ok('driver is holding all the cash', (SELECT to_remit = :total FROM get_driver_cash_summary(auth.uid())));
SELECT hand_in_cash(1000, 'mpesa', 'h1', 'QWE123') ->> 'id' AS hid \gset
SELECT t.refused('driver confirms own hand-in', format('SELECT decide_cash_handin(%L, TRUE)', :'hid'));
RESET ROLE;
SELECT t.ok('cash reached the ledger and the invoice', (SELECT COUNT(*) = 2 AND BOOL_AND(posted_journal_entry_id IS NOT NULL) FROM payments WHERE order_id = :'oid'));
SELECT t.ok('invoice matches the order and is paid', (SELECT total = :total AND status = 'paid' AND balance = 0 FROM invoices WHERE order_id = :'oid'));
SELECT t.ok('ledger balances', (SELECT SUM(debit) = SUM(credit) FROM ledger_journal_lines));
SELECT t.be('00000000-0000-0000-0000-0000000000a2');
SELECT decide_cash_handin(:'hid', TRUE);
SELECT t.refused('admin makes an owner', 'UPDATE profiles SET role = ''super_admin'' WHERE email = ''admin@t.test''');
SELECT t.refused('admin edits the ledger directly', 'DELETE FROM ledger_journal_lines');
RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000d1');
SELECT t.ok('hand-in lowers what is held', (SELECT to_remit = :total - 1000 AND remitted = 1000 FROM get_driver_cash_summary(auth.uid())));
UPDATE drivers SET is_online = FALSE, status = 'offline' WHERE id = auth.uid();
SELECT t.ok('going offline removes the location', (SELECT current_lat IS NULL FROM drivers WHERE id = auth.uid()));
RESET ROLE;
SELECT t.ok('customer was told in the app', (SELECT COUNT(*) >= 5 FROM notifications WHERE user_id = '00000000-0000-0000-0000-0000000000c1'));
SELECT t.ok('customer emails are queued', (SELECT COUNT(*) >= 2 FROM notification_history WHERE channel = 'email' AND recipient_contact = 'cust@t.test'));
SELECT t.ok('each payment is confirmed once by email', (SELECT COUNT(*) = 2 FROM notification_history WHERE template_name = 'Payment Confirmation' AND channel = 'email'));
-- An online payment goes through the same steps.
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
INSERT INTO orders (id, tracking_code, customer_id, customer_name, status, zone, subtotal, delivery_fee, vat, total)
  VALUES ('00000000-0000-0000-0000-0000000000e1', 'EW-2027-ONLINE01', '00000000-0000-0000-0000-0000000000c1', 'Cara', 1, 'Kitengela', 1000, 300, 208, 1508);
INSERT INTO order_items (order_id, name, quantity, item_type, unit_price, total_price) VALUES ('00000000-0000-0000-0000-0000000000e1', 'Rug', 1, 'rug', 1000, 1000);
INSERT INTO payments (order_id, amount, method, status, provider, checkout_request_id, customer_id) VALUES ('00000000-0000-0000-0000-0000000000e1', 1508, 'mpesa', 'processing', 'pesapal', 'TRK1', '00000000-0000-0000-0000-0000000000c1');
SELECT t.ok('online payment completes', (process_payment_callback('TRK1', NULL, 0, 'ok', 1508, 'QAZ')->>'success')::bool);
SELECT t.ok('online payment pays, confirms and invoices the order', (SELECT payment_status = 'paid' AND status = 2 FROM orders WHERE tracking_code = 'EW-2027-ONLINE01') AND (SELECT status = 'paid' FROM invoices WHERE order_id = '00000000-0000-0000-0000-0000000000e1'));
SELECT t.ok('the same message twice changes nothing', (process_payment_callback('TRK1', NULL, 0, 'ok', 1508, 'QAZ')->>'idempotent')::bool AND (SELECT COUNT(*) = 1 FROM payments WHERE checkout_request_id = 'TRK1'));
-- A late failure never undoes a payment.
INSERT INTO payments (id, order_id, amount, method, status, provider, business) VALUES ('00000000-0000-0000-0000-0000000000ff', :'oid', 10, 'mpesa', 'pending', 'pesapal', 'expresswash');
UPDATE payments SET status = 'failed' WHERE id = '00000000-0000-0000-0000-0000000000ff';
SELECT t.ok('a late failure leaves the order paid', (SELECT payment_status = 'paid' FROM orders WHERE id = :'oid'));

-- A walk-in with two items goes through the warehouse.
RESET ROLE; INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('00000000-0000-0000-0000-0000000000b1', 'ware@t.test', '{"name":"Wendy Warehouse"}');
INSERT INTO profiles (id, email, name, role) VALUES ('00000000-0000-0000-0000-0000000000b1', 'ware@t.test', 'Wendy Warehouse', 'customer') ON CONFLICT DO NOTHING;
UPDATE profiles SET role = 'warehouse_staff' WHERE email = 'ware@t.test';
SELECT t.be('00000000-0000-0000-0000-0000000000a2');
SELECT place_order(jsonb_build_object('items', '[{"name":"Rug","item_type":"rug","length_inches":100,"width_inches":80,"quantity":1},{"name":"Mat","item_type":"rug","length_inches":60,"width_inches":40,"quantity":1}]'::jsonb,
  'zone', 'Kitengela', 'pickup_address', 'At the counter', 'pickup_date', nairobi_today()::text, 'customer_name', 'Walter Walkin', 'order_source', 'walkin', 'request_id', 'w1'))->>'id' AS wid \gset
RESET ROLE; SELECT t.be('00000000-0000-0000-0000-0000000000b1');
SELECT take_in_item(:'wid', 'Rug', 'Rug', 1, 'Small tear', 'A1');
SELECT take_in_item(:'wid', 'Mat', 'Rug', 1);
SELECT t.ok('a walk-in starts at the warehouse', (SELECT status = 5 FROM orders WHERE id = :'wid'));
SELECT id AS w1 FROM warehouse_processing WHERE order_id = :'wid' AND item_name = 'Rug' \gset
SELECT id AS w2 FROM warehouse_processing WHERE order_id = :'wid' AND item_name = 'Mat' \gset
SELECT move_warehouse_item(:'w1', 'washing'), move_warehouse_item(:'w1', 'drying');
SELECT t.ok('the order waits for its slowest item', (SELECT status = 5 FROM orders WHERE id = :'wid'));
SELECT t.refused('an item skips a stage', format('SELECT move_warehouse_item(%L, ''quality_check'')', :'w2'));
SELECT move_warehouse_item(:'w2', 'washing'), move_warehouse_item(:'w2', 'drying');
SELECT move_warehouse_item(:'w1', 'quality_check'), move_warehouse_item(:'w2', 'quality_check');
SELECT record_quality_check(:'w1', TRUE);
SELECT t.ok('not ready until both pass', (SELECT status = 8 FROM orders WHERE id = :'wid'));
SELECT t.refused('a failed check needs a reason', format('SELECT record_quality_check(%L, FALSE)', :'w2'));
SELECT record_quality_check(:'w2', FALSE, 'Still damp');
SELECT t.ok('a failed item goes back to washing', (SELECT status = 6 FROM orders WHERE id = :'wid'));
SELECT move_warehouse_item(:'w2', 'drying'), move_warehouse_item(:'w2', 'quality_check'), record_quality_check(:'w2', TRUE);
SELECT t.ok('ready once everything passed', (SELECT status = 9 FROM orders WHERE id = :'wid'));
SELECT assign_delivery_driver(:'wid', '00000000-0000-0000-0000-0000000000d1');
RESET ROLE; UPDATE driver_routes SET status = 'completed' WHERE driver_id = '00000000-0000-0000-0000-0000000000d1';
SELECT t.be('00000000-0000-0000-0000-0000000000b1');
SELECT dispatch_warehouse_order(:'wid');
RESET ROLE; SELECT t.ok('a delivery joins an open route, not a finished one', (SELECT COUNT(*) = 1 FROM route_stops s JOIN driver_routes r ON r.id = s.route_id
  WHERE s.order_id = :'wid' AND s.type = 'delivery' AND s.status = 'pending' AND r.status = 'planned'));
SELECT t.be('00000000-0000-0000-0000-0000000000b1');
SELECT assign_delivery_driver(:'wid', '00000000-0000-0000-0000-0000000000d2');
RESET ROLE; SELECT t.ok('a new driver takes over the delivery', (SELECT COUNT(*) = 1 FROM route_stops s JOIN driver_routes r ON r.id = s.route_id
  WHERE s.order_id = :'wid' AND s.type = 'delivery' AND s.status = 'pending' AND r.driver_id = '00000000-0000-0000-0000-0000000000d2'));
SELECT t.be('00000000-0000-0000-0000-0000000000d2');
SELECT t.ok('the driver sees what to collect', (SELECT due = total AND due > 0 FROM driver_orders_to_collect() WHERE id = :'wid'));
SELECT t.refused('a driver moves a warehouse item', format('SELECT move_warehouse_item(%L, ''washing'')', :'w1'));
ROLLBACK;
