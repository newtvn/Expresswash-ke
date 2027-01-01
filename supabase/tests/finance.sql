-- Receipts, approvals, statements and month close. Everything is rolled back.
\set ON_ERROR_STOP 1
BEGIN;
CREATE SCHEMA t;
CREATE FUNCTION t.be(who UUID, aal TEXT DEFAULT 'aal1') RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', who, 'aal', aal, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';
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
CREATE FUNCTION t.bal(k TEXT, b TEXT) RETURNS NUMERIC LANGUAGE sql SECURITY DEFINER AS $$
  SELECT COALESCE(SUM(l.debit - l.credit), 0) FROM public.ledger_journal_lines l JOIN public.ledger_journal_entries e ON e.id = l.journal_entry_id JOIN public.chart_of_accounts a ON a.id = l.account_id WHERE a.system_key = k AND e.business = b $$;
CREATE FUNCTION t.acc(k TEXT) RETURNS UUID LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.chart_of_accounts WHERE system_key = k $$;
GRANT USAGE ON SCHEMA t TO anon, authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO anon, authenticated;
\set own '''00000000-0000-0000-0000-0000000000a1'''
\set adm '''00000000-0000-0000-0000-0000000000a2'''
\set fin '''00000000-0000-0000-0000-0000000000f1'''
\set drv '''00000000-0000-0000-0000-0000000000d1'''
\set cus '''00000000-0000-0000-0000-0000000000c1'''
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (:own, 'owner@t.test', '{"name":"Olive Owner"}'), (:adm, 'admin@t.test', '{"name":"Ada Admin"}'),
  (:fin, 'fin@t.test', '{"name":"Fay Finance"}'), (:drv, 'd1@t.test', '{"name":"Dan Driver"}'), (:cus, 'c@t.test', '{"name":"Cara Customer"}');
INSERT INTO profiles (id, email, name, role) SELECT id, email, raw_user_meta_data->>'name', 'customer' FROM auth.users ON CONFLICT DO NOTHING;
UPDATE profiles SET role = 'super_admin' WHERE id = :own; UPDATE profiles SET role = 'admin' WHERE id = :adm; UPDATE profiles SET role = 'driver' WHERE id = :drv;
INSERT INTO drivers (id, vehicle_plate, status, is_online) VALUES (:drv, 'KDA 123A', 'available', TRUE) ON CONFLICT (id) DO UPDATE SET vehicle_plate = 'KDA 123A';
INSERT INTO orders (tracking_code, customer_id, customer_name, zone, status) VALUES ('T-1', :cus, 'Cara', 'Kitengela', 12) RETURNING id AS oid \gset
INSERT INTO payments (order_id, amount, method, status, recorded_by, business) VALUES (:'oid', 5000, 'cash', 'completed', :drv, 'expresswash');

SELECT t.be(:fin); SELECT t.refused('a customer gives themselves finance', 'SELECT finance_set_person(''fin@t.test'', TRUE)');
SELECT t.be(:own, 'aal2'); SELECT finance_set_person('fin@t.test', TRUE);
SELECT t.be(:fin); SELECT t.refused('finance without the second step', 'SELECT finance_home(''all'')');
SELECT t.ok('finance without the second step sees no entries', (SELECT COUNT(*) = 0 FROM ledger_journal_entries));
SELECT t.be(:fin, 'aal2'); SELECT t.ok('finance sees both businesses', jsonb_array_length(finance_home('all')) = 2);
SELECT t.ok('finance is not an admin', NOT is_admin() AND (SELECT COUNT(*) = 0 FROM orders));
SELECT t.refused('finance changes the limit', 'SELECT finance_save_settings(''goalhub'', ''{"approval_limit": 1}'')');
SELECT t.be(:adm); SELECT t.refused('an admin opens the portal', 'SELECT finance_home(''all'')');
SELECT t.refused('an admin reads Goalhub books', 'SELECT get_ledger_profit_and_loss(NULL, NULL, ''goalhub'')');

