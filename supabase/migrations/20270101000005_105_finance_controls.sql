-- ============================================================
-- Migration 105: Limits, approvals, statements and month close
-- for the finance portal. The ledger stays the one that exists.
-- ============================================================

-- ---------- Who is who ----------
-- The finance role opens the books of every business and nothing else.
-- It always needs the second sign-in step.
CREATE OR REPLACE FUNCTION public.is_finance()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(current_profile_role() = 'finance', FALSE) AND COALESCE(auth.jwt()->>'aal', '') = 'aal2'
$$;

CREATE OR REPLACE FUNCTION public.sees_all_books()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT is_super_admin() OR is_finance()
$$;

CREATE OR REPLACE FUNCTION public.accounting_is_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(auth.jwt()->>'role', '') = 'service_role' OR is_admin() OR is_finance()
$$;

DO $$
DECLARE v_def TEXT; v_new TEXT; v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.accounting_can_see_business(text)', 'public.accounting_effective_business(text)', 'public.accounting_write_business(text)'] LOOP
    v_def := pg_get_functiondef(v_fn::regprocedure);
    v_new := replace(v_def, 'IF is_super_admin() THEN', 'IF sees_all_books() THEN');
    IF v_new = v_def THEN RAISE EXCEPTION '% was not updated', v_fn; END IF;
    EXECUTE v_new;
  END LOOP;
END $$;

-- The portal itself: finance and the owner.
CREATE OR REPLACE FUNCTION public.assert_finance()
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT sees_all_books() THEN RAISE EXCEPTION 'Finance access required' USING ERRCODE = '42501'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_owner()
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_super_admin() THEN RAISE EXCEPTION 'Only the owner can do this' USING ERRCODE = '42501'; END IF;
END;
$$;

-- ---------- Settings ----------
CREATE TABLE IF NOT EXISTS public.finance_settings (
  business TEXT PRIMARY KEY REFERENCES public.businesses(slug),
  approval_limit NUMERIC(12,2) NOT NULL DEFAULT 20000 CHECK (approval_limit >= 0),
  vat_registered BOOLEAN NOT NULL DEFAULT FALSE,
  vat_rate NUMERIC(5,4) NOT NULL DEFAULT 0.16,
  vat_pin TEXT,
  ledger_start_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);
INSERT INTO public.finance_settings (business, vat_registered)
SELECT slug, slug = 'expresswash' FROM public.businesses ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.finance_periods (
  business TEXT NOT NULL REFERENCES public.businesses(slug),
  month DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting', 'closed')),
  prepared_by UUID, prepared_at TIMESTAMPTZ,
  signed_by UUID, signed_at TIMESTAMPTZ,
  reopened_by UUID, reopened_at TIMESTAMPTZ, reopen_reason TEXT,
  figures JSONB,
  PRIMARY KEY (business, month)
);

CREATE TABLE IF NOT EXISTS public.finance_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('journal', 'bill', 'bill_payment', 'refund', 'transfer')),
  business TEXT NOT NULL REFERENCES public.businesses(slug),
  title TEXT NOT NULL,
  reason TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  details JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'declined', 'cancelled')),
  requested_by UUID NOT NULL, requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by UUID, decided_at TIMESTAMPTZ, decision_note TEXT,
  result JSONB
);
CREATE INDEX IF NOT EXISTS idx_finance_requests_waiting ON public.finance_requests (business, requested_at) WHERE status = 'waiting';

CREATE TABLE IF NOT EXISTS public.bank_statement_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business TEXT NOT NULL REFERENCES public.businesses(slug),
  account_key TEXT NOT NULL,
  line_date DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  reference TEXT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
  line_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched')),
  note TEXT,
  imported_by UUID, imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  matched_by UUID, matched_at TIMESTAMPTZ,
  UNIQUE (business, account_key, line_hash)
);
CREATE INDEX IF NOT EXISTS idx_statement_open ON public.bank_statement_lines (business, account_key, line_date);

CREATE TABLE IF NOT EXISTS public.bank_statement_matches (
  ledger_line_id UUID PRIMARY KEY REFERENCES public.ledger_journal_lines(id),
  statement_line_id UUID NOT NULL REFERENCES public.bank_statement_lines(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_statement_matches_line ON public.bank_statement_matches (statement_line_id);

-- What the other app says it sent for a day, to prove nothing is missing.
CREATE TABLE IF NOT EXISTS public.daily_source_totals (
  source_system TEXT NOT NULL, day DATE NOT NULL, event_type TEXT NOT NULL,
  event_count INTEGER NOT NULL, total NUMERIC(14,2) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (source_system, day, event_type)
);

CREATE TABLE IF NOT EXISTS public.finance_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  who UUID, who_name TEXT,
  business TEXT, action TEXT NOT NULL, subject TEXT, detail JSONB
);
CREATE INDEX IF NOT EXISTS idx_finance_history_at ON public.finance_history (at DESC);

CREATE OR REPLACE FUNCTION public.keep_finance_history()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'History cannot be changed'; END; $$;
DROP TRIGGER IF EXISTS keep_finance_history ON public.finance_history;
CREATE TRIGGER keep_finance_history BEFORE UPDATE OR DELETE ON public.finance_history
  FOR EACH ROW EXECUTE FUNCTION public.keep_finance_history();

CREATE OR REPLACE FUNCTION public.finance_log(p_business TEXT, p_action TEXT, p_subject TEXT, p_detail JSONB DEFAULT '{}')
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO finance_history (who, who_name, business, action, subject, detail)
  VALUES (auth.uid(), COALESCE((SELECT name FROM profiles WHERE id = auth.uid()), 'System'), p_business, p_action, p_subject, p_detail)
$$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['finance_settings', 'finance_periods', 'finance_requests', 'bank_statement_lines', 'bank_statement_matches', 'daily_source_totals', 'finance_history'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (sees_all_books())', t || '_read', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM anon, authenticated', t);
  END LOOP;
  -- People can follow what they asked for.
  CREATE POLICY finance_requests_own ON public.finance_requests FOR SELECT TO authenticated USING (requested_by = auth.uid());
END $$;

-- ---------- Limits ----------
CREATE OR REPLACE FUNCTION public.approval_limit_for(p_business TEXT)
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT approval_limit FROM finance_settings WHERE business = COALESCE(p_business, 'expresswash')), 20000)
$$;

CREATE OR REPLACE FUNCTION public.can_approve(p_business TEXT, p_amount NUMERIC)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT is_super_admin()
    OR (accounting_can_see_business(p_business) AND (p_amount <= approval_limit_for(p_business) OR NOT owner_exists()))
$$;

CREATE OR REPLACE FUNCTION public.assert_can_approve(p_business TEXT, p_amount NUMERIC)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT can_approve(p_business, p_amount) THEN
    RAISE EXCEPTION 'Above KES % the owner approves', TO_CHAR(approval_limit_for(p_business), 'FM999,999,990') USING ERRCODE = '42501';
  END IF;
END;
$$;

