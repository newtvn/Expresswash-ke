-- ============================================================
-- Migration 101: One clear set of access rules
--
-- Each person reads and changes what their work needs:
--   customers   their own profile, orders, payments and documents
--   drivers     the orders assigned to them
--   warehouse   orders in the facility and the staff list
--   admins      everything for Expresswash
-- Prices, payments and balances are written by server functions only.
-- ============================================================

-- ---------- Role helpers only count active accounts ----------
CREATE OR REPLACE FUNCTION public.current_profile_role()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role::TEXT FROM profiles WHERE id = auth.uid() AND is_active
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(current_profile_role() IN ('admin', 'super_admin'), FALSE)
$$;

CREATE OR REPLACE FUNCTION public.is_driver()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(current_profile_role() = 'driver', FALSE)
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(auth.role(), '') = 'service_role'
      OR COALESCE(current_profile_role() = 'super_admin', FALSE)
$$;

CREATE OR REPLACE FUNCTION public.is_warehouse_staff()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(current_profile_role() IN ('warehouse_staff', 'admin', 'super_admin'), FALSE)
$$;

-- True when the statement comes straight from the browser or phone rather
-- than from a server function.
CREATE OR REPLACE FUNCTION public.is_direct_client_write()
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT current_user IN ('authenticated', 'anon')
$$;

-- ---------- New accounts start as customers ----------
-- Staff accounts are given their role by the create-user function.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, name, phone, role, zone)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'name', NEW.raw_user_meta_data->>'full_name',
             split_part(COALESCE(NEW.email, ''), '@', 1)),
    NEW.raw_user_meta_data->>'phone',
    'customer',
    NEW.raw_user_meta_data->>'zone'
  );
  RETURN NEW;
END;
$$;

-- ---------- Profiles ----------
CREATE OR REPLACE FUNCTION public.guard_profile_changes()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_elevated CONSTANT TEXT[] := ARRAY['admin', 'super_admin', 'finance'];
BEGIN
  IF NOT is_direct_client_write() THEN
    RETURN NEW;
  END IF;

  IF NOT is_admin() THEN
    IF TG_OP = 'INSERT'
      OR NEW.id IS DISTINCT FROM OLD.id
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.is_active IS DISTINCT FROM OLD.is_active
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
      OR NEW.loyalty_points IS DISTINCT FROM OLD.loyalty_points
      OR NEW.loyalty_tier IS DISTINCT FROM OLD.loyalty_tier
      OR NEW.total_orders IS DISTINCT FROM OLD.total_orders
      OR NEW.total_spent IS DISTINCT FROM OLD.total_spent
    THEN
      RAISE EXCEPTION 'Only an admin can change this part of a profile' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Admin, finance and owner access is given and taken by the owner.
  IF (TG_OP = 'INSERT' AND NEW.role::TEXT = ANY (v_elevated))
    OR (TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role
        AND (NEW.role::TEXT = ANY (v_elevated) OR OLD.role::TEXT = ANY (v_elevated)))
    OR (TG_OP = 'UPDATE' AND OLD.role::TEXT = 'super_admin'
        AND NEW.is_active IS DISTINCT FROM OLD.is_active)
  THEN
    IF NOT is_super_admin() AND owner_exists() THEN
      RAISE EXCEPTION 'Only the owner can change admin or finance access' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_exists()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE role::TEXT = 'super_admin' AND is_active)
$$;

DROP TRIGGER IF EXISTS aa_guard_profile_changes ON public.profiles;
CREATE TRIGGER aa_guard_profile_changes
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_changes();

DROP POLICY IF EXISTS "Authenticated users can read profiles" ON public.profiles;
CREATE POLICY profiles_read_own ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY profiles_warehouse_read_staff ON public.profiles
  FOR SELECT TO authenticated
  USING (is_warehouse_staff() AND role::TEXT IN ('driver', 'warehouse_staff'));