-- Receipts
RESET ROLE;
INSERT INTO storage.objects (bucket_id, name, metadata) SELECT 'receipts', :drv || '/' || n, jsonb_build_object('eTag', e) FROM (VALUES ('a', 'h1'), ('b', 'h1'), ('c', 'h3'), ('d', 'h4'), ('e', 'h5')) v(n, e);
INSERT INTO receipt_readings (path, read_by, fields) VALUES (:drv || '/a', :drv, '{"amount": 3500, "receipt_date": null}');
SELECT t.be(:drv);
SELECT submit_receipt(jsonb_build_object('path', :drv || '/a', 'category', 'fuel', 'amount', 3000, 'vat_amount', 400, 'litres', 15, 'price_per_litre', 180, 'odometer', 1000, 'supplier', 'Total Kitengela', 'receipt_number', 'R1', 'receipt_date', nairobi_today(), 'paid_with', 'collected_cash')) AS r1 \gset
SELECT t.ok('receipt waits with things to check', :'r1'::jsonb->>'status' = 'waiting' AND :'r1'::jsonb->'checks' = '["amount_differs","litres_do_not_match"]' AND :'r1'::jsonb->>'vehicle_plate' = 'KDA123A');
SELECT t.ok('sending again gives the same one', submit_receipt(jsonb_build_object('path', :drv || '/a'))->>'id' = :'r1'::jsonb->>'id');
SELECT t.refused('same photo twice', format('SELECT submit_receipt(%L)', jsonb_build_object('path', :drv || '/b', 'category', 'fuel', 'amount', 1, 'receipt_date', nairobi_today(), 'paid_with', 'company_card')));
SELECT t.refused('same receipt number twice', format('SELECT submit_receipt(%L)', jsonb_build_object('path', :drv || '/c', 'category', 'fuel', 'amount', 10, 'supplier', 'total kitengela', 'receipt_number', 'r1', 'receipt_date', nairobi_today(), 'paid_with', 'company_card')));
SELECT t.refused('more cash than held', format('SELECT submit_receipt(%L)', jsonb_build_object('path', :drv || '/c', 'category', 'fuel', 'amount', 2001, 'receipt_date', nairobi_today(), 'paid_with', 'collected_cash')));
SELECT t.refused('a date in the future', format('SELECT submit_receipt(%L)', jsonb_build_object('path', :drv || '/c', 'category', 'fuel', 'amount', 20, 'receipt_date', nairobi_today() + 1, 'paid_with', 'own_money')));
SELECT t.ok('cash to hand in goes down', (SELECT to_remit = 2000 FROM get_driver_cash_summary(:drv)));
SELECT t.refused('driver approves own receipt', format('SELECT decide_receipt(%L, TRUE)', :'r1'::jsonb->>'id'));
SELECT submit_receipt(jsonb_build_object('path', :drv || '/c', 'category', 'maintenance', 'amount', 900, 'receipt_date', nairobi_today(), 'paid_with', 'own_money'))->>'id' AS r2 \gset
SELECT submit_receipt(jsonb_build_object('path', :drv || '/d', 'category', 'maintenance', 'amount', 25000, 'receipt_date', nairobi_today(), 'paid_with', 'company_card'))->>'id' AS r3 \gset
SELECT submit_receipt(jsonb_build_object('path', :drv || '/e', 'category', 'other', 'amount', 100, 'receipt_date', nairobi_today(), 'paid_with', 'collected_cash'))->>'id' AS r4 \gset
SELECT t.be(:fin, 'aal2');
SELECT t.ok('finance was told', (SELECT COUNT(*) = 4 FROM notifications WHERE user_id = :fin AND type = 'receipt'));
SELECT t.refused('decline without a reason', format('SELECT decide_receipt(%L, FALSE)', :'r4'));
SELECT decide_receipt(:'r4', FALSE, 'Photo is not clear');
SELECT decide_receipt((:'r1'::jsonb->>'id')::uuid, TRUE, NULL, '{"amount": 3500}');
SELECT t.ok('approved receipt is in the ledger with VAT', t.bal('transport', 'expresswash') = 3100 AND t.bal('input_vat', 'expresswash') = 400 AND t.bal('cash', 'expresswash') = -3500);
SELECT t.refused('finance above the limit', format('SELECT decide_receipt(%L, TRUE)', :'r3'));
SELECT decide_receipt(:'r2', TRUE); SELECT t.ok('own money is owed to staff', t.bal('staff_payable', 'expresswash') = -900);
SELECT reimburse_receipt(:'r2', 'mpesa', 'QWE123'); SELECT t.ok('paid back clears it', t.bal('staff_payable', 'expresswash') = 0 AND t.bal('mpesa', 'expresswash') = -900);
SELECT t.refused('paid back twice', format('SELECT reimburse_receipt(%L, ''cash'')', :'r2'));
SELECT t.be(:drv); SELECT t.ok('driver was told', (SELECT COUNT(*) = 4 FROM notifications WHERE user_id = :drv AND type = 'receipt') AND (SELECT to_remit = 1500 FROM get_driver_cash_summary(:drv)));
SELECT t.be(:own, 'aal2'); SELECT decide_receipt(:'r3', TRUE); SELECT t.ok('owner approves above the limit', t.bal('maintenance', 'expresswash') = 25900);

