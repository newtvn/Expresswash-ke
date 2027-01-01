-- An admin approves any amount too, after the second sign-in step.
-- Someone other than the owner never approves their own request above the limit.
CREATE OR REPLACE FUNCTION public.is_approver() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT is_super_admin() OR (COALESCE(current_profile_role() = 'admin', FALSE) AND COALESCE(auth.jwt()->>'aal', '') = 'aal2')
$$;
CREATE OR REPLACE FUNCTION public.can_approve_own(p_business TEXT, p_amount NUMERIC) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT is_super_admin() OR (can_approve(p_business, p_amount) AND (p_amount <= approval_limit_for(p_business) OR NOT owner_exists()))
$$;
REVOKE ALL ON FUNCTION public.is_approver(), public.can_approve_own(TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approver(), public.can_approve_own(TEXT, NUMERIC) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_approve(p_business text, p_amount numeric)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT is_approver()
    OR (accounting_can_see_business(p_business) AND (p_amount <= approval_limit_for(p_business) OR NOT owner_exists()))
$function$;

CREATE OR REPLACE FUNCTION public.sees_all_books()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT is_approver() OR is_finance()
$function$;

CREATE OR REPLACE FUNCTION public.assert_can_approve(p_business text, p_amount numeric)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT can_approve(p_business, p_amount) THEN
    RAISE EXCEPTION 'Above KES %, the owner or an admin approves in the finance portal', TO_CHAR(approval_limit_for(p_business), 'FM999,999,990') USING ERRCODE = '42501';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finance_request(p_kind text, p_business text, p_title text, p_reason text, p_amount numeric, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- The owner's own request is already approved. Others finish bills, bill payments
  -- and transfers within the limit. Journals always go to the owner or an admin.
  v_now := p_kind <> 'refund' AND (is_super_admin() OR (p_kind <> 'journal' AND can_approve_own(v_business, p_amount)));
  IF v_now THEN RETURN finance_decide(v_req.id, TRUE, NULL); END IF;

  PERFORM notify_roles(CASE WHEN p_kind = 'refund' AND p_amount <= approval_limit_for(v_business) THEN ARRAY['finance', 'admin', 'super_admin'] ELSE ARRAY['admin', 'super_admin'] END,
    'approval', 'Waiting for your approval', v_req.title || ', KES ' || TO_CHAR(p_amount, 'FM999,999,990') || ' (' || v_business || ').');
  PERFORM finance_log(v_business, 'Asked for approval', v_req.title, jsonb_build_object('kind', p_kind, 'amount', p_amount, 'id', v_req.id));
  RETURN to_jsonb(v_req);
END;
$function$;

CREATE OR REPLACE FUNCTION public.finance_decide(p_id uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_req finance_requests%ROWTYPE; v_result JSONB;
BEGIN
  PERFORM assert_finance();
  SELECT * INTO v_req FROM finance_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF v_req.status <> 'waiting' THEN RAISE EXCEPTION 'This request was already %', v_req.status; END IF;
  IF NOT p_approve AND COALESCE(TRIM(p_note), '') = '' THEN RAISE EXCEPTION 'Say why it is declined'; END IF;
  IF p_approve THEN
    IF v_req.requested_by = auth.uid() AND NOT is_super_admin() AND owner_exists() AND (v_req.kind = 'journal' OR NOT can_approve_own(v_req.business, v_req.amount)) THEN RAISE EXCEPTION 'Someone else has to approve your own request' USING ERRCODE = '42501'; END IF;
    IF v_req.kind = 'journal' THEN
      IF NOT is_approver() THEN RAISE EXCEPTION 'The owner or an admin approves manual entries' USING ERRCODE = '42501'; END IF;
    ELSE PERFORM assert_can_approve(v_req.business, v_req.amount); END IF;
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
$function$;

CREATE OR REPLACE FUNCTION public.approve_and_post_expense(p_expense_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_expense expenses%ROWTYPE;
  v_post_result JSONB;
BEGIN
  IF NOT accounting_is_admin() THEN
    RAISE EXCEPTION 'Only admins can approve expenses' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_expense FROM expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND OR NOT accounting_can_see_business(v_expense.business) THEN
    RAISE EXCEPTION 'Expense not found or not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_expense.status = 'rejected' THEN
    RAISE EXCEPTION 'Rejected expenses cannot be approved';
  END IF;

  IF v_expense.status <> 'approved' THEN
    PERFORM assert_can_approve(v_expense.business, v_expense.amount);
    IF v_expense.created_by = auth.uid() AND NOT can_approve_own(v_expense.business, v_expense.amount) THEN RAISE EXCEPTION 'Someone else has to approve your own request' USING ERRCODE = '42501'; END IF;
    UPDATE expenses
    SET status = 'approved', approved_by = auth.uid(), approved_at = NOW()
    WHERE id = p_expense_id;
  END IF;

  v_post_result := post_expense_to_ledger(p_expense_id);
  RETURN v_post_result || jsonb_build_object('expense_id', p_expense_id, 'status', 'approved');
END;
$function$;

CREATE OR REPLACE FUNCTION public.finance_add_expense(p_business text, p_expense jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  IF can_approve_own(v_business, v.amount) THEN PERFORM approve_and_post_expense(v.id); SELECT * INTO v FROM expenses WHERE id = v.id;
  ELSE PERFORM notify_roles(ARRAY['admin', 'super_admin'], 'approval', 'Waiting for your approval', v.description || ', KES ' || TO_CHAR(v.amount, 'FM999,999,990') || ' (' || v_business || ').');
  END IF;
  RETURN to_jsonb(v);
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_refund_requests(p_source text, p_requests jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      PERFORM notify_roles(CASE WHEN v_amount <= approval_limit_for(v_business) THEN ARRAY['finance', 'admin', 'super_admin'] ELSE ARRAY['admin', 'super_admin'] END,
        'approval', 'Waiting for your approval', 'Refund, KES ' || TO_CHAR(v_amount, 'FM999,999,990') || ' (' || v_business || ').');
      PERFORM finance_log(v_business, 'Asked for approval', 'Refund', jsonb_build_object('amount', v_amount, 'asked_by', r->>'asked_by', 'id', v_id));
    END IF;
    v_id := NULL;
  END LOOP;
  -- An amount that changed after it was approved is not approved.
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.external_id, 'status', f.status, 'amount', f.amount, 'note', f.decision_note)), '[]')
    FROM finance_requests f WHERE f.source_system = p_source AND f.external_id IN (SELECT x->>'id' FROM jsonb_array_elements(p_requests) x));
END;
$function$;

CREATE OR REPLACE FUNCTION public.finance_people()
 RETURNS TABLE(id uuid, name text, email text, role text, last_login_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.name, p.email, p.role::TEXT, p.last_login_at FROM profiles p
  WHERE sees_all_books() AND p.is_active AND p.role::TEXT IN ('finance', 'admin', 'super_admin') ORDER BY p.role::TEXT DESC, p.name
$function$;