-- ---------- Drivers ----------
CREATE OR REPLACE FUNCTION public.guard_driver_changes()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT is_direct_client_write() OR is_admin() THEN
    RETURN NEW;
  END IF;
  IF NOT is_driver() THEN
    RAISE EXCEPTION 'Driver access required' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.total_deliveries := 0;
    NEW.rating := NULL;
  ELSIF NEW.total_deliveries IS DISTINCT FROM OLD.total_deliveries
    OR NEW.rating IS DISTINCT FROM OLD.rating
    OR NEW.vehicle_plate IS DISTINCT FROM OLD.vehicle_plate
    OR NEW.vehicle_type IS DISTINCT FROM OLD.vehicle_type
    OR NEW.license_number IS DISTINCT FROM OLD.license_number
    OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
  THEN
    RAISE EXCEPTION 'Ask the office to change vehicle and licence details' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS aa_guard_driver_changes ON public.drivers;
CREATE TRIGGER aa_guard_driver_changes
  BEFORE INSERT OR UPDATE ON public.drivers
  FOR EACH ROW EXECUTE FUNCTION public.guard_driver_changes();

DROP POLICY IF EXISTS "Authenticated can read drivers" ON public.drivers;
DROP POLICY IF EXISTS "Drivers can update own profile" ON public.drivers;
CREATE POLICY drivers_warehouse_read ON public.drivers
  FOR SELECT TO authenticated USING (is_warehouse_staff());

-- ---------- Orders ----------
-- Customers place orders with place_order(); drivers accept, measure and
-- collect with their own functions. Direct edits are limited to the fields
-- each role owns.
CREATE OR REPLACE FUNCTION public.guard_order_changes()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_old JSONB;
  v_new JSONB;
  v_allowed TEXT[];
BEGIN
  IF NOT is_direct_client_write() OR is_admin() THEN
    RETURN NEW;
  END IF;

  IF is_warehouse_staff() THEN
    v_allowed := ARRAY['status', 'notes', 'updated_at', 'sla_deadline'];
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT BETWEEN 6 AND 10 THEN
      RAISE EXCEPTION 'This step is not done in the warehouse' USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.customer_id = auth.uid() THEN
    v_allowed := ARRAY['status', 'notes', 'pickup_address', 'pickup_date', 'pickup_lat', 'pickup_lng', 'updated_at'];
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 13 THEN
      RAISE EXCEPTION 'Only Expresswash can move an order forward' USING ERRCODE = '42501';
    END IF;
  ELSE
    v_allowed := ARRAY[]::TEXT[];
  END IF;

  v_old := to_jsonb(OLD) - v_allowed;
  v_new := to_jsonb(NEW) - v_allowed;
  IF v_old IS DISTINCT FROM v_new THEN
    RAISE EXCEPTION 'This part of an order cannot be changed here' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS aa_guard_order_changes ON public.orders;
CREATE TRIGGER aa_guard_order_changes
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_changes();

DROP POLICY IF EXISTS "Anon can track orders" ON public.orders;
DROP POLICY IF EXISTS "Customers can create orders" ON public.orders;
DROP POLICY IF EXISTS "Drivers can update assigned orders" ON public.orders;

DROP POLICY IF EXISTS "Anon can read order_items" ON public.order_items;
DROP POLICY IF EXISTS "Users can insert own order items" ON public.order_items;
DROP POLICY IF EXISTS "Assigned drivers can update order items" ON public.order_items;
DROP POLICY IF EXISTS "Assigned drivers can delete order items" ON public.order_items;
CREATE POLICY order_items_admin_write ON public.order_items
  FOR ALL TO authenticated USING (is_admin()) WITH CHECK (is_admin());

-- ---------- Payments ----------
DROP POLICY IF EXISTS payments_driver_insert ON public.payments;
DROP POLICY IF EXISTS payments_driver_read ON public.payments;
CREATE POLICY payments_driver_read_own_work ON public.payments
  FOR SELECT TO authenticated
  USING (is_driver() AND (
    recorded_by = auth.uid()::TEXT
    OR EXISTS (SELECT 1 FROM orders o WHERE o.id = payments.order_id AND o.driver_id = auth.uid())
  ));

-- ---------- Ledger: read in the app, written by posting functions ----------
DROP POLICY IF EXISTS ledger_journal_entries_business_access ON public.ledger_journal_entries;
CREATE POLICY ledger_journal_entries_business_read ON public.ledger_journal_entries
  FOR SELECT TO authenticated USING (accounting_can_see_business(business));

DROP POLICY IF EXISTS ledger_journal_lines_admin_all ON public.ledger_journal_lines;
CREATE POLICY ledger_journal_lines_business_read ON public.ledger_journal_lines
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ledger_journal_entries e
                 WHERE e.id = journal_entry_id AND accounting_can_see_business(e.business)));