-- An admin works as before but cannot skip approval.
SELECT t.be(:adm);
INSERT INTO expenses (category, amount, description, payment_method, expense_date, status, created_by, business) VALUES ('rent', 50000, 'Rent', 'bank_transfer', nairobi_today(), 'approved', :adm, 'expresswash');
SELECT t.ok('a new expense always waits', (SELECT status = 'pending' FROM expenses WHERE description = 'Rent'));
SELECT t.refused('status by hand', 'UPDATE expenses SET status = ''approved'' WHERE description = ''Rent''');
SELECT t.refused('admin above the limit without the second step', 'SELECT approve_and_post_expense(id) FROM expenses WHERE description = ''Rent''');

-- With the second step an admin approves any amount, but not their own.
SELECT t.be(:adm, 'aal2');
SELECT t.refused('admin approves their own above the limit', 'SELECT approve_and_post_expense(id) FROM expenses WHERE description = ''Rent''');
SELECT t.refused('admin changes the limit', 'SELECT finance_save_settings(''goalhub'', ''{"approval_limit": 1}'')');
SELECT t.refused('admin gives finance access', 'SELECT finance_set_person(''d1@t.test'', TRUE)');
SELECT t.ok('own large request waits', finance_add_expense('goalhub', jsonb_build_object('category', 'rent', 'amount', 60000, 'description', 'Pitch rent', 'payment_method', 'bank_transfer', 'expense_date', nairobi_today()))->>'status' = 'pending');
SELECT t.be(:fin, 'aal2');
SELECT finance_add_expense('expresswash', jsonb_build_object('category', 'other', 'amount', 90000, 'description', 'Big machine', 'payment_method', 'bank_transfer', 'expense_date', nairobi_today()))->>'id' AS big \gset
SELECT t.refused('finance approves it', format('SELECT approve_and_post_expense(%L)', :'big'));
SELECT t.be(:adm, 'aal2'); SELECT approve_and_post_expense(:'big');
SELECT t.ok('an admin approves any amount from finance', (SELECT status = 'approved' FROM expenses WHERE id = :'big'));
SELECT t.ok('the admin was told', EXISTS (SELECT 1 FROM notifications WHERE user_id = :adm AND type = 'approval' AND message LIKE 'Big machine%'));
SELECT reverse_journal_entry(id, nairobi_today(), 'test') FROM ledger_journal_entries WHERE source_id = :'big' AND status = 'posted';

-- Goalhub events
RESET ROLE; SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
SELECT post_ingested_journal_entry('goalhub', e, x, a, 'goalhub', d, 'pesapal', 'KES', NULL, jsonb_build_object('_day', d, 'event', 'Cup final')) FROM (VALUES
  ('ticket_sale', 'p1', 6000, nairobi_today()), ('ticket_refund', 'p2', 1000, nairobi_today()), ('ticket_income', 'p3', 5000, nairobi_today()), ('nothing_known', 'p4', 10, nairobi_today()),
  ('recurring_payment', 'p5', 700, (DATE_TRUNC('month', nairobi_today()) - INTERVAL '5 days')::DATE)) v(e, x, a, d);
