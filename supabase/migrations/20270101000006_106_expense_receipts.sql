-- ============================================================
-- Migration 106: Receipts. A driver or the office photographs a
-- receipt, finance checks it, and it is filed under expenses.
-- ============================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('receipts', 'receipts', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.receipt_readings (
  path TEXT PRIMARY KEY,
  read_by UUID NOT NULL,
  fields JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_receipt_readings_who ON public.receipt_readings (read_by, created_at);

CREATE TABLE IF NOT EXISTS public.expense_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business TEXT NOT NULL REFERENCES public.businesses(slug),
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
  path TEXT NOT NULL UNIQUE,
  file_hash TEXT,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'declined')),
  category TEXT NOT NULL,
  supplier TEXT, receipt_number TEXT,
  receipt_date DATE NOT NULL,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  vat_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0 AND vat_amount < amount),
  litres NUMERIC(8,2), price_per_litre NUMERIC(8,2),
  vehicle_plate TEXT, odometer INTEGER,
  paid_with TEXT NOT NULL CHECK (paid_with IN ('company_card', 'company_mpesa', 'collected_cash', 'own_money')),
  note TEXT,
  -- What the photo said, and anything finance should look at twice.
  reading JSONB, checks TEXT[] NOT NULL DEFAULT '{}',
  expense_id UUID UNIQUE REFERENCES public.expenses(id) ON DELETE RESTRICT,
  decided_by UUID, decided_at TIMESTAMPTZ, decision_note TEXT,
  reimbursed_at TIMESTAMPTZ, reimbursed_by UUID, reimbursement_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_file ON public.expense_receipts (business, file_hash) WHERE status <> 'declined';
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_number ON public.expense_receipts (business, LOWER(supplier), LOWER(receipt_number))
  WHERE status <> 'declined' AND supplier IS NOT NULL AND receipt_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_receipts_uploader ON public.expense_receipts (uploaded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_receipts_waiting ON public.expense_receipts (business, created_at) WHERE status = 'waiting';

ALTER TABLE public.receipt_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.receipt_readings FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.expense_receipts FROM anon, authenticated;
CREATE POLICY expense_receipts_read ON public.expense_receipts FOR SELECT TO authenticated
  USING (uploaded_by = auth.uid() OR accounting_can_see_business(business));

CREATE POLICY receipts_add_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'receipts' AND split_part(name, '/', 1) = auth.uid()::TEXT AND (is_driver() OR accounting_is_admin()));
CREATE POLICY receipts_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'receipts' AND (split_part(name, '/', 1) = auth.uid()::TEXT
    OR EXISTS (SELECT 1 FROM public.expense_receipts r WHERE r.path = name AND accounting_can_see_business(r.business))));

-- ---------- Expenses can only move through the approval functions ----------
CREATE OR REPLACE FUNCTION public.guard_expense_row()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF is_direct_client_write() THEN
    IF TG_OP = 'DELETE' THEN
      IF OLD.status = 'approved' OR OLD.posted_journal_entry_id IS NOT NULL THEN RAISE EXCEPTION 'Approved expenses stay on record'; END IF;
      RETURN OLD;
    ELSIF TG_OP = 'INSERT' THEN
      NEW.status := 'pending'; NEW.approved_by := NULL; NEW.approved_at := NULL; NEW.posted_journal_entry_id := NULL; NEW.created_by := auth.uid();
    ELSIF OLD.status <> 'pending' OR NEW.status <> OLD.status OR NEW.posted_journal_entry_id IS DISTINCT FROM OLD.posted_journal_entry_id
      OR NEW.business IS DISTINCT FROM OLD.business OR NEW.created_by <> OLD.created_by THEN
      RAISE EXCEPTION 'Use approve or decline';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  -- VAT can only be claimed by a registered business.
  IF NEW.vat_amount > 0 AND NOT EXISTS (SELECT 1 FROM finance_settings WHERE business = NEW.business AND vat_registered) THEN NEW.vat_amount := 0; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_expense_row ON public.expenses;
CREATE TRIGGER guard_expense_row BEFORE INSERT OR UPDATE OR DELETE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.guard_expense_row();