DROP POLICY IF EXISTS ledger_ingest_events_admin_all ON public.ledger_ingest_events;
CREATE POLICY ledger_ingest_events_business_read ON public.ledger_ingest_events
  FOR SELECT TO authenticated USING (accounting_can_see_business(COALESCE(business, source_system)));

-- ---------- Messages and history ----------
DROP POLICY IF EXISTS notifications_insert ON public.notifications;
CREATE POLICY notifications_admin_insert ON public.notifications
  FOR INSERT TO authenticated WITH CHECK (is_admin());

DROP POLICY IF EXISTS "Authenticated insert history" ON public.notification_history;
CREATE POLICY notification_history_admin_insert ON public.notification_history
  FOR INSERT TO authenticated WITH CHECK (is_admin());

DROP POLICY IF EXISTS "System can insert audit logs" ON public.audit_logs;
CREATE POLICY audit_logs_insert_as_self ON public.audit_logs
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid()::TEXT);

DROP POLICY IF EXISTS customers_insert_own_loyalty_transactions ON public.loyalty_transactions;
DROP POLICY IF EXISTS promo_usage_system_insert ON public.promotion_usage;

-- ---------- Files ----------
DROP POLICY IF EXISTS authenticated_read_documents ON storage.objects;
CREATE POLICY documents_admin_read ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'documents' AND public.is_admin());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('public', 'public', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS public_bucket_admin_insert ON storage.objects;
CREATE POLICY public_bucket_admin_insert ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'public' AND public.is_admin());
DROP POLICY IF EXISTS public_bucket_admin_update ON storage.objects;
CREATE POLICY public_bucket_admin_update ON storage.objects
  FOR UPDATE TO authenticated USING (bucket_id = 'public' AND public.is_admin());

-- ---------- Loyalty and referrals ----------
DO $$
DECLARE v_def TEXT; v_new TEXT;
BEGIN
  v_def := pg_get_functiondef('public.redeem_loyalty_reward(uuid,uuid)'::regprocedure);
  v_new := regexp_replace(v_def, 'BEGIN\n', E'BEGIN\n  IF p_customer_id IS DISTINCT FROM auth.uid() AND NOT is_admin() THEN\n    RETURN jsonb_build_object(''success'', false, ''message'', ''Sign in to redeem your points'');\n  END IF;\n');
  IF v_new = v_def THEN RAISE EXCEPTION 'redeem_loyalty_reward was not updated'; END IF;
  EXECUTE v_new;
END $$;