SELECT record_daily_totals('goalhub', nairobi_today(), '[{"event_type":"ticket_sale","count":2,"total":9000}]');
SELECT t.ok('ticket money is held, then earned', t.bal('ticket_funds_held', 'goalhub') = 0 AND t.bal('event_ticket_income', 'goalhub') = -5000);
SELECT t.be(:fin, 'aal2');
SELECT t.ok('event report', (SELECT sold = 6000 AND refunded = 1000 AND earned = 5000 AND held = 0 FROM finance_event_tickets(nairobi_today(), nairobi_today())));
SELECT t.ok('stuck and missing events show', (SELECT ARRAY_AGG(kind ORDER BY kind) = '{daily_total,event}' FROM finance_stuck_items('goalhub')));
SELECT t.ok('money in lists both apps', (finance_money_in('all', nairobi_today() - 60, nairobi_today())->>'count')::INT = 3 AND (finance_money_in('goalhub', nairobi_today() - 60, nairobi_today(), 'cup')->>'count')::INT = 0);

-- Approvals
SELECT finance_request('journal', 'goalhub', 'Opening balance', 'From the old books', NULL, jsonb_build_object('entry_date', nairobi_today(), 'lines', jsonb_build_array(
  jsonb_build_object('account_id', t.acc('bank'), 'debit', 100), jsonb_build_object('account_id', (SELECT id FROM chart_of_accounts WHERE code = '3000'), 'credit', 100)))) AS j \gset