-- ---------- Send a receipt ----------
CREATE OR REPLACE FUNCTION public.submit_receipt(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  v_driver BOOLEAN := is_driver();
  v_business TEXT := CASE WHEN is_driver() THEN 'expresswash' ELSE NULLIF(p->>'business', '') END;
  v_path TEXT := p->>'path';
  v_hash TEXT; v_reading JSONB; v_row expense_receipts%ROWTYPE; v_expense UUID; v_name TEXT;
  v_amount NUMERIC := ROUND((p->>'amount')::NUMERIC, 2);
  v_vat NUMERIC := ROUND(COALESCE((p->>'vat_amount')::NUMERIC, 0), 2);
  v_date DATE := (p->>'receipt_date')::DATE;
  v_litres NUMERIC := (p->>'litres')::NUMERIC; v_price NUMERIC := (p->>'price_per_litre')::NUMERIC;
  v_plate TEXT := NULLIF(UPPER(REGEXP_REPLACE(COALESCE(p->>'vehicle_plate', ''), '\s', '', 'g')), '');
  v_odo INTEGER := (p->>'odometer')::INTEGER; v_last INTEGER;
  v_checks TEXT[] := '{}'; v_due NUMERIC; v_constraint TEXT;
BEGIN
  IF NOT v_driver AND NOT (v_business IS NOT NULL AND accounting_can_see_business(v_business)) THEN
    RAISE EXCEPTION 'You cannot send receipts for this business' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM expense_receipts WHERE path = v_path AND uploaded_by = v_me;
  IF FOUND THEN RETURN to_jsonb(v_row); END IF;

  SELECT metadata->>'eTag' INTO v_hash FROM storage.objects WHERE bucket_id = 'receipts' AND name = v_path AND split_part(name, '/', 1) = v_me::TEXT;
  IF NOT FOUND THEN RAISE EXCEPTION 'Add the photo of the receipt first'; END IF;
  IF COALESCE(v_amount, 0) <= 0 THEN RAISE EXCEPTION 'Enter the amount'; END IF;
  IF v_vat < 0 OR v_vat >= v_amount THEN RAISE EXCEPTION 'The VAT must be less than the amount'; END IF;
  IF v_date IS NULL OR v_date > nairobi_today() THEN RAISE EXCEPTION 'Check the date on the receipt'; END IF;
  IF COALESCE(p->>'category', '') NOT IN ('fuel', 'supplies', 'salary', 'rent', 'utilities', 'marketing', 'maintenance', 'other')
    OR (v_driver AND p->>'category' NOT IN ('fuel', 'maintenance', 'supplies', 'other')) THEN RAISE EXCEPTION 'Choose what it was for'; END IF;
  IF COALESCE(p->>'paid_with', '') NOT IN ('company_card', 'company_mpesa', 'collected_cash', 'own_money') THEN RAISE EXCEPTION 'Choose how it was paid'; END IF;
  IF p->>'paid_with' = 'collected_cash' THEN
    IF NOT v_driver THEN RAISE EXCEPTION 'Only a driver can pay from collected cash'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(v_me::TEXT, 3));
    SELECT to_remit INTO v_due FROM get_driver_cash_summary(v_me);
    IF v_amount > v_due THEN RAISE EXCEPTION 'You are holding KES %', v_due; END IF;
  END IF;

  -- Nothing here stops the driver. Finance sees what to look at.
  SELECT fields INTO v_reading FROM receipt_readings WHERE path = v_path;
  IF v_reading IS NOT NULL AND ABS(COALESCE((v_reading->>'amount')::NUMERIC, v_amount) - v_amount) > 1 THEN v_checks := v_checks || 'amount_differs'::TEXT; END IF;
  IF v_reading IS NOT NULL AND COALESCE(v_reading->>'receipt_date', v_date::TEXT) <> v_date::TEXT THEN v_checks := v_checks || 'date_differs'::TEXT; END IF;
  IF v_date < nairobi_today() - 14 THEN v_checks := v_checks || 'old_receipt'::TEXT; END IF;
  IF p->>'category' = 'fuel' THEN
    IF v_driver AND v_plate IS NULL THEN SELECT UPPER(REGEXP_REPLACE(vehicle_plate, '\s', '', 'g')) INTO v_plate FROM drivers WHERE id = v_me; END IF;
    IF v_litres > 0 AND v_price > 0 AND ABS(v_litres * v_price - v_amount) > GREATEST(20, v_amount * 0.02) THEN v_checks := v_checks || 'litres_do_not_match'::TEXT; END IF;
    IF v_plate IS NOT NULL AND v_odo IS NOT NULL THEN
      SELECT MAX(odometer) INTO v_last FROM expense_receipts WHERE vehicle_plate = v_plate AND status <> 'declined' AND receipt_date <= v_date;
      IF v_odo < v_last THEN v_checks := v_checks || 'odometer_went_back'::TEXT; END IF;
    END IF;
  END IF;

  SELECT name INTO v_name FROM profiles WHERE id = v_me;
  BEGIN
    INSERT INTO expense_receipts (business, uploaded_by, path, file_hash, category, supplier, receipt_number, receipt_date, amount, vat_amount, litres, price_per_litre, vehicle_plate, odometer, paid_with, note, reading, checks)
    VALUES (v_business, v_me, v_path, v_hash, p->>'category', NULLIF(LEFT(TRIM(p->>'supplier'), 200), ''), NULLIF(LEFT(TRIM(p->>'receipt_number'), 80), ''), v_date, v_amount, v_vat,
      NULLIF(v_litres, 0), NULLIF(v_price, 0), v_plate, v_odo, p->>'paid_with', NULLIF(LEFT(TRIM(p->>'note'), 500), ''), v_reading, v_checks) RETURNING * INTO v_row;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This receipt was already sent';
  END;
  INSERT INTO expenses (business, category, amount, vat_amount, description, reference_number, driver_id, supplier, payment_method, expense_date, receipt_path, created_by, status)
  VALUES (v_business, v_row.category, v_amount, v_vat,
    INITCAP(v_row.category) || COALESCE(', ' || v_row.supplier, '') || COALESCE(', ' || v_plate, ''), v_row.receipt_number, CASE WHEN v_driver THEN v_me END, v_row.supplier,
    CASE v_row.paid_with WHEN 'company_card' THEN 'card' WHEN 'company_mpesa' THEN 'mpesa' WHEN 'collected_cash' THEN 'cash' ELSE 'own_money' END, v_date, v_path, v_me, 'pending')
  RETURNING id INTO v_expense;
  UPDATE expense_receipts SET expense_id = v_expense WHERE id = v_row.id RETURNING * INTO v_row;
  PERFORM notify_roles(ARRAY['finance', 'super_admin'], 'receipt', 'New receipt to check',
    v_name || ' sent a ' || v_row.category || ' receipt for KES ' || TO_CHAR(v_amount, 'FM999,999,990') || ' (' || v_business || ').');
  RETURN to_jsonb(v_row);