CREATE OR REPLACE FUNCTION public.link_referral_signup(p_referral_code TEXT, p_user_id UUID, p_user_name TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_referral referrals%ROWTYPE;
  v_email TEXT;
BEGIN
  SELECT * INTO v_referral FROM referrals
  WHERE referral_code = p_referral_code AND status = 'pending' AND referee_id IS NULL
  LIMIT 1 FOR UPDATE;
  SELECT email INTO v_email FROM profiles WHERE id = p_user_id;

  IF v_referral.id IS NULL OR v_email IS NULL
    OR v_referral.referrer_id = p_user_id
    OR (p_user_id IS DISTINCT FROM auth.uid() AND LOWER(v_email) <> LOWER(v_referral.referee_email))
  THEN
    RETURN jsonb_build_object('success', false, 'message', 'Referral code not found or already used');
  END IF;

  UPDATE referrals SET referee_id = p_user_id, referee_name = p_user_name WHERE id = v_referral.id;
  RETURN jsonb_build_object('success', true, 'message', 'Referral linked');
END;
$$;

-- Creates or re-sends an invitation. The message text is set here.
CREATE OR REPLACE FUNCTION public.send_referral_invite(p_email TEXT, p_referral_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  v_email TEXT := LOWER(TRIM(p_email));
  v_name TEXT;
  v_ref referrals%ROWTYPE;
  v_url TEXT;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT customer_name INTO v_name FROM loyalty_accounts WHERE customer_id = v_me;
  IF v_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Loyalty account not found');
  END IF;

  IF p_referral_id IS NOT NULL THEN
    SELECT * INTO v_ref FROM referrals WHERE id = p_referral_id AND referrer_id = v_me;
    IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Referral not found'); END IF;
    IF v_ref.status::TEXT <> 'pending' THEN
      RETURN jsonb_build_object('success', false, 'message', 'Can only resend pending invitations');
    END IF;
    IF EXISTS (SELECT 1 FROM notification_history WHERE template_name = 'Referral Invite'
               AND recipient_contact = v_ref.referee_email AND sent_at > NOW() - INTERVAL '5 minutes') THEN
      RETURN jsonb_build_object('success', false, 'message', 'Invitation was sent recently. Please wait a few minutes before resending.');
    END IF;
  ELSE
    IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RETURN jsonb_build_object('success', false, 'message', 'Please enter a valid email address');
    END IF;
    IF (SELECT COUNT(*) FROM referrals WHERE referrer_id = v_me AND created_at > NOW() - INTERVAL '1 day') >= 20 THEN
      RETURN jsonb_build_object('success', false, 'message', 'You have sent 20 invitations today. Try again tomorrow.');
    END IF;
    IF EXISTS (SELECT 1 FROM profiles WHERE LOWER(email) = v_email)
      OR EXISTS (SELECT 1 FROM referrals WHERE LOWER(referee_email) = v_email AND status::TEXT <> 'expired') THEN
      RETURN jsonb_build_object('success', false, 'message', 'This person is already a member or has been invited');
    END IF;
    INSERT INTO referrals (referrer_id, referrer_name, referee_email, referral_code, status, points_earned)
    VALUES (v_me, v_name, v_email, 'EW-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8)), 'pending', 0)
    RETURNING * INTO v_ref;
  END IF;

  v_name := REPLACE(REPLACE(v_name, '<', ''), '>', '');
  v_url := app_url() || '/signup?ref=' || v_ref.referral_code;
  INSERT INTO notification_history (template_name, channel, recipient_id, recipient_name, recipient_contact, subject, body, status)
  VALUES ('Referral Invite', 'email', v_me::TEXT, split_part(v_ref.referee_email, '@', 1), v_ref.referee_email,
    v_name || ' invited you to try Expresswash',
    email_page('You have been invited to Expresswash',
      '<p>' || v_name || ' thinks you will like our carpet and fabric cleaning. Sign up with their code and you both earn <strong>200 loyalty points</strong> on your first completed order.</p>'
      || '<p style="font-size:20px;font-weight:bold;letter-spacing:2px">' || v_ref.referral_code || '</p>',
      'Sign up', v_url),
    'pending');
  RETURN jsonb_build_object('success', true, 'message', 'Invitation sent to ' || v_ref.referee_email,
    'referral', to_jsonb(v_ref));
END;
$$;

-- Address used in every message, so that links always open the live site.
CREATE OR REPLACE FUNCTION public.app_url()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT NULLIF(config->>'url', '') FROM system_config WHERE id = 'app'), 'https://expresswash.co.ke')
$$;

CREATE OR REPLACE FUNCTION public.email_page(p_title TEXT, p_body TEXT, p_button TEXT DEFAULT NULL, p_link TEXT DEFAULT NULL)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#111827">'
    || '<h2 style="color:#1d4ed8">' || p_title || '</h2>' || p_body
    || CASE WHEN p_link IS NULL THEN '' ELSE
      '<p style="margin:24px 0"><a href="' || p_link || '" style="display:inline-block;padding:12px 24px;background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600">' || p_button || '</a></p>' END
    || '<p style="color:#6b7280;font-size:12px">Expresswash Kenya</p></div>'
$$;

-- ---------- Who may call which function ----------
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.proname,
           has_function_privilege('authenticated', p.oid, 'execute') AS signed_in
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prosecdef
      AND p.proname NOT IN ('is_admin', 'is_super_admin', 'is_driver', 'is_warehouse_staff', 'current_profile_role',
        'calculate_order_pricing', 'get_referral_email', 'link_referral_signup', 'accounting_can_see_business')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    IF r.signed_in AND r.proname NOT IN ('post_ingested_journal_entry', 'get_payment_by_checkout_request_id',
      'verify_payment_for_order', 'record_promotion_usage', 'increment_promotion_usage', 'increment_customer_orders',
      'resolve_account_id_by_key')
    THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
    ELSE
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.sig);
    END IF;
  END LOOP;
END $$;
