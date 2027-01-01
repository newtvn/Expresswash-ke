-- What the finance portal still needs: contacts kept by business, money owed by
-- age, payment reminders and money in by week.

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'expresswash' REFERENCES public.businesses(slug);
CREATE INDEX IF NOT EXISTS idx_contacts_business_name ON public.contacts (business, name);
DROP POLICY IF EXISTS contacts_admin_all ON public.contacts;
DROP POLICY IF EXISTS contacts_business_access ON public.contacts;
CREATE POLICY contacts_business_access ON public.contacts FOR ALL TO authenticated
  USING (accounting_can_see_business(business)) WITH CHECK (accounting_can_see_business(business));

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS last_reminder_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.finance_money_owed(p_business TEXT, p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_b TEXT := accounting_effective_business(p_business);
BEGIN
  PERFORM assert_finance();
  RETURN (WITH open AS (
    SELECT i.id, i.business, i.invoice_number, i.customer_name, i.customer_email, i.customer_phone, i.order_tracking_code, i.total, i.last_reminder_at, i.issued_at,
      COALESCE(NULLIF(i.due_date, '')::DATE, i.due_at::DATE, i.issued_at::DATE) AS due_on, i.items, i.notes, i.vat_amount, i.discount, i.subtotal, i.status::TEXT AS status, i.paid_amount, i.posted_journal_entry_id AS entry_id,
      COALESCE(i.balance, i.total - COALESCE(i.paid_amount, 0)) AS balance
    FROM invoices i WHERE CASE WHEN p_id IS NOT NULL THEN i.id = p_id ELSE i.posted_journal_entry_id IS NOT NULL AND i.status::TEXT NOT IN ('paid', 'void', 'cancelled')
      AND COALESCE(i.balance, i.total - COALESCE(i.paid_amount, 0)) > 0 AND (v_b IS NULL OR i.business = v_b) END
  ), aged AS (SELECT o.*, GREATEST(nairobi_today() - o.due_on, 0) AS days_late FROM open o)
  SELECT jsonb_build_object('total', COALESCE(SUM(balance), 0),
    'ages', jsonb_build_object('d30', COALESCE(SUM(balance) FILTER (WHERE days_late <= 30), 0), 'd60', COALESCE(SUM(balance) FILTER (WHERE days_late BETWEEN 31 AND 60), 0),
      'd90', COALESCE(SUM(balance) FILTER (WHERE days_late BETWEEN 61 AND 90), 0), 'over', COALESCE(SUM(balance) FILTER (WHERE days_late > 90), 0)),
    'rows', COALESCE(jsonb_agg(to_jsonb(aged) ORDER BY days_late DESC, customer_name), '[]')) FROM aged);
END;
$$;

-- One polite email, at most every three days.
CREATE OR REPLACE FUNCTION public.finance_send_reminder(p_invoice UUID)
RETURNS TIMESTAMPTZ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i invoices%ROWTYPE; v_email TEXT; v_balance NUMERIC; v_text TEXT; v_due DATE;
BEGIN
  PERFORM assert_finance();
  SELECT * INTO i FROM invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  v_balance := COALESCE(i.balance, i.total - COALESCE(i.paid_amount, 0));
  IF i.status::TEXT IN ('paid', 'void', 'cancelled', 'draft') OR v_balance <= 0 THEN RAISE EXCEPTION 'Nothing is owed on this invoice'; END IF;
  IF i.last_reminder_at > NOW() - INTERVAL '3 days' THEN RAISE EXCEPTION 'A reminder was sent in the last three days'; END IF;
  v_email := COALESCE(NULLIF(TRIM(i.customer_email), ''), (SELECT email FROM profiles WHERE id = i.customer_id));
  IF v_email IS NULL THEN RAISE EXCEPTION 'There is no email address for this customer'; END IF;
  v_due := COALESCE(NULLIF(i.due_date, '')::DATE, i.due_at::DATE);
  v_text := 'Invoice ' || i.invoice_number || ' has KES ' || TO_CHAR(v_balance, 'FM999,999,990') || ' left to pay'
    || COALESCE(CASE WHEN v_due < nairobi_today() THEN '. It was due on ' ELSE '. It is due on ' END || TO_CHAR(v_due, 'FMDD Mon YYYY'), '') || '.';
  INSERT INTO notification_history (recipient_id, recipient_name, recipient_contact, channel, template_name, subject, body, status)
  VALUES (COALESCE(i.customer_id::TEXT, ''), i.customer_name, v_email, 'email', 'Payment Reminder', 'Payment reminder: invoice ' || i.invoice_number,
    'Hello ' || i.customer_name || ', ' || v_text || ' You can pay from your account. If you have already paid, please ignore this message. Thank you.', 'pending');
  PERFORM notify_user(i.customer_id, 'general', 'Payment reminder', v_text, i.order_id, i.order_tracking_code);
  UPDATE invoices SET last_reminder_at = NOW() WHERE id = p_invoice;
  PERFORM finance_log(i.business, 'Payment reminder sent', i.invoice_number, jsonb_build_object('amount', v_balance, 'id', i.id));
  RETURN NOW();
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_weeks(p_business TEXT)
RETURNS TABLE (week DATE, business TEXT, amount NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_b TEXT := accounting_effective_business(p_business); v_first DATE := DATE_TRUNC('week', nairobi_today())::DATE - 35;
BEGIN
  PERFORM assert_finance();
  -- Money that reached cash, M-Pesa or the bank from customers.
  RETURN QUERY SELECT w::DATE, b.slug, COALESCE((SELECT SUM(l.debit) FROM ledger_journal_lines l JOIN ledger_journal_entries e ON e.id = l.journal_entry_id JOIN chart_of_accounts a ON a.id = l.account_id
      WHERE e.business = b.slug AND e.status = 'posted' AND a.system_key IN ('cash', 'bank', 'mpesa', 'mpesa_goalhub') AND e.source_type::TEXT <> 'manual_adjustment'
        AND e.entry_date >= w::DATE AND e.entry_date < w::DATE + 7), 0)
  FROM generate_series(v_first, v_first + 35, INTERVAL '7 days') w CROSS JOIN businesses b
  WHERE b.active AND (v_b IS NULL OR b.slug = v_b) ORDER BY 1, 2;
END;
$$;

-- A supplier bill's own file opens for everyone who may see the bill.
DROP POLICY IF EXISTS receipts_read_bill ON storage.objects;
CREATE POLICY receipts_read_bill ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'receipts' AND EXISTS (SELECT 1 FROM public.bills b WHERE b.metadata->>'receipt_id' = name AND accounting_can_see_business(b.business)));
DROP POLICY IF EXISTS receipts_read_waiting_bill ON storage.objects;
CREATE POLICY receipts_read_waiting_bill ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'receipts' AND sees_all_books() AND EXISTS (SELECT 1 FROM public.finance_requests r WHERE r.kind = 'bill' AND r.details->>'receipt_id' = name));

REVOKE ALL ON FUNCTION public.finance_money_owed(TEXT, UUID), public.finance_send_reminder(UUID), public.finance_weeks(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_money_owed(TEXT, UUID), public.finance_send_reminder(UUID), public.finance_weeks(TEXT) TO authenticated, service_role;