END;
$$;

-- ---------- Check a receipt ----------
CREATE OR REPLACE FUNCTION public.decide_receipt(p_id UUID, p_approve BOOLEAN, p_note TEXT DEFAULT NULL, p_changes JSONB DEFAULT '{}')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r expense_receipts%ROWTYPE; v_before JSONB;
BEGIN
  SELECT * INTO r FROM expense_receipts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT accounting_can_see_business(r.business) THEN RAISE EXCEPTION 'Receipt not found' USING ERRCODE = '42501'; END IF;
  IF r.status <> 'waiting' THEN RAISE EXCEPTION 'This receipt was already %', r.status; END IF;
  IF NOT p_approve THEN
    IF COALESCE(TRIM(p_note), '') = '' THEN RAISE EXCEPTION 'Say why, so they can send it again'; END IF;
    UPDATE expense_receipts SET decision_note = TRIM(p_note) WHERE id = p_id;
    PERFORM reject_unposted_expense(r.expense_id);
  ELSE
    IF r.uploaded_by = auth.uid() AND NOT is_super_admin() AND owner_exists() THEN RAISE EXCEPTION 'Someone else has to approve your own receipt'; END IF;
    v_before := jsonb_build_object('amount', r.amount, 'vat_amount', r.vat_amount, 'category', r.category, 'receipt_date', r.receipt_date, 'supplier', r.supplier);
    r.amount := COALESCE(ROUND((p_changes->>'amount')::NUMERIC, 2), r.amount);
    r.vat_amount := COALESCE(ROUND((p_changes->>'vat_amount')::NUMERIC, 2), r.vat_amount);
    r.category := COALESCE(p_changes->>'category', r.category);
    r.receipt_date := COALESCE((p_changes->>'receipt_date')::DATE, r.receipt_date);
    r.supplier := COALESCE(NULLIF(TRIM(p_changes->>'supplier'), ''), r.supplier);
    IF r.receipt_date > nairobi_today() THEN RAISE EXCEPTION 'The date cannot be in the future'; END IF;
    UPDATE expense_receipts SET amount = r.amount, vat_amount = r.vat_amount, category = r.category, receipt_date = r.receipt_date, supplier = r.supplier,
      decision_note = NULLIF(TRIM(p_note), '') WHERE id = p_id;
    -- A receipt from a closed month is filed in the first open one.
    WHILE month_is_closed(r.business, r.receipt_date) LOOP r.receipt_date := (DATE_TRUNC('month', r.receipt_date) + INTERVAL '1 month')::DATE; END LOOP;
    UPDATE expenses SET amount = r.amount, vat_amount = r.vat_amount, category = r.category, expense_date = r.receipt_date, supplier = r.supplier WHERE id = r.expense_id;
    PERFORM approve_and_post_expense(r.expense_id);
    IF p_changes <> '{}' THEN PERFORM finance_log(r.business, 'Receipt corrected', r.supplier, jsonb_build_object('before', v_before, 'changes', p_changes, 'id', r.id)); END IF;
  END IF;
  SELECT * INTO r FROM expense_receipts WHERE id = p_id;
  RETURN to_jsonb(r);