DO $$
DECLARE v_def TEXT; v_new TEXT;
BEGIN
  v_def := pg_get_functiondef('public.approve_and_post_expense(uuid)'::regprocedure);
  v_new := replace(v_def, '  IF v_expense.status <> ''approved'' THEN
    UPDATE', '  IF v_expense.status <> ''approved'' THEN
    PERFORM assert_can_approve(v_expense.business, v_expense.amount);
    UPDATE');
  IF v_new = v_def THEN RAISE EXCEPTION 'expense approval was not updated'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('public.record_bill_payment(uuid,numeric,text,text)'::regprocedure);
  v_new := replace(v_def, '  IF v_bill.posted_journal_entry_id IS NULL THEN', '  IF NOT accounting_can_see_business(v_bill.business) THEN RAISE EXCEPTION ''Bill not found''; END IF;
  PERFORM assert_can_approve(v_bill.business, p_amount);

  IF v_bill.posted_journal_entry_id IS NULL THEN');
  IF v_new = v_def THEN RAISE EXCEPTION 'bill payment was not updated'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('public.prepare_provider_refund_request(uuid,numeric,text,text)'::regprocedure);
  v_new := replace(v_def, '  IF v_payment.provider <> ''pesapal'' THEN', '  PERFORM assert_can_approve(v_payment.business, p_amount);
  IF v_payment.provider <> ''pesapal'' THEN');
  IF v_new = v_def THEN RAISE EXCEPTION 'provider refund was not updated'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('public.record_customer_refund(uuid,uuid,numeric,payment_method,text,text)'::regprocedure);
  v_new := replace(v_def, '  IF v_payment.id IS NOT NULL THEN
    SELECT COALESCE(SUM(amount), 0)', '  PERFORM assert_can_approve(v_business, p_amount);

  IF v_payment.id IS NOT NULL THEN
    SELECT COALESCE(SUM(amount), 0)');
  IF v_new = v_def THEN RAISE EXCEPTION 'customer refund was not updated'; END IF;
  EXECUTE v_new;

  -- Totals for both businesses together leave out what they owe each other.
  v_def := pg_get_functiondef('public.get_ledger_balance_sheet(date,text)'::regprocedure);
  v_new := replace(v_def, 'WHERE coa.account_type IN (''asset'', ''liability'', ''equity'') AND coa.active = TRUE
', 'WHERE coa.account_type IN (''asset'', ''liability'', ''equity'') AND coa.active = TRUE
      AND (v_business IS NOT NULL OR COALESCE(coa.system_key, '''') NOT IN (''due_from_business'', ''due_to_business''))
');
  IF v_new = v_def THEN RAISE EXCEPTION 'balance sheet was not updated'; END IF;
  EXECUTE v_new;
END $$;

-- ---------- Closed months ----------
CREATE OR REPLACE FUNCTION public.month_is_closed(p_business TEXT, p_date DATE)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM finance_periods WHERE business = p_business AND month = DATE_TRUNC('month', p_date)::DATE AND status = 'closed')
$$;

CREATE OR REPLACE FUNCTION public.guard_closed_month()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_date DATE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF month_is_closed(OLD.business, OLD.entry_date) THEN RAISE EXCEPTION '% is closed', TO_CHAR(OLD.entry_date, 'FMMonth YYYY'); END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.entry_date = OLD.entry_date AND NEW.business IS NOT DISTINCT FROM OLD.business THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND month_is_closed(OLD.business, OLD.entry_date) THEN
    RAISE EXCEPTION '% is closed', TO_CHAR(OLD.entry_date, 'FMMonth YYYY');
  END IF;
  IF NOT month_is_closed(NEW.business, NEW.entry_date) THEN RETURN NEW; END IF;

  -- Money that arrives late by itself goes into the first open month.
  IF TG_OP = 'INSERT' AND (NEW.source_type = 'external' OR (COALESCE(auth.jwt()->>'role', '') = 'service_role' AND NEW.source_type IN ('payment_received', 'invoice'))) THEN
    v_date := DATE_TRUNC('month', NEW.entry_date)::DATE;
    WHILE month_is_closed(NEW.business, v_date) LOOP v_date := (v_date + INTERVAL '1 month')::DATE; END LOOP;
    NEW.memo := COALESCE(NEW.memo, '') || ' (belongs to ' || TO_CHAR(NEW.entry_date, 'FMDD Mon YYYY') || ')';
    NEW.entry_date := v_date;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is closed. Choose a later date or ask the owner to reopen it', TO_CHAR(NEW.entry_date, 'FMMonth YYYY');
END;
$$;
DROP TRIGGER IF EXISTS guard_closed_month ON public.ledger_journal_entries;
CREATE TRIGGER guard_closed_month BEFORE INSERT OR UPDATE OR DELETE ON public.ledger_journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_closed_month();

CREATE OR REPLACE FUNCTION public.finance_month_check(p_business TEXT, p_month DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_from DATE := DATE_TRUNC('month', p_month)::DATE;
  v_to DATE := (DATE_TRUNC('month', p_month) + INTERVAL '1 month - 1 day')::DATE;
  v_sheet JSONB; v_checks JSONB := '[]'; v_n INT; v_period finance_periods%ROWTYPE;
BEGIN
  PERFORM assert_finance();
  PERFORM accounting_resolve_business(p_business);
  SELECT * INTO v_period FROM finance_periods WHERE business = p_business AND month = v_from;

  SELECT COUNT(*) INTO v_n FROM bank_statement_lines WHERE business = p_business AND status = 'open' AND line_date BETWEEN v_from AND v_to;
  v_checks := v_checks || jsonb_build_object('key', 'statements', 'label', 'Statement lines matched', 'open', v_n, 'path', 'reconcile');

  SELECT COUNT(*) INTO v_n FROM unmatched_ledger_lines
  WHERE business = p_business AND entry_date BETWEEN v_from AND v_to AND account_key <> 'cash';
  v_checks := v_checks || jsonb_build_object('key', 'ledger', 'label', 'Bank and M-Pesa entries matched', 'open', v_n, 'path', 'reconcile');

  SELECT COUNT(*) INTO v_n FROM finance_stuck_items(p_business) s WHERE s.day <= v_to;
  v_checks := v_checks || jsonb_build_object('key', 'stuck', 'label', 'Nothing stuck or missing from the ledger', 'open', v_n, 'path', 'reconcile');

  SELECT COUNT(*) INTO v_n FROM finance_waiting(p_business) w WHERE w.day <= v_to;
  v_checks := v_checks || jsonb_build_object('key', 'approvals', 'label', 'No approvals waiting', 'open', v_n, 'path', 'approvals');

  v_sheet := get_ledger_balance_sheet(v_to, p_business);
  v_checks := v_checks || jsonb_build_object('key', 'balance', 'label', 'Balance sheet balances', 'open', CASE WHEN (v_sheet->>'balanced')::BOOLEAN THEN 0 ELSE 1 END, 'path', 'reports/balance-sheet');
  v_checks := v_checks || jsonb_build_object('key', 'finished', 'label', 'The month is over', 'open', CASE WHEN v_to < nairobi_today() THEN 0 ELSE 1 END, 'path', NULL);

  RETURN jsonb_build_object('business', p_business, 'month', v_from, 'status', COALESCE(v_period.status, 'open'), 'checks', v_checks,
    'ready', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_checks) c WHERE (c->>'open')::INT > 0),
    'prepared_by', (SELECT name FROM profiles WHERE id = v_period.prepared_by), 'prepared_at', v_period.prepared_at,
    'signed_by', (SELECT name FROM profiles WHERE id = v_period.signed_by), 'signed_at', v_period.signed_at,
    'reopened_at', v_period.reopened_at, 'reopen_reason', v_period.reopen_reason,
    'figures', COALESCE(v_period.figures, jsonb_build_object('profit', (get_ledger_profit_and_loss(v_from, v_to, p_business)->>'net_profit'), 'assets', v_sheet->'total_assets')));
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_close_month(p_business TEXT, p_month DATE, p_step TEXT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month DATE := DATE_TRUNC('month', p_month)::DATE;
  v_check JSONB := finance_month_check(p_business, p_month);
  v_status TEXT := v_check->>'status';
  v_label TEXT := TO_CHAR(v_month, 'FMMonth YYYY');
BEGIN
  IF p_step IN ('prepare', 'sign') AND NOT (v_check->>'ready')::BOOLEAN THEN RAISE EXCEPTION 'Finish the checklist first'; END IF;
  IF p_step = 'prepare' THEN
    IF v_status <> 'open' THEN RAISE EXCEPTION 'This month is already %', v_status; END IF;
    INSERT INTO finance_periods (business, month, status, prepared_by, prepared_at, figures)
    VALUES (p_business, v_month, 'waiting', auth.uid(), NOW(), v_check->'figures')
    ON CONFLICT (business, month) DO UPDATE SET status = 'waiting', prepared_by = auth.uid(), prepared_at = NOW(), figures = EXCLUDED.figures;
    PERFORM notify_roles(ARRAY['super_admin'], 'approval', 'Month ready to sign', v_label || ' for ' || p_business || ' is ready for your signature.');
  ELSIF p_step = 'sign' THEN
    PERFORM assert_owner();
    IF v_status = 'closed' THEN RAISE EXCEPTION 'This month is already closed'; END IF;
    INSERT INTO finance_periods (business, month, status, prepared_by, prepared_at, signed_by, signed_at, figures)
    VALUES (p_business, v_month, 'closed', auth.uid(), NOW(), auth.uid(), NOW(), v_check->'figures')
    ON CONFLICT (business, month) DO UPDATE SET status = 'closed', signed_by = auth.uid(), signed_at = NOW(), figures = EXCLUDED.figures;
    PERFORM notify_roles(ARRAY['finance'], 'finance', 'Month closed', v_label || ' for ' || p_business || ' is signed and closed.');
  ELSIF p_step = 'reopen' THEN
    PERFORM assert_owner();
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION 'Say why the month is reopened'; END IF;
    UPDATE finance_periods SET status = 'open', reopened_by = auth.uid(), reopened_at = NOW(), reopen_reason = TRIM(p_reason), figures = NULL
    WHERE business = p_business AND month = v_month AND status IN ('closed', 'waiting');
    IF NOT FOUND THEN RAISE EXCEPTION 'This month is not closed'; END IF;
    PERFORM notify_roles(ARRAY['finance'], 'finance', 'Month reopened', v_label || ' for ' || p_business || ': ' || TRIM(p_reason));
  ELSE
    RAISE EXCEPTION 'Unknown step';
  END IF;
  PERFORM finance_log(p_business, 'Month ' || CASE p_step WHEN 'prepare' THEN 'sent for signature' WHEN 'sign' THEN 'closed' ELSE 'reopened' END, v_label, jsonb_build_object('reason', p_reason));
  RETURN finance_month_check(p_business, p_month);
END;
$$;

-- ---------- Work that is waiting ----------
CREATE OR REPLACE FUNCTION public.finance_waiting(p_business TEXT)
RETURNS TABLE (kind TEXT, id UUID, business TEXT, title TEXT, detail TEXT, amount NUMERIC, who TEXT, day DATE, at TIMESTAMPTZ, needs_owner BOOLEAN, mine BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM (
    SELECT 'expense', e.id, e.business, e.description, INITCAP(e.category), e.amount, p.name, e.expense_date, e.created_at,
      e.amount > approval_limit_for(e.business), e.created_by = auth.uid()
    FROM expenses e LEFT JOIN profiles p ON p.id = e.created_by WHERE e.status = 'pending'
    UNION ALL
    SELECT r.kind, r.id, r.business, r.title, r.reason, r.amount, p.name, (r.requested_at AT TIME ZONE 'Africa/Nairobi')::DATE, r.requested_at,
      r.kind = 'journal' OR r.amount > approval_limit_for(r.business), r.requested_by = auth.uid()
    FROM finance_requests r LEFT JOIN profiles p ON p.id = r.requested_by WHERE r.status = 'waiting'
    UNION ALL
    SELECT 'cash_handin', c.id, 'expresswash', 'Cash from ' || p.name, COALESCE(c.reference, INITCAP(c.method)), c.amount, p.name,
      (c.created_at AT TIME ZONE 'Africa/Nairobi')::DATE, c.created_at, FALSE, FALSE
    FROM cash_handins c JOIN profiles p ON p.id = c.driver_id WHERE c.status = 'pending'
  ) w (kind, id, business, title, detail, amount, who, day, at, needs_owner, mine)
  WHERE sees_all_books() AND (p_business = 'all' OR w.business = p_business)
  ORDER BY w.at
$$;

-- Money that has not reached the ledger.
CREATE OR REPLACE FUNCTION public.finance_stuck_items(p_business TEXT)
RETURNS TABLE (kind TEXT, id TEXT, business TEXT, title TEXT, detail TEXT, amount NUMERIC, day DATE)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM (
    SELECT 'event', e.id::TEXT, COALESCE(e.business, e.source_system), e.event_type, COALESCE(e.error_message, 'Not posted'), e.amount, (e.received_at AT TIME ZONE 'Africa/Nairobi')::DATE
    FROM ledger_ingest_events e WHERE e.status = 'failed'
    UNION ALL
    SELECT 'payment', p.id::TEXT, COALESCE(p.business, 'expresswash'), 'Payment ' || COALESCE(p.mpesa_receipt_number, p.reference, ''), COALESCE(p.provider_metadata #>> '{accountingReconciliation,error}', 'Not in the ledger'), p.amount,
      (COALESCE(p.completed_at, p.created_at) AT TIME ZONE 'Africa/Nairobi')::DATE
    FROM payments p WHERE p.status::TEXT = 'completed' AND p.posted_journal_entry_id IS NULL
    UNION ALL
    SELECT 'expense', x.id::TEXT, x.business, x.description, 'Approved but not in the ledger', x.amount, x.expense_date
    FROM expenses x WHERE x.status = 'approved' AND x.posted_journal_entry_id IS NULL
    UNION ALL
    SELECT 'daily_total', d.source_system || ':' || d.day || ':' || d.event_type, d.source_system, d.event_type,
      d.event_count || ' sent, ' || COALESCE(g.n, 0) || ' in the ledger', d.total - COALESCE(g.total, 0), d.day
    FROM daily_source_totals d
    LEFT JOIN (SELECT source_system, event_type, (payload->>'_day')::DATE AS day, COUNT(*) n, SUM(amount) total
               FROM ledger_ingest_events WHERE status = 'posted' GROUP BY 1, 2, 3) g
      ON g.source_system = d.source_system AND g.event_type = d.event_type AND g.day = d.day
    WHERE d.event_count <> COALESCE(g.n, 0) OR d.total <> COALESCE(g.total, 0)
  ) s (kind, id, business, title, detail, amount, day)
  WHERE sees_all_books() AND (p_business = 'all' OR s.business = p_business)
  ORDER BY s.day
$$;

CREATE OR REPLACE FUNCTION public.finance_retry_stuck(p_kind TEXT, p_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event ledger_ingest_events%ROWTYPE;
  v_order UUID;
  v_result JSONB;
BEGIN
  PERFORM assert_finance();
  IF p_kind = 'event' THEN
    SELECT * INTO v_event FROM ledger_ingest_events WHERE id = p_id AND status = 'failed';
    IF NOT FOUND THEN RAISE EXCEPTION 'Nothing to send again'; END IF;
    v_result := post_ingested_journal_entry(v_event.source_system, v_event.event_type, v_event.external_id, v_event.amount, v_event.business,
      COALESCE((v_event.payload->>'_day')::DATE, v_event.received_at::DATE), v_event.provider, v_event.currency, NULL, v_event.payload, v_event.idempotency_key,
      v_event.payload->>'_debit', v_event.payload->>'_credit');
  ELSIF p_kind = 'payment' THEN
    SELECT order_id INTO v_order FROM payments WHERE id = p_id;
    v_result := CASE WHEN v_order IS NULL THEN post_payment_received_to_ledger(p_id) ELSE create_invoice_from_delivered_order(v_order) END;
  ELSIF p_kind = 'expense' THEN
    v_result := post_expense_to_ledger(p_id);
  ELSE RAISE EXCEPTION 'This cannot be sent again from here'; END IF;
  IF NOT COALESCE((v_result->>'success')::BOOLEAN, FALSE) THEN RAISE EXCEPTION '%', COALESCE(v_result->>'error', 'It did not go through'); END IF;
  PERFORM finance_log(COALESCE(v_event.business, 'expresswash'), 'Sent to the ledger again', p_kind, jsonb_build_object('id', p_id));
  RETURN v_result;
END;
$$;

-- ---------- Requests ----------
CREATE OR REPLACE FUNCTION public.run_finance_request(p_req finance_requests)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d JSONB := p_req.details; v JSONB; v_id UUID; v_id2 UUID; v_other TEXT;
BEGIN
  CASE p_req.kind
    WHEN 'journal' THEN
      v_id := post_journal_entry('manual_adjustment', NULL, (d->>'entry_date')::DATE, p_req.title || ': ' || p_req.reason, d->'lines', p_req.business);
      v := jsonb_build_object('success', true, 'journal_entry_id', v_id);
    WHEN 'bill' THEN
      v := create_bill_with_lines((d->>'supplier_id')::UUID, (d->>'issue_date')::DATE, (d->>'due_date')::DATE, d->>'notes', d->'lines', TRUE, p_req.business);
      IF (v->>'success')::BOOLEAN THEN
        UPDATE bills SET metadata = metadata || jsonb_build_object('supplier_number', d->>'supplier_number', 'receipt_id', d->>'receipt_id') WHERE id = (v->>'bill_id')::UUID;
      END IF;
    WHEN 'bill_payment' THEN
      v := record_bill_payment((d->>'bill_id')::UUID, p_req.amount, d->>'method', d->>'reference');
    WHEN 'transfer' THEN
      v_other := accounting_resolve_business(d->>'for_business');
      -- One business paid for the other: two entries that always agree.
      v_id := post_journal_entry('manual_adjustment', NULL, (d->>'entry_date')::DATE, 'Paid for ' || v_other || ': ' || p_req.reason, jsonb_build_array(
        jsonb_build_object('account_id', accounting_system_account_id('due_from_business'), 'debit', p_req.amount, 'description', p_req.title),
        jsonb_build_object('account_id', accounting_cash_account_for(p_req.business, d->>'method'), 'credit', p_req.amount, 'description', p_req.title)), p_req.business);
      v_id2 := post_journal_entry('manual_adjustment', NULL, (d->>'entry_date')::DATE, 'Paid by ' || p_req.business || ': ' || p_req.reason, jsonb_build_array(
        jsonb_build_object('account_id', CASE WHEN d->>'category' = 'settle' THEN accounting_cash_account_for(v_other, d->>'method') ELSE expense_account_for(d->>'category') END, 'debit', p_req.amount, 'description', p_req.title),
        jsonb_build_object('account_id', accounting_system_account_id('due_to_business'), 'credit', p_req.amount, 'description', p_req.title)), v_other);
      -- Paying back clears what was owed on both sides.
      IF d->>'category' = 'settle' THEN
        PERFORM settle_between_businesses(p_req.business, v_other, (d->>'entry_date')::DATE);
      END IF;
      v := jsonb_build_object('success', true, 'journal_entry_id', v_id, 'other_entry_id', v_id2);
    WHEN 'refund' THEN
      IF d->>'method' = 'pesapal' THEN
        v := jsonb_build_object('success', true, 'next', 'refund-payment');
      ELSE
        v := record_customer_refund((d->>'invoice_id')::UUID, (d->>'payment_id')::UUID, p_req.amount, (d->>'method')::payment_method, d->>'reference', p_req.reason);
      END IF;
  END CASE;
  IF NOT COALESCE((v->>'success')::BOOLEAN, FALSE) THEN RAISE EXCEPTION '%', COALESCE(v->>'error', 'It could not be saved'); END IF;
  RETURN v;
END;
$$;

-- After a transfer back, the two "due" accounts are netted off in each book.
CREATE OR REPLACE FUNCTION public.settle_between_businesses(p_a TEXT, p_b TEXT, p_date DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b TEXT; v_from NUMERIC; v_to NUMERIC; v_net NUMERIC;
BEGIN
  FOREACH b IN ARRAY ARRAY[p_a, p_b] LOOP
    SELECT COALESCE(SUM(l.debit - l.credit) FILTER (WHERE a.system_key = 'due_from_business'), 0),
           COALESCE(SUM(l.credit - l.debit) FILTER (WHERE a.system_key = 'due_to_business'), 0) INTO v_from, v_to
    FROM ledger_journal_lines l JOIN ledger_journal_entries e ON e.id = l.journal_entry_id JOIN chart_of_accounts a ON a.id = l.account_id
    WHERE e.business = b AND e.status IN ('posted', 'reversed');
    v_net := LEAST(v_from, v_to);
    IF v_net > 0 THEN
      PERFORM post_journal_entry('manual_adjustment', NULL, p_date, 'Settled between businesses', jsonb_build_array(
        jsonb_build_object('account_id', accounting_system_account_id('due_to_business'), 'debit', v_net, 'description', 'Settled'),
        jsonb_build_object('account_id', accounting_system_account_id('due_from_business'), 'credit', v_net, 'description', 'Settled')), b);
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_request(p_kind TEXT, p_business TEXT, p_title TEXT, p_reason TEXT, p_amount NUMERIC, p_details JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_req finance_requests%ROWTYPE;
  v_business TEXT := accounting_write_business(p_business);
  v_debit NUMERIC; v_now BOOLEAN; v_paid NUMERIC; v_payment payments%ROWTYPE;
BEGIN
  IF COALESCE(p_business, 'all') = 'all' THEN RAISE EXCEPTION 'Choose one business first'; END IF;
  IF p_kind <> 'refund' THEN PERFORM assert_finance(); END IF;
  IF COALESCE(TRIM(p_title), '') = '' OR COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION 'Add a title and a reason'; END IF;
  p_amount := ROUND(p_amount, 2);

  IF p_kind = 'journal' THEN
    SELECT ROUND(SUM(COALESCE((l->>'debit')::NUMERIC, 0)), 2) INTO v_debit FROM jsonb_array_elements(p_details->'lines') l;
    IF v_debit IS DISTINCT FROM (SELECT ROUND(SUM(COALESCE((l->>'credit')::NUMERIC, 0)), 2) FROM jsonb_array_elements(p_details->'lines') l) OR COALESCE(v_debit, 0) <= 0 THEN
      RAISE EXCEPTION 'Money in and money out must be equal';
    END IF;
    p_amount := v_debit;
  ELSIF p_kind = 'bill' THEN
    SELECT ROUND(SUM(GREATEST(COALESCE((l->>'quantity')::NUMERIC, 1) * (l->>'unit_price')::NUMERIC, 0) + COALESCE((l->>'tax_amount')::NUMERIC, 0)), 2)
      INTO p_amount FROM jsonb_array_elements(p_details->'lines') l;
    IF NULLIF(TRIM(p_details->>'supplier_number'), '') IS NOT NULL AND (
      EXISTS (SELECT 1 FROM bills WHERE supplier_contact_id = (p_details->>'supplier_id')::UUID AND status <> 'void' AND LOWER(metadata->>'supplier_number') = LOWER(TRIM(p_details->>'supplier_number')))
      OR EXISTS (SELECT 1 FROM finance_requests WHERE kind = 'bill' AND status = 'waiting' AND details->>'supplier_id' = p_details->>'supplier_id' AND LOWER(details->>'supplier_number') = LOWER(TRIM(p_details->>'supplier_number')))) THEN
      RAISE EXCEPTION 'This bill number from this supplier is already entered';
    END IF;
  ELSIF p_kind = 'bill_payment' THEN
    PERFORM 1 FROM bills WHERE id = (p_details->>'bill_id')::UUID AND business = v_business AND balance_due >= p_amount;
    IF NOT FOUND THEN RAISE EXCEPTION 'The payment is more than what is owed'; END IF;
  ELSIF p_kind = 'transfer' THEN
    IF p_details->>'for_business' IS NOT DISTINCT FROM v_business OR p_details->>'for_business' IS NULL THEN RAISE EXCEPTION 'Choose the other business'; END IF;
  ELSIF p_kind = 'refund' THEN
    SELECT * INTO v_payment FROM payments WHERE id = (p_details->>'payment_id')::UUID AND status::TEXT = 'completed' AND COALESCE(business, 'expresswash') = v_business;
    IF NOT FOUND THEN RAISE EXCEPTION 'Only a completed payment can be refunded'; END IF;
    SELECT COALESCE(SUM(amount), 0) INTO v_paid FROM customer_refunds WHERE payment_id = v_payment.id AND status <> 'void';
    SELECT v_paid + COALESCE(SUM(amount), 0) INTO v_paid FROM finance_requests WHERE kind = 'refund' AND status = 'waiting' AND details->>'payment_id' = v_payment.id::TEXT;
    IF p_amount > v_payment.amount - v_paid THEN RAISE EXCEPTION 'Only KES % can still be refunded', v_payment.amount - v_paid; END IF;
    p_details := p_details || jsonb_build_object('method', CASE WHEN v_payment.provider = 'pesapal' THEN 'pesapal' ELSE COALESCE(p_details->>'method', v_payment.method::TEXT) END, 'invoice_id', v_payment.invoice_id);
  ELSE RAISE EXCEPTION 'Unknown request'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Enter the amount'; END IF;
  IF month_is_closed(v_business, COALESCE((p_details->>'entry_date')::DATE, (p_details->>'issue_date')::DATE, nairobi_today())) THEN
    RAISE EXCEPTION 'That month is closed. Choose a later date';
  END IF;

  INSERT INTO finance_requests (kind, business, title, reason, amount, details, requested_by)
  VALUES (p_kind, v_business, LEFT(TRIM(p_title), 200), LEFT(TRIM(p_reason), 1000), p_amount, COALESCE(p_details, '{}'), auth.uid()) RETURNING * INTO v_req;

  -- The owner's own request is already approved. Finance can finish bills, bill
  -- payments and transfers within the limit. Journals always go to the owner.
  v_now := p_kind <> 'refund' AND (is_super_admin() OR (p_kind <> 'journal' AND can_approve(v_business, p_amount)));
  IF v_now THEN RETURN finance_decide(v_req.id, TRUE, NULL); END IF;

  PERFORM notify_roles(CASE WHEN p_kind = 'refund' AND p_amount <= approval_limit_for(v_business) THEN ARRAY['finance', 'super_admin'] ELSE ARRAY['super_admin'] END,
    'approval', 'Waiting for your approval', v_req.title || ', KES ' || TO_CHAR(p_amount, 'FM999,999,990') || ' (' || v_business || ').');
  PERFORM finance_log(v_business, 'Asked for approval', v_req.title, jsonb_build_object('kind', p_kind, 'amount', p_amount, 'id', v_req.id));
  RETURN to_jsonb(v_req);
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_decide(p_id UUID, p_approve BOOLEAN, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_req finance_requests%ROWTYPE; v_result JSONB;
BEGIN
  PERFORM assert_finance();
  SELECT * INTO v_req FROM finance_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF v_req.status <> 'waiting' THEN RAISE EXCEPTION 'This request was already %', v_req.status; END IF;
  IF NOT p_approve AND COALESCE(TRIM(p_note), '') = '' THEN RAISE EXCEPTION 'Say why it is declined'; END IF;
  IF p_approve THEN
    IF v_req.kind = 'journal' THEN PERFORM assert_owner(); ELSE PERFORM assert_can_approve(v_req.business, v_req.amount); END IF;
    v_result := run_finance_request(v_req);
  END IF;
  UPDATE finance_requests SET status = CASE WHEN p_approve THEN 'approved' ELSE 'declined' END, decided_by = auth.uid(), decided_at = NOW(),
    decision_note = NULLIF(TRIM(p_note), ''), result = v_result WHERE id = p_id RETURNING * INTO v_req;
  IF v_req.requested_by <> auth.uid() THEN
    PERFORM notify_user(v_req.requested_by, 'approval', CASE WHEN p_approve THEN 'Approved' ELSE 'Declined' END, v_req.title || COALESCE(': ' || v_req.decision_note, '') || '.');
  END IF;
  PERFORM finance_log(v_req.business, CASE WHEN p_approve THEN 'Approved' ELSE 'Declined' END, v_req.title,
    jsonb_build_object('kind', v_req.kind, 'amount', v_req.amount, 'note', v_req.decision_note, 'id', v_req.id));
  RETURN to_jsonb(v_req);
END;
$$;

-- ---------- Expenses ----------
CREATE OR REPLACE FUNCTION public.finance_add_expense(p_business TEXT, p_expense JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business TEXT := accounting_write_business(p_business); v expenses%ROWTYPE;
BEGIN
  PERFORM assert_finance();
  IF COALESCE(p_business, 'all') = 'all' THEN RAISE EXCEPTION 'Choose one business first'; END IF;
  IF COALESCE((p_expense->>'amount')::NUMERIC, 0) <= 0 THEN RAISE EXCEPTION 'Enter the amount'; END IF;
  IF (p_expense->>'expense_date')::DATE > nairobi_today() THEN RAISE EXCEPTION 'The date cannot be in the future'; END IF;
  IF month_is_closed(v_business, (p_expense->>'expense_date')::DATE) THEN RAISE EXCEPTION 'That month is closed'; END IF;
  INSERT INTO expenses (business, category, amount, vat_amount, description, supplier, reference_number, payment_method, expense_date, created_by, status)
  VALUES (v_business, p_expense->>'category', ROUND((p_expense->>'amount')::NUMERIC, 2), ROUND(COALESCE((p_expense->>'vat_amount')::NUMERIC, 0), 2),
    TRIM(p_expense->>'description'), NULLIF(TRIM(p_expense->>'supplier'), ''), NULLIF(TRIM(p_expense->>'reference'), ''),
    p_expense->>'payment_method', (p_expense->>'expense_date')::DATE, auth.uid(), 'pending') RETURNING * INTO v;
  IF can_approve(v_business, v.amount) THEN PERFORM approve_and_post_expense(v.id); SELECT * INTO v FROM expenses WHERE id = v.id;
  ELSE PERFORM notify_roles(ARRAY['super_admin'], 'approval', 'Waiting for your approval', v.description || ', KES ' || TO_CHAR(v.amount, 'FM999,999,990') || ' (' || v_business || ').');
  END IF;
  RETURN to_jsonb(v);
END;
$$;

CREATE OR REPLACE FUNCTION public.log_expense_decision()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM finance_log(NEW.business, 'Expense entered', NEW.description, jsonb_build_object('amount', NEW.amount, 'id', NEW.id));
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM finance_log(NEW.business, 'Expense ' || NEW.status, NEW.description, jsonb_build_object('amount', NEW.amount, 'id', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS log_expense_decision ON public.expenses;
CREATE TRIGGER log_expense_decision AFTER INSERT OR UPDATE OF status ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.log_expense_decision();

-- ---------- Reconcile ----------
CREATE OR REPLACE FUNCTION public.finance_import_statement(p_business TEXT, p_account TEXT, p_lines JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business TEXT := accounting_write_business(p_business); v_added INT; v_total INT;
BEGIN
  PERFORM assert_finance();
  IF COALESCE(p_business, 'all') = 'all' THEN RAISE EXCEPTION 'Choose one business first'; END IF;
  IF p_account NOT IN ('bank', 'mpesa', 'mpesa_goalhub', 'cash') THEN RAISE EXCEPTION 'Choose the account'; END IF;
  v_total := jsonb_array_length(p_lines);
  IF v_total NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'A statement can have up to 5,000 lines'; END IF;
  -- The same line twice in one file is two payments; the same file twice is not.
  INSERT INTO bank_statement_lines (business, account_key, line_date, description, reference, amount, line_hash, imported_by)
  SELECT v_business, p_account, d, t, r, a, MD5(CONCAT_WS('|', d, a, r, t, ROW_NUMBER() OVER (PARTITION BY d, a, r, t))), auth.uid()
  FROM (SELECT (l->>'date')::DATE d, ROUND((l->>'amount')::NUMERIC, 2) a, NULLIF(TRIM(l->>'reference'), '') r, LEFT(COALESCE(TRIM(l->>'description'), ''), 500) t
        FROM jsonb_array_elements(p_lines) l) x WHERE a <> 0
  ON CONFLICT (business, account_key, line_hash) DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;
  PERFORM finance_log(v_business, 'Statement uploaded', p_account, jsonb_build_object('lines', v_total, 'new', v_added));
  RETURN jsonb_build_object('added', v_added, 'already_there', v_total - v_added, 'matched', finance_auto_match(v_business, p_account));
END;
$$;

CREATE OR REPLACE VIEW public.unmatched_ledger_lines AS
  SELECT l.id, e.business, a.system_key AS account_key, e.id AS entry_id, e.entry_number, e.entry_date, e.memo, (l.debit - l.credit) AS amount,
    CASE e.source_type WHEN 'external' THEN COALESCE(l.metadata->>'reference', e.external_id)
      WHEN 'payment_received' THEN (SELECT COALESCE(p.mpesa_receipt_number, p.reference_number, p.reference) FROM payments p WHERE p.id = e.source_id)
      WHEN 'payment_made' THEN (SELECT p.reference FROM payments_made p WHERE p.id = e.source_id)
      WHEN 'expense' THEN (SELECT x.reference_number FROM expenses x WHERE x.id = e.source_id) END AS reference
  FROM ledger_journal_lines l JOIN ledger_journal_entries e ON e.id = l.journal_entry_id JOIN chart_of_accounts a ON a.id = l.account_id
  WHERE e.status = 'posted' AND e.source_type <> 'reversal' AND a.system_key IN ('bank', 'mpesa', 'mpesa_goalhub', 'cash')
    AND NOT EXISTS (SELECT 1 FROM bank_statement_matches m WHERE m.ledger_line_id = l.id);
REVOKE ALL ON public.unmatched_ledger_lines FROM anon, authenticated;

-- Matches by itself only when there is exactly one candidate on each side.
CREATE OR REPLACE FUNCTION public.finance_auto_match(p_business TEXT, p_account TEXT)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n INT := 0; v_step INT; r RECORD;
BEGIN
  PERFORM assert_finance();
  FOR v_step IN 1..2 LOOP
    FOR r IN
      WITH c AS (
        SELECT s.id AS sid, u.id AS uid, COUNT(*) OVER (PARTITION BY s.id) AS sn, COUNT(*) OVER (PARTITION BY u.id) AS un
        FROM bank_statement_lines s JOIN unmatched_ledger_lines u ON u.business = s.business AND u.account_key = s.account_key AND u.amount = s.amount
          AND ABS(u.entry_date - s.line_date) <= 5
          AND (v_step = 2 OR (LENGTH(COALESCE(u.reference, '')) >= 6 AND (POSITION(LOWER(u.reference) IN LOWER(COALESCE(s.reference, '') || ' ' || s.description)) > 0)))
        WHERE s.business = p_business AND s.account_key = p_account AND s.status = 'open')
      SELECT sid, uid FROM c WHERE sn = 1 AND un = 1
    LOOP
      INSERT INTO bank_statement_matches VALUES (r.uid, r.sid) ON CONFLICT DO NOTHING;
      UPDATE bank_statement_lines SET status = 'matched', matched_at = NOW(), note = CASE v_step WHEN 1 THEN 'Same reference' ELSE 'Same amount and date' END WHERE id = r.sid;
      v_n := v_n + 1;
    END LOOP;
  END LOOP;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_reconcile(p_business TEXT, p_account TEXT, p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_b TEXT := accounting_effective_business(p_business);
BEGIN
  PERFORM assert_finance();
  RETURN jsonb_build_object(
    'ledger_balance', (SELECT COALESCE(SUM(l.debit - l.credit), 0) FROM ledger_journal_lines l JOIN ledger_journal_entries e ON e.id = l.journal_entry_id JOIN chart_of_accounts a ON a.id = l.account_id
      WHERE a.system_key = p_account AND e.status IN ('posted', 'reversed') AND e.entry_date <= p_to AND (v_b IS NULL OR e.business = v_b)),
    'matched', (SELECT COUNT(*) FROM bank_statement_lines WHERE account_key = p_account AND status = 'matched' AND line_date BETWEEN p_from AND p_to AND (v_b IS NULL OR business = v_b)),
    'statement', (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.line_date, s.id), '[]') FROM (SELECT id, business, line_date, description, reference, amount FROM bank_statement_lines
      WHERE account_key = p_account AND status = 'open' AND line_date BETWEEN p_from AND p_to AND (v_b IS NULL OR business = v_b) ORDER BY line_date LIMIT 500) s),
    'ledger', (SELECT COALESCE(jsonb_agg(to_jsonb(u) ORDER BY u.entry_date, u.id), '[]') FROM (SELECT * FROM unmatched_ledger_lines
      WHERE account_key = p_account AND entry_date BETWEEN p_from - 5 AND p_to AND (v_b IS NULL OR business = v_b) ORDER BY entry_date LIMIT 500) u));
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_match(p_line UUID, p_ledger_lines UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s bank_statement_lines%ROWTYPE; v_sum NUMERIC; v_n INT;
BEGIN
  PERFORM assert_finance();
  SELECT * INTO s FROM bank_statement_lines WHERE id = p_line AND status = 'open' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This line is already matched'; END IF;
  SELECT SUM(amount), COUNT(*) INTO v_sum, v_n FROM unmatched_ledger_lines WHERE id = ANY (p_ledger_lines) AND business = s.business AND account_key = s.account_key;
  IF v_n IS DISTINCT FROM CARDINALITY(p_ledger_lines) THEN RAISE EXCEPTION 'One of the entries is already matched'; END IF;
  IF v_sum <> s.amount THEN RAISE EXCEPTION 'The entries add up to KES %, the statement says KES %', v_sum, s.amount; END IF;
  INSERT INTO bank_statement_matches SELECT UNNEST(p_ledger_lines), p_line;
  UPDATE bank_statement_lines SET status = 'matched', matched_by = auth.uid(), matched_at = NOW(), note = 'Matched by hand' WHERE id = p_line;
  PERFORM finance_log(s.business, 'Statement line matched', s.description, jsonb_build_object('amount', s.amount, 'entries', v_n));
END;
$$;

-- A difference needs an entry and a reason, for example a bank charge.
CREATE OR REPLACE FUNCTION public.finance_explain(p_line UUID, p_account_id UUID, p_reason TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s bank_statement_lines%ROWTYPE; v_entry UUID; v_cash UUID; v_a NUMERIC;
BEGIN
  PERFORM assert_finance();
  IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION 'Say what this is'; END IF;
  SELECT * INTO s FROM bank_statement_lines WHERE id = p_line AND status = 'open' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This line is already matched'; END IF;
  v_a := ABS(s.amount);
  PERFORM assert_can_approve(s.business, v_a);
  v_cash := accounting_system_account_id(s.account_key);
  v_entry := post_journal_entry('manual_adjustment', NULL, s.line_date, TRIM(p_reason), CASE WHEN s.amount < 0 THEN
      jsonb_build_array(jsonb_build_object('account_id', p_account_id, 'debit', v_a, 'description', p_reason), jsonb_build_object('account_id', v_cash, 'credit', v_a, 'description', s.description))
    ELSE jsonb_build_array(jsonb_build_object('account_id', v_cash, 'debit', v_a, 'description', s.description), jsonb_build_object('account_id', p_account_id, 'credit', v_a, 'description', p_reason)) END, s.business);
  INSERT INTO bank_statement_matches SELECT id, p_line FROM ledger_journal_lines WHERE journal_entry_id = v_entry AND account_id = v_cash;
  UPDATE bank_statement_lines SET status = 'matched', matched_by = auth.uid(), matched_at = NOW(), note = TRIM(p_reason) WHERE id = p_line;
  PERFORM finance_log(s.business, 'Difference explained', p_reason, jsonb_build_object('amount', s.amount));
  RETURN v_entry;
END;
$$;

-- ---------- Lists for the portal ----------
CREATE OR REPLACE FUNCTION public.finance_money_in(p_business TEXT, p_from DATE, p_to DATE, p_search TEXT DEFAULT NULL, p_page INT DEFAULT 0, p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_b TEXT := accounting_effective_business(p_business); v_q TEXT := '%' || REPLACE(REPLACE(TRIM(COALESCE(p_search, '')), '%', ''), '_', '\_') || '%';
BEGIN
  PERFORM assert_finance();
  RETURN (WITH rows AS (
    SELECT p.id, 'payment' AS kind, COALESCE(p.business, 'expresswash') AS business, COALESCE(p.completed_at, p.created_at) AS at, COALESCE(p.customer_name, o.customer_name) AS who,
      COALESCE('Order ' || o.tracking_code, p.invoice_number) AS what, p.method::TEXT AS method, COALESCE(p.mpesa_receipt_number, p.reference_number, p.reference) AS reference, p.amount,
      p.posted_journal_entry_id AS entry_id, p.order_id, p.invoice_id
    FROM payments p LEFT JOIN orders o ON o.id = p.order_id WHERE p.status::TEXT = 'completed'
    UNION ALL
    SELECT e.id, 'event', COALESCE(e.business, e.source_system), COALESCE((e.payload->>'_at')::TIMESTAMPTZ, e.received_at), e.payload->>'customer', COALESCE(e.payload->>'title', j.memo, e.event_type), e.provider,
      COALESCE(e.payload->>'reference', e.external_id), e.amount, e.journal_entry_id, NULL, NULL
    FROM ledger_ingest_events e LEFT JOIN ledger_journal_entries j ON j.id = e.journal_entry_id
    WHERE e.status = 'posted' AND EXISTS (SELECT 1 FROM ledger_journal_lines l JOIN chart_of_accounts a ON a.id = l.account_id
      WHERE l.journal_entry_id = e.journal_entry_id AND l.debit > 0 AND a.system_key IN ('mpesa_goalhub', 'cash', 'bank', 'mpesa'))
  ), f AS (
    SELECT r.*, EXISTS (SELECT 1 FROM ledger_journal_lines l JOIN bank_statement_matches m ON m.ledger_line_id = l.id WHERE l.journal_entry_id = r.entry_id) AS on_statement FROM rows r
    WHERE (v_b IS NULL OR r.business = v_b) AND (CASE WHEN p_id IS NOT NULL THEN r.id = p_id ELSE
      (r.at AT TIME ZONE 'Africa/Nairobi')::DATE BETWEEN p_from AND p_to AND (v_q = '%%' OR CONCAT_WS(' ', r.who, r.what, r.reference) ILIKE v_q) END))
  SELECT jsonb_build_object('count', COUNT(*), 'total', COALESCE(SUM(amount), 0),
    'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.at DESC), '[]') FROM (SELECT * FROM f ORDER BY at DESC LIMIT 50 OFFSET p_page * 50) x)) FROM f);
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_ledger(p_business TEXT, p_from DATE, p_to DATE, p_search TEXT DEFAULT NULL, p_account UUID DEFAULT NULL, p_page INT DEFAULT 0, p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_b TEXT := accounting_effective_business(p_business); v_q TEXT := '%' || REPLACE(TRIM(COALESCE(p_search, '')), '%', '') || '%';
BEGIN
  PERFORM assert_finance();
  RETURN (WITH f AS (
    SELECT e.* FROM ledger_journal_entries e WHERE (v_b IS NULL OR e.business = v_b) AND (CASE WHEN p_id IS NOT NULL THEN e.id = p_id ELSE
      e.entry_date BETWEEN p_from AND p_to AND (v_q = '%%' OR CONCAT_WS(' ', e.entry_number, e.memo, e.external_id) ILIKE v_q)
      AND (p_account IS NULL OR EXISTS (SELECT 1 FROM ledger_journal_lines l WHERE l.journal_entry_id = e.id AND l.account_id = p_account)) END))
  SELECT jsonb_build_object('count', COUNT(*), 'rows', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', x.id, 'number', x.entry_number, 'date', x.entry_date, 'business', x.business, 'memo', x.memo, 'status', x.status, 'source', x.source_type, 'source_id', x.source_id,
      'reversed_by', x.reversed_entry_id, 'created_at', x.created_at, 'created_by', (SELECT name FROM profiles WHERE id = x.created_by),
      'amount', (SELECT SUM(debit) FROM ledger_journal_lines WHERE journal_entry_id = x.id),
      'lines', (SELECT jsonb_agg(jsonb_build_object('code', a.code, 'account', a.name, 'debit', l.debit, 'credit', l.credit, 'description', l.description) ORDER BY l.credit, a.code)
                FROM ledger_journal_lines l JOIN chart_of_accounts a ON a.id = l.account_id WHERE l.journal_entry_id = x.id)) ORDER BY x.entry_date DESC, x.created_at DESC), '[]')
    FROM (SELECT * FROM f ORDER BY entry_date DESC, created_at DESC LIMIT 50 OFFSET p_page * 50) x)) FROM f);
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_reverse(p_entry UUID, p_date DATE, p_reason TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v UUID; e ledger_journal_entries%ROWTYPE;
BEGIN
  PERFORM assert_finance();
  IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION 'Say why it is reversed'; END IF;
  SELECT * INTO e FROM ledger_journal_entries WHERE id = p_entry;
  PERFORM assert_can_approve(e.business, (SELECT SUM(debit) FROM ledger_journal_lines WHERE journal_entry_id = p_entry));
  IF EXISTS (SELECT 1 FROM ledger_journal_lines l JOIN bank_statement_matches m ON m.ledger_line_id = l.id WHERE l.journal_entry_id = p_entry) THEN
    RAISE EXCEPTION 'This entry is matched to a statement line, so the money really moved';
  END IF;
  v := reverse_journal_entry(p_entry, p_date, TRIM(p_reason));
  PERFORM finance_log(e.business, 'Entry reversed', e.entry_number, jsonb_build_object('reason', p_reason));
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_home(p_business TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_month DATE := DATE_TRUNC('month', nairobi_today())::DATE;
BEGIN
  PERFORM assert_finance();
  RETURN (SELECT jsonb_agg(jsonb_build_object(
    'business', b.slug, 'name', b.name,
    'cash', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', a.system_key, 'name', a.name, 'balance', t.bal) ORDER BY a.code), '[]') FROM chart_of_accounts a
      JOIN LATERAL (SELECT SUM(l.debit - l.credit) bal FROM ledger_journal_lines l JOIN ledger_journal_entries e ON e.id = l.journal_entry_id
        WHERE l.account_id = a.id AND e.business = b.slug AND e.status IN ('posted', 'reversed')) t ON t.bal IS NOT NULL
      WHERE a.system_key IN ('cash', 'bank', 'mpesa', 'mpesa_goalhub')),
    'income', m.income, 'costs', m.costs,
    'owed_to_us', (SELECT COALESCE(SUM(balance), 0) FROM invoices WHERE business = b.slug AND posted_journal_entry_id IS NOT NULL AND status::TEXT NOT IN ('paid', 'void', 'cancelled')),
    'we_owe', (SELECT COALESCE(SUM(balance_due), 0) FROM bills WHERE business = b.slug AND status IN ('open', 'partially_paid', 'overdue')),
    'waiting', (SELECT COUNT(*) FROM finance_waiting(b.slug)),
    'receipts', (SELECT COUNT(*) FROM finance_waiting(b.slug) w WHERE w.kind = 'expense'),
    'stuck', (SELECT COUNT(*) FROM finance_stuck_items(b.slug)),
    'unmatched', (SELECT COUNT(*) FROM bank_statement_lines WHERE business = b.slug AND status = 'open'),
    'last_close', (SELECT MAX(month) FROM finance_periods WHERE business = b.slug AND status = 'closed'),
    'to_close', (SELECT (v_month - INTERVAL '1 month')::DATE WHERE NOT month_is_closed(b.slug, (v_month - INTERVAL '1 month')::DATE))
  ) ORDER BY b.name)
  FROM businesses b CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(l.credit - l.debit) FILTER (WHERE a.account_type = 'income'), 0) income, COALESCE(SUM(l.debit - l.credit) FILTER (WHERE a.account_type = 'expense'), 0) costs
    FROM ledger_journal_lines l JOIN ledger_journal_entries e ON e.id = l.journal_entry_id JOIN chart_of_accounts a ON a.id = l.account_id
    WHERE e.business = b.slug AND e.status IN ('posted', 'reversed') AND e.entry_date >= v_month) m
  WHERE b.active AND (p_business = 'all' OR b.slug = p_business));
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_event_tickets(p_from DATE, p_to DATE)
RETURNS TABLE (event TEXT, sold NUMERIC, refunded NUMERIC, earned NUMERIC, held NUMERIC, orders BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(e.payload->>'event', e.payload->>'title', 'Event'), COALESCE(SUM(e.amount) FILTER (WHERE e.event_type LIKE 'ticket_sale%'), 0),
    COALESCE(SUM(e.amount) FILTER (WHERE e.event_type = 'ticket_refund'), 0), COALESCE(SUM(e.amount) FILTER (WHERE e.event_type = 'ticket_income'), 0),
    COALESCE(SUM(CASE WHEN e.event_type LIKE 'ticket_sale%' THEN e.amount ELSE -e.amount END), 0), COUNT(*) FILTER (WHERE e.event_type LIKE 'ticket_sale%')
  FROM ledger_ingest_events e JOIN ledger_journal_entries j ON j.id = e.journal_entry_id
  WHERE sees_all_books() AND e.event_type LIKE 'ticket_%' AND e.status = 'posted' AND j.entry_date BETWEEN p_from AND p_to
  GROUP BY 1 ORDER BY 2 DESC
$$;

CREATE OR REPLACE FUNCTION public.finance_save_settings(p_business TEXT, p_settings JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v finance_settings%ROWTYPE; v_old JSONB;
BEGIN
  PERFORM assert_owner();
  SELECT to_jsonb(s) INTO v_old FROM finance_settings s WHERE business = p_business;
  UPDATE finance_settings SET approval_limit = COALESCE((p_settings->>'approval_limit')::NUMERIC, approval_limit),
    vat_registered = COALESCE((p_settings->>'vat_registered')::BOOLEAN, vat_registered), vat_rate = COALESCE((p_settings->>'vat_rate')::NUMERIC, vat_rate),
    vat_pin = CASE WHEN p_settings ? 'vat_pin' THEN NULLIF(UPPER(TRIM(p_settings->>'vat_pin')), '') ELSE vat_pin END,
    ledger_start_date = CASE WHEN p_settings ? 'ledger_start_date' THEN NULLIF(p_settings->>'ledger_start_date', '')::DATE ELSE ledger_start_date END,
    updated_at = NOW(), updated_by = auth.uid() WHERE business = p_business RETURNING * INTO v;
  IF NOT FOUND THEN RAISE EXCEPTION 'Business not found'; END IF;
  PERFORM finance_log(p_business, 'Settings changed', p_business, jsonb_build_object('before', v_old, 'after', to_jsonb(v)));
  RETURN to_jsonb(v);
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_save_account(p_id UUID, p_name TEXT, p_type TEXT, p_code TEXT, p_active BOOLEAN DEFAULT TRUE)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v UUID;
BEGIN
  PERFORM assert_finance();
  IF COALESCE(TRIM(p_name), '') = '' THEN RAISE EXCEPTION 'Name the account'; END IF;
  IF p_id IS NULL THEN
    IF p_type NOT IN ('asset', 'liability', 'equity', 'income', 'expense') OR p_code !~ '^[1-9][0-9]{3}$' THEN RAISE EXCEPTION 'Choose a type and a four digit code'; END IF;
    INSERT INTO chart_of_accounts (code, name, account_type, normal_balance) VALUES (p_code, TRIM(p_name), p_type, CASE WHEN p_type IN ('asset', 'expense') THEN 'debit' ELSE 'credit' END) RETURNING id INTO v;
  ELSE
    UPDATE chart_of_accounts SET name = TRIM(p_name), active = CASE WHEN system_key IS NULL THEN p_active ELSE TRUE END WHERE id = p_id RETURNING id INTO v;
  END IF;
  PERFORM finance_log(NULL, 'Account saved', p_name, jsonb_build_object('code', p_code, 'active', p_active));
  RETURN v;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'That code is already used';
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_people()
RETURNS TABLE (id UUID, name TEXT, email TEXT, role TEXT, last_login_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.name, p.email, p.role::TEXT, p.last_login_at FROM profiles p
  WHERE sees_all_books() AND p.is_active AND p.role::TEXT IN ('finance', 'super_admin') ORDER BY p.role::TEXT DESC, p.name
$$;

CREATE OR REPLACE FUNCTION public.finance_set_person(p_email TEXT, p_access BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p profiles%ROWTYPE;
BEGIN
  PERFORM assert_owner();
  SELECT * INTO p FROM profiles WHERE LOWER(email) = LOWER(TRIM(p_email)) AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ask them to make an account on the Expresswash site first, then add them here'; END IF;
  IF p_access AND p.role::TEXT <> 'customer' THEN RAISE EXCEPTION 'This person already has the role %', REPLACE(p.role::TEXT, '_', ' '); END IF;
  IF NOT p_access AND p.role::TEXT <> 'finance' THEN RAISE EXCEPTION 'Only finance access can be removed here'; END IF;
  UPDATE profiles SET role = (CASE WHEN p_access THEN 'finance' ELSE 'customer' END)::user_role WHERE id = p.id;
  PERFORM finance_log(NULL, CASE WHEN p_access THEN 'Finance access given' ELSE 'Finance access removed' END, p.name, '{}');
END;
$$;

CREATE OR REPLACE FUNCTION public.record_daily_totals(p_source TEXT, p_day DATE, p_totals JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM daily_source_totals WHERE source_system = p_source AND day = p_day;
  INSERT INTO daily_source_totals (source_system, day, event_type, event_count, total)
  SELECT p_source, p_day, t->>'event_type', (t->>'count')::INT, (t->>'total')::NUMERIC FROM jsonb_array_elements(p_totals) t;
  RETURN jsonb_build_object('success', true);
END;
$$;

-- ---------- Who may call these ----------
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
    AND (p.proname LIKE 'finance\_%' OR p.proname IN ('is_finance', 'sees_all_books', 'assert_finance', 'assert_owner', 'approval_limit_for', 'can_approve', 'assert_can_approve',
      'month_is_closed', 'guard_closed_month', 'run_finance_request', 'settle_between_businesses', 'log_expense_decision', 'record_daily_totals'))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    IF r.proname NOT IN ('finance_log', 'run_finance_request', 'settle_between_businesses', 'guard_closed_month', 'log_expense_decision', 'record_daily_totals') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
    END IF;
  END LOOP;
END $$;