SELECT t.ok('a journal waits for the owner', :'j'::jsonb->>'status' = 'waiting');
SELECT t.refused('finance approves a journal', format('SELECT finance_decide(%L, TRUE)', :'j'::jsonb->>'id'));
SELECT t.refused('a journal that does not balance', format('SELECT finance_request(''journal'', ''goalhub'', ''x'', ''y'', NULL, %L)', jsonb_build_object('entry_date', nairobi_today(), 'lines', '[{"debit":5},{"credit":4}]'::jsonb)));
SELECT t.refused('entries for both at once', 'SELECT finance_request(''journal'', ''all'', ''x'', ''y'', 1, ''{}'')');
SELECT t.be(:own, 'aal2'); SELECT finance_decide((:'j'::jsonb->>'id')::uuid, TRUE); SELECT t.ok('owner approves it', t.bal('bank', 'goalhub') = 100);
SELECT t.refused('deciding twice', format('SELECT finance_decide(%L, TRUE)', :'j'::jsonb->>'id'));
RESET ROLE; INSERT INTO contacts (name, contact_type) VALUES ('Power Co', 'supplier') RETURNING id AS sup \gset
SELECT t.be(:fin, 'aal2');
SELECT finance_request('bill', 'goalhub', 'Power Co', 'December power', NULL, jsonb_build_object('supplier_id', :'sup', 'supplier_number', 'INV-9', 'issue_date', nairobi_today(), 'due_date', nairobi_today() + 14, 'lines', jsonb_build_array(jsonb_build_object('description', 'Power', 'quantity', 1, 'unit_price', 8000, 'expense_account_id', t.acc('utilities'))))) AS b \gset
SELECT t.ok('a bill within the limit is saved at once', :'b'::jsonb->>'status' = 'approved' AND t.bal('accounts_payable', 'goalhub') = -8000);
SELECT t.refused('the same bill twice', format('SELECT finance_request(''bill'', ''goalhub'', ''Power Co'', ''again'', NULL, %L)', :'b'::jsonb->'details'));
SELECT finance_request('bill_payment', 'goalhub', 'Pay Power Co', 'December power', 3000, jsonb_build_object('bill_id', :'b'::jsonb#>>'{result,bill_id}', 'method', 'mpesa', 'reference', 'ABC1234567'));
SELECT t.ok('bill part paid from the Goalhub M-Pesa', t.bal('accounts_payable', 'goalhub') = -5000 AND t.bal('mpesa_goalhub', 'goalhub') = 3700);
SELECT finance_request('transfer', 'expresswash', 'Turf lights', 'Goalhub was short', 2000, jsonb_build_object('for_business', 'goalhub', 'method', 'bank_transfer', 'category', 'utilities', 'entry_date', nairobi_today()));
SELECT t.ok('one business pays for the other', t.bal('due_from_business', 'expresswash') = 2000 AND t.bal('due_to_business', 'goalhub') = -2000 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(get_ledger_balance_sheet(nairobi_today(), NULL)->'assets') x WHERE x->>'code' = '1300') AND (get_ledger_balance_sheet(nairobi_today(), NULL)->>'balanced')::boolean);
SELECT finance_request('transfer', 'goalhub', 'Paid back', 'Settled', 2000, jsonb_build_object('for_business', 'expresswash', 'method', 'bank_transfer', 'category', 'settle', 'entry_date', nairobi_today()));
SELECT t.ok('paying back clears both', t.bal('due_from_business', 'expresswash') = 0 AND t.bal('due_to_business', 'goalhub') = 0 AND t.bal('due_from_business', 'goalhub') = 0);

-- Statements
SELECT finance_import_statement('goalhub', 'mpesa_goalhub', jsonb_build_array(
  jsonb_build_object('date', nairobi_today(), 'amount', 6000, 'description', 'PesaPal settlement', 'reference', 'S1'), jsonb_build_object('date', nairobi_today(), 'amount', -3000, 'description', 'ABC1234567 Power'),
  jsonb_build_object('date', nairobi_today(), 'amount', -55, 'description', 'Charge'))) AS s \gset
SELECT t.ok('a statement matches what it can', :'s'::jsonb = '{"added":3,"already_there":0,"matched":2}');
SELECT t.ok('the same file again adds nothing', finance_import_statement('goalhub', 'mpesa_goalhub', jsonb_build_array(jsonb_build_object('date', nairobi_today(), 'amount', -55, 'description', 'Charge')))->>'added' = '0');
SELECT (finance_reconcile('goalhub', 'mpesa_goalhub', nairobi_today() - 31, nairobi_today())->'statement'->0->>'id') AS line \gset
SELECT t.refused('matching a different amount', format('SELECT finance_match(%L, ARRAY(SELECT (l->>''id'')::uuid FROM jsonb_array_elements(finance_reconcile(''goalhub'', ''mpesa_goalhub'', nairobi_today() - 40, nairobi_today())->''ledger'') l))', :'line'));
SELECT finance_explain(:'line', t.acc('bank_charges'), 'PesaPal charge'); SELECT t.ok('a charge is explained', t.bal('bank_charges', 'goalhub') = 55 AND jsonb_array_length(finance_reconcile('goalhub', 'mpesa_goalhub', nairobi_today() - 31, nairobi_today())->'statement') = 0);

-- Money owed, reminders and contacts
RESET ROLE; SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
INSERT INTO invoices (invoice_number, customer_id, customer_name, customer_email, subtotal, vat_amount, total, balance, status, due_date, issued_at)
VALUES ('T-INV-1', :cus, 'Cara', 'c@t.test', 3448.28, 551.72, 4000, 4000, 'sent', TO_CHAR(nairobi_today() - 45, 'YYYY-MM-DD'), NOW() - INTERVAL '60 days') RETURNING id AS inv \gset
SELECT post_invoice_to_ledger(:'inv');
SELECT t.be(:cus); SELECT t.refused('a customer sends reminders', format('SELECT finance_send_reminder(%L)', :'inv'));
SELECT t.be(:fin, 'aal2');
SELECT t.ok('an invoice 45 days late is in the second group', (finance_money_owed('expresswash')#>>'{ages,d60}')::NUMERIC = 4000 AND (finance_money_owed('goalhub')->>'total')::NUMERIC = 0);
SELECT finance_send_reminder(:'inv');
SELECT t.refused('a second reminder the same day', format('SELECT finance_send_reminder(%L)', :'inv'));
SELECT t.ok('money in by week covers both', (SELECT COUNT(*) = 12 FROM finance_weeks('all')));
RESET ROLE; SELECT t.ok('the customer gets the reminder in the app and by email', EXISTS (SELECT 1 FROM notifications WHERE user_id = :cus AND title = 'Payment reminder') AND (SELECT COUNT(*) = 1 FROM notification_history WHERE template_name = 'Payment Reminder' AND channel = 'email' AND status = 'pending'));
INSERT INTO contacts (name, contact_type, business) VALUES ('Turf Supplier', 'supplier', 'goalhub');
SELECT t.be(:adm); SELECT t.ok('Goalhub contacts stay out of the Expresswash office', NOT EXISTS (SELECT 1 FROM contacts WHERE business = 'goalhub'));
SELECT t.be(:fin, 'aal2');

-- Refunds asked for by Goalhub
RESET ROLE; SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
SELECT t.ok('a Goalhub refund waits', sync_refund_requests('goalhub', '[{"id":"gr-1","amount":2500,"reason":"Rain","customer":"Paul","asked_by":"Goalhub admin"}]')#>>'{0,status}' = 'waiting');
SELECT sync_refund_requests('goalhub', '[{"id":"gr-1","amount":9999}]'); SELECT t.ok('asking again changes nothing', (SELECT COUNT(*) = 1 AND MAX(amount) = 2500 FROM finance_requests WHERE external_id = 'gr-1'));
SELECT t.be(:cus); SELECT t.refused('a customer asks as Goalhub', 'SELECT sync_refund_requests(''goalhub'', ''[]'')');
SELECT t.be(:fin, 'aal2'); SELECT t.ok('it is in the same queue', EXISTS (SELECT 1 FROM finance_waiting('goalhub') WHERE who = 'Goalhub admin' AND NOT needs_owner AND NOT mine));
SELECT finance_decide((SELECT id FROM finance_requests WHERE external_id = 'gr-1'), TRUE);
RESET ROLE; SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
SELECT t.ok('Goalhub gets the answer', sync_refund_requests('goalhub', '[{"id":"gr-1","amount":2500}]')#>>'{0,status}' = 'approved');
SELECT t.be(:fin, 'aal2');

-- Month close
SELECT (DATE_TRUNC('month', nairobi_today()) - INTERVAL '1 month')::DATE AS m \gset
SELECT t.refused('close with work left', format('SELECT finance_close_month(''goalhub'', %L, ''prepare'')', :'m'));
SELECT finance_import_statement('goalhub', 'mpesa_goalhub', jsonb_build_array(jsonb_build_object('date', (:'m'::date + INTERVAL '1 month - 5 days')::date, 'amount', 700, 'description', 'Settlement')));
SELECT finance_close_month('goalhub', :'m', 'prepare')->>'status' AS st \gset
SELECT t.ok('month is waiting for the owner', :'st' = 'waiting');
SELECT t.refused('finance signs the month', format('SELECT finance_close_month(''goalhub'', %L, ''sign'')', :'m'));
SELECT t.be(:own, 'aal2'); SELECT t.ok('owner closes the month', finance_close_month('goalhub', :'m', 'sign')->>'status' = 'closed');
SELECT t.refused('an entry in a closed month', format('SELECT post_journal_entry(''manual_adjustment'', NULL, %L, ''x'', %L, ''goalhub'')', :'m', jsonb_build_array(jsonb_build_object('account_id', t.acc('bank'), 'debit', 1), jsonb_build_object('account_id', t.acc('cash'), 'credit', 1))));
RESET ROLE; SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
SELECT post_ingested_journal_entry('goalhub', 'booking_payment', 'late', 10, 'goalhub', :'m');
SELECT t.ok('late money goes to the next open month', (SELECT entry_date = DATE_TRUNC('month', nairobi_today())::DATE AND memo LIKE '%belongs to%' FROM ledger_journal_entries WHERE external_id = 'late'));
SELECT t.be(:own, 'aal2'); SELECT t.refused('reopen without a reason', format('SELECT finance_close_month(''goalhub'', %L, ''reopen'')', :'m'));
SELECT t.ok('reopened with a reason', finance_close_month('goalhub', :'m', 'reopen', 'Missing bill')->>'status' = 'open');
SELECT t.ok('everything is in the history', (SELECT COUNT(*) >= 15 FROM finance_history));
RESET ROLE; SELECT t.refused('history cannot be rewritten', 'DELETE FROM finance_history');
SELECT t.ok('every entry balances', NOT EXISTS (SELECT 1 FROM ledger_journal_lines GROUP BY journal_entry_id HAVING SUM(debit) <> SUM(credit)));
ROLLBACK;