END;
$$;

-- The receipt follows its expense, wherever that is approved.
CREATE OR REPLACE FUNCTION public.receipt_follows_expense()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r expense_receipts%ROWTYPE;
BEGIN
  IF NEW.status = OLD.status OR NEW.status NOT IN ('approved', 'rejected') THEN RETURN NEW; END IF;
  UPDATE expense_receipts SET status = CASE NEW.status WHEN 'approved' THEN 'approved' ELSE 'declined' END, decided_by = auth.uid(), decided_at = NOW()
  WHERE expense_id = NEW.id AND status = 'waiting' RETURNING * INTO r;
  IF FOUND AND r.uploaded_by IS DISTINCT FROM auth.uid() THEN
    PERFORM notify_user(r.uploaded_by, 'receipt', CASE WHEN r.status = 'approved' THEN 'Receipt approved' ELSE 'Receipt declined' END,
      'Your ' || r.category || ' receipt for KES ' || TO_CHAR(r.amount, 'FM999,999,990') || CASE WHEN r.status = 'approved' THEN ' is approved'
        || CASE WHEN r.paid_with = 'own_money' THEN '. You will be paid back' ELSE '' END ELSE ' was declined' || COALESCE(': ' || r.decision_note, '') END || '.');
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS receipt_follows_expense ON public.expenses;
CREATE TRIGGER receipt_follows_expense AFTER UPDATE OF status ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.receipt_follows_expense();

