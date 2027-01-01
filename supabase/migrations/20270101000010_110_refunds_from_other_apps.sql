-- One approval queue for both apps. A connected app asks here before it sends a
-- refund, and collects the answer. The app that took the money sends it back.

ALTER TABLE public.finance_requests ALTER COLUMN requested_by DROP NOT NULL;
ALTER TABLE public.finance_requests ADD COLUMN IF NOT EXISTS source_system TEXT, ADD COLUMN IF NOT EXISTS external_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_requests_source ON public.finance_requests (source_system, external_id) WHERE source_system IS NOT NULL;
ALTER TABLE public.finance_requests DROP CONSTRAINT IF EXISTS finance_requests_asked;
ALTER TABLE public.finance_requests ADD CONSTRAINT finance_requests_asked CHECK (requested_by IS NOT NULL OR (source_system IS NOT NULL AND external_id IS NOT NULL));

CREATE OR REPLACE FUNCTION public.sync_refund_requests(p_source TEXT, p_requests JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r JSONB; v_business TEXT := accounting_resolve_business(p_source); v_id UUID; v_amount NUMERIC;
BEGIN
  FOR r IN SELECT * FROM jsonb_array_elements(p_requests) LOOP
    v_amount := ROUND((r->>'amount')::NUMERIC, 2);
    IF COALESCE(r->>'id', '') = '' OR COALESCE(v_amount, 0) <= 0 THEN CONTINUE; END IF;
    INSERT INTO finance_requests (kind, business, title, reason, amount, details, source_system, external_id)
    VALUES ('refund', v_business, LEFT('Refund' || COALESCE(' ' || NULLIF(r->>'customer', ''), ''), 200), COALESCE(NULLIF(LEFT(r->>'reason', 1000), ''), 'No reason given'), v_amount,
      jsonb_build_object('method', 'pesapal', 'reference', r->>'reference', 'asked_by', LEFT(r->>'asked_by', 200)), p_source, r->>'id')
    ON CONFLICT (source_system, external_id) WHERE source_system IS NOT NULL DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
      PERFORM notify_roles(CASE WHEN v_amount <= approval_limit_for(v_business) THEN ARRAY['finance', 'super_admin'] ELSE ARRAY['super_admin'] END,
        'approval', 'Waiting for your approval', 'Refund, KES ' || TO_CHAR(v_amount, 'FM999,999,990') || ' (' || v_business || ').');
      PERFORM finance_log(v_business, 'Asked for approval', 'Refund', jsonb_build_object('amount', v_amount, 'asked_by', r->>'asked_by', 'id', v_id));
    END IF;
    v_id := NULL;
  END LOOP;
  -- An amount that changed after it was approved is not approved.
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.external_id, 'status', f.status, 'amount', f.amount, 'note', f.decision_note)), '[]')
    FROM finance_requests f WHERE f.source_system = p_source AND f.external_id IN (SELECT x->>'id' FROM jsonb_array_elements(p_requests) x));
END;
$$;
REVOKE ALL ON FUNCTION public.sync_refund_requests(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_refund_requests(TEXT, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.run_finance_request(p_req finance_requests)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      IF p_req.source_system IS NOT NULL THEN
        v := jsonb_build_object('success', true, 'next', 'source-app');
      ELSIF d->>'method' = 'pesapal' THEN
        v := jsonb_build_object('success', true, 'next', 'refund-payment');
      ELSE
        v := record_customer_refund((d->>'invoice_id')::UUID, (d->>'payment_id')::UUID, p_req.amount, (d->>'method')::payment_method, d->>'reference', p_req.reason);
      END IF;
  END CASE;
  IF NOT COALESCE((v->>'success')::BOOLEAN, FALSE) THEN RAISE EXCEPTION '%', COALESCE(v->>'error', 'It could not be saved'); END IF;
  RETURN v;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finance_waiting(p_business text)
 RETURNS TABLE(kind text, id uuid, business text, title text, detail text, amount numeric, who text, day date, at timestamp with time zone, needs_owner boolean, mine boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT * FROM (
    SELECT 'expense', e.id, e.business, e.description, INITCAP(e.category), e.amount, p.name, e.expense_date, e.created_at,
      e.amount > approval_limit_for(e.business), e.created_by = auth.uid()
    FROM expenses e LEFT JOIN profiles p ON p.id = e.created_by WHERE e.status = 'pending'
    UNION ALL
    SELECT r.kind, r.id, r.business, r.title, r.reason, r.amount, COALESCE(p.name, r.details->>'asked_by'), (r.requested_at AT TIME ZONE 'Africa/Nairobi')::DATE, r.requested_at,
      r.kind = 'journal' OR r.amount > approval_limit_for(r.business), COALESCE(r.requested_by = auth.uid(), FALSE)
    FROM finance_requests r LEFT JOIN profiles p ON p.id = r.requested_by WHERE r.status = 'waiting'
    UNION ALL
    SELECT 'cash_handin', c.id, 'expresswash', 'Cash from ' || p.name, COALESCE(c.reference, INITCAP(c.method)), c.amount, p.name,
      (c.created_at AT TIME ZONE 'Africa/Nairobi')::DATE, c.created_at, FALSE, FALSE
    FROM cash_handins c JOIN profiles p ON p.id = c.driver_id WHERE c.status = 'pending'
  ) w (kind, id, business, title, detail, amount, who, day, at, needs_owner, mine)
  WHERE sees_all_books() AND (p_business = 'all' OR w.business = p_business)
  ORDER BY w.at
$function$;
