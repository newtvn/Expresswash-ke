-- ============================================================
-- Migration 104: Accounts and mappings for tickets, wallets and
-- money between the two businesses
-- ============================================================
INSERT INTO public.chart_of_accounts (code, name, account_type, normal_balance, system_key, description, active) VALUES
  ('1300', 'Due From Other Business', 'asset', 'debit', 'due_from_business', 'What the other business owes this one', TRUE),
  ('2220', 'Ticket Money Held', 'liability', 'credit', 'ticket_funds_held', 'Ticket sales until the event has taken place', TRUE),
  ('2300', 'Owed To Staff', 'liability', 'credit', 'staff_payable', 'Staff who paid for the business with their own money', TRUE),
  ('2400', 'Due To Other Business', 'liability', 'credit', 'due_to_business', 'What this business owes the other one', TRUE),
  ('4140', 'Event Ticket Income', 'income', 'credit', 'event_ticket_income', 'Tickets for events that have taken place', TRUE),
  ('5050', 'Bank And Payment Charges', 'expense', 'debit', 'bank_charges', 'PesaPal, M-Pesa and bank charges', TRUE),
  ('5060', 'Wallet Credit Given', 'expense', 'debit', 'wallet_adjustment', 'Credit that staff add to a player wallet', TRUE),
  ('5070', 'Marketing', 'expense', 'debit', 'marketing', 'Advertising and promotion', TRUE),
  ('5080', 'Repairs And Maintenance', 'expense', 'debit', 'maintenance', 'Vehicles, turfs and equipment', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.ledger_ingest_mappings (source_system, event_type, debit_account_key, credit_account_key, description_template) VALUES
  ('goalhub', 'ticket_sale', 'mpesa_goalhub', 'ticket_funds_held', 'Goalhub event tickets sold'),
  ('goalhub', 'ticket_sale_wallet', 'customer_wallet_goalhub', 'ticket_funds_held', 'Goalhub event tickets paid from a wallet'),
  ('goalhub', 'ticket_income', 'ticket_funds_held', 'event_ticket_income', 'Goalhub event took place'),
  ('goalhub', 'ticket_refund', 'ticket_funds_held', 'customer_wallet_goalhub', 'Goalhub event tickets refunded to a wallet'),
  ('goalhub', 'enrollment_payment_wallet', 'customer_wallet_goalhub', 'academy_revenue', 'Goalhub academy fee paid from a wallet'),
  ('goalhub', 'recurring_payment', 'mpesa_goalhub', 'turf_revenue', 'Goalhub recurring booking payment'),
  ('goalhub', 'recurring_payment_wallet', 'customer_wallet_goalhub', 'turf_revenue', 'Goalhub recurring booking paid from a wallet'),
  ('goalhub', 'unfulfilled_payment_credit', 'mpesa_goalhub', 'customer_wallet_goalhub', 'Goalhub payment kept as wallet credit'),
  ('goalhub', 'wallet_adjustment_add', 'wallet_adjustment', 'customer_wallet_goalhub', 'Goalhub wallet credit added by staff'),
  ('goalhub', 'wallet_adjustment_remove', 'customer_wallet_goalhub', 'wallet_adjustment', 'Goalhub wallet credit removed by staff'),
  ('goalhub', 'cash_refund', 'turf_revenue', 'cash', 'Goalhub booking refunded in cash'),
  ('goalhub', 'refund_credit_reversal', 'customer_wallet_goalhub', 'turf_revenue', 'Goalhub wallet refund taken back'),
  ('goalhub', 'refund_credit_restore', 'turf_revenue', 'customer_wallet_goalhub', 'Goalhub wallet refund given again')
ON CONFLICT (source_system, event_type) DO NOTHING;

-- A fine paid in cash goes to cash.
UPDATE public.ledger_ingest_mappings SET debit_account_key = 'cash'
WHERE source_system = 'goalhub' AND event_type = 'fine_payment_cash';

-- Each business uses its own M-Pesa account.
CREATE OR REPLACE FUNCTION public.accounting_cash_account_for(p_business TEXT, p_method TEXT)
RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_method = 'own_money' THEN RETURN accounting_system_account_id('staff_payable'); END IF;
  IF p_business = 'goalhub' AND LOWER(COALESCE(p_method, '')) IN ('mpesa', 'm-pesa', 'mobile_money', 'qr_code', 'pesapal') THEN
    RETURN accounting_system_account_id('mpesa_goalhub');
  END IF;
  RETURN accounting_cash_account_id(p_method);
END;
$$;

ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_payment_method_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_payment_method_check
  CHECK (payment_method IN ('cash', 'mpesa', 'bank_transfer', 'card', 'own_money'));

CREATE OR REPLACE FUNCTION public.expense_account_for(p_category TEXT)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT accounting_system_account_id(CASE p_category
    WHEN 'supplies' THEN 'cleaning_supplies' WHEN 'salary' THEN 'staff_costs' WHEN 'rent' THEN 'rent'
    WHEN 'fuel' THEN 'transport' WHEN 'utilities' THEN 'utilities' WHEN 'marketing' THEN 'marketing'
    WHEN 'maintenance' THEN 'maintenance' ELSE 'other_expenses' END)
$$;

CREATE OR REPLACE FUNCTION public.post_expense_to_ledger(p_expense_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_expense expenses%ROWTYPE;
  v_entry_id UUID;
  v_vat NUMERIC;
  v_lines JSONB;
BEGIN
  IF NOT accounting_is_admin() THEN
    RAISE EXCEPTION 'Only admins can post expenses' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_expense FROM expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND OR NOT accounting_can_see_business(v_expense.business) THEN
    RAISE EXCEPTION 'Expense not found or not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_expense.posted_journal_entry_id IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'journal_entry_id', v_expense.posted_journal_entry_id);
  END IF;
  IF v_expense.status <> 'approved' THEN RAISE EXCEPTION 'Only approved expenses can be posted'; END IF;

  v_vat := ROUND(LEAST(GREATEST(COALESCE(v_expense.vat_amount, 0), 0), v_expense.amount), 2);
  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', expense_account_for(v_expense.category), 'debit', ROUND(v_expense.amount - v_vat, 2), 'description', v_expense.description),
    jsonb_build_object('account_id', accounting_cash_account_for(v_expense.business, v_expense.payment_method), 'credit', ROUND(v_expense.amount, 2),
      'description', CASE WHEN v_expense.payment_method = 'own_money' THEN 'Owed back to staff' ELSE 'Paid for expense' END));
  IF v_vat > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', accounting_system_account_id('input_vat'), 'debit', v_vat, 'description', 'VAT on expense'));
  END IF;
  v_entry_id := post_journal_entry('expense', p_expense_id, COALESCE(v_expense.expense_date, CURRENT_DATE),
    'Expense posted: ' || v_expense.description, v_lines, v_expense.business);
  UPDATE expenses SET posted_journal_entry_id = v_entry_id WHERE id = p_expense_id;
  RETURN jsonb_build_object('success', true, 'idempotent', false, 'journal_entry_id', v_entry_id);
END;
$$;

DO $$
DECLARE v_def TEXT; v_new TEXT;
BEGIN
  v_def := pg_get_functiondef('public.post_payment_made_to_ledger(uuid)'::regprocedure);
  v_new := regexp_replace(v_def, 'accounting_cash_account_id\(([a-z_]+)\.method', 'accounting_cash_account_for(\1.business, \1.method');
  IF v_new = v_def THEN RAISE EXCEPTION 'supplier payments were not updated'; END IF;
  EXECUTE v_new;

  -- VAT on expenses counts in the VAT report.
  v_def := pg_get_functiondef('public.get_vat_summary(date,date,text)'::regprocedure);
  v_new := replace(v_def, '  v_output_vat := ROUND(v_invoice_vat', '  v_input_vat := v_input_vat + (SELECT COALESCE(SUM(vat_amount), 0) FROM expenses
    WHERE posted_journal_entry_id IS NOT NULL AND status = ''approved''
      AND (p_from IS NULL OR expense_date >= p_from) AND (p_to IS NULL OR expense_date <= p_to)
      AND (v_business IS NULL OR business = v_business));

  v_output_vat := ROUND(v_invoice_vat');
  IF v_new = v_def THEN RAISE EXCEPTION 'VAT report was not updated'; END IF;
  EXECUTE v_new;
END $$;

REVOKE ALL ON FUNCTION public.accounting_cash_account_for(TEXT, TEXT), public.expense_account_for(TEXT) FROM PUBLIC, anon;