-- Pay back someone who used their own money.
CREATE OR REPLACE FUNCTION public.reimburse_receipt(p_id UUID, p_method TEXT, p_reference TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r expense_receipts%ROWTYPE;
BEGIN
  SELECT * INTO r FROM expense_receipts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT accounting_can_see_business(r.business) THEN RAISE EXCEPTION 'Receipt not found' USING ERRCODE = '42501'; END IF;
  IF r.status <> 'approved' OR r.paid_with <> 'own_money' THEN RAISE EXCEPTION 'There is nothing to pay back'; END IF;
  IF r.reimbursed_at IS NOT NULL THEN RAISE EXCEPTION 'This was already paid back'; END IF;
  IF r.uploaded_by = auth.uid() AND NOT is_super_admin() AND owner_exists() THEN RAISE EXCEPTION 'Someone else has to pay back your own receipt'; END IF;
  IF p_method NOT IN ('cash', 'mpesa', 'bank_transfer') THEN RAISE EXCEPTION 'Choose how it was paid back'; END IF;
  IF p_method <> 'cash' AND COALESCE(TRIM(p_reference), '') = '' THEN RAISE EXCEPTION 'Add the payment reference'; END IF;
  PERFORM assert_can_approve(r.business, r.amount);
  PERFORM post_journal_entry('manual_adjustment', NULL, nairobi_today(), 'Paid back to ' || (SELECT name FROM profiles WHERE id = r.uploaded_by) || COALESCE(' (' || NULLIF(TRIM(p_reference), '') || ')', ''), jsonb_build_array(
    jsonb_build_object('account_id', accounting_system_account_id('staff_payable'), 'debit', r.amount, 'description', 'Receipt paid back'),
    jsonb_build_object('account_id', accounting_cash_account_for(r.business, p_method), 'credit', r.amount, 'description', 'Receipt paid back')), r.business);
  UPDATE expense_receipts SET reimbursed_at = NOW(), reimbursed_by = auth.uid(), reimbursement_reference = NULLIF(TRIM(p_reference), '') WHERE id = p_id RETURNING * INTO r;
  PERFORM notify_user(r.uploaded_by, 'receipt', 'You have been paid back', 'KES ' || TO_CHAR(r.amount, 'FM999,999,990') || ' for your ' || r.category || ' receipt.');
  PERFORM finance_log(r.business, 'Receipt paid back', r.supplier, jsonb_build_object('amount', r.amount, 'id', r.id));
  RETURN to_jsonb(r);
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_receipts(p_business TEXT, p_status TEXT DEFAULT NULL, p_page INT DEFAULT 0, p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM assert_finance();
  RETURN (WITH f AS (SELECT r.*, p.name AS who, p.role::TEXT AS who_role, (SELECT name FROM profiles WHERE id = r.decided_by) AS decided_by_name, e.posted_journal_entry_id,
      r.amount > approval_limit_for(r.business) AS needs_owner, r.uploaded_by = auth.uid() AS mine
    FROM expense_receipts r JOIN profiles p ON p.id = r.uploaded_by LEFT JOIN expenses e ON e.id = r.expense_id
    WHERE CASE WHEN p_id IS NOT NULL THEN r.id = p_id ELSE (p_business = 'all' OR r.business = p_business)
      AND (p_status IS NULL OR r.status = p_status OR (p_status = 'pay_back' AND r.status = 'approved' AND r.paid_with = 'own_money' AND r.reimbursed_at IS NULL)) END)
  SELECT jsonb_build_object('count', COUNT(*), 'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]')
    FROM (SELECT * FROM f ORDER BY created_at DESC LIMIT 50 OFFSET p_page * 50) x)) FROM f);
END;
$$;

-- Cash a driver spent on a receipt is no longer cash to hand in.
CREATE OR REPLACE FUNCTION public.get_driver_cash_summary(p_driver_id UUID, p_day DATE DEFAULT NULL)
RETURNS TABLE (total_collected NUMERIC, remitted NUMERIC, to_remit NUMERIC, waiting NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_day DATE := COALESCE(p_day, nairobi_today());
  v_all NUMERIC; v_confirmed NUMERIC; v_spent NUMERIC;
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
  SELECT COALESCE(SUM(amount), 0) INTO v_spent FROM expense_receipts WHERE uploaded_by = p_driver_id AND paid_with = 'collected_cash' AND status <> 'declined';
  to_remit := v_all - v_confirmed - waiting - v_spent;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_receipt(JSONB), public.decide_receipt(UUID, BOOLEAN, TEXT, JSONB), public.reimburse_receipt(UUID, TEXT, TEXT),
  public.finance_receipts(TEXT, TEXT, INT, UUID), public.receipt_follows_expense(), public.guard_expense_row() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_receipt(JSONB), public.decide_receipt(UUID, BOOLEAN, TEXT, JSONB), public.reimburse_receipt(UUID, TEXT, TEXT),
  public.finance_receipts(TEXT, TEXT, INT, UUID) TO authenticated;

-- Bills, supplier payments and refunds are written by their functions only.
REVOKE INSERT, UPDATE, DELETE ON public.bills, public.bill_lines, public.payments_made, public.customer_refunds, public.credit_notes, public.credit_note_lines FROM anon, authenticated;
