-- The sign-in log: written at every sign-in, read by admins only. Everything is rolled back.
\set ON_ERROR_STOP 1
BEGIN;
CREATE SCHEMA t;
CREATE FUNCTION t.be(who UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE FUNCTION t.ok(what TEXT, pass BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF pass IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF; RAISE NOTICE 'ok  %', what; END $$;
CREATE FUNCTION t.refused(what TEXT, stmt TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok  % (%)', what, SQLERRM; RETURN; END;
  RAISE EXCEPTION 'FAILED: % was allowed', what;
END $$;
GRANT USAGE ON SCHEMA t TO anon, authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO anon, authenticated;
\set adm '''00000000-0000-0000-0000-0000000000a2'''
\set cus '''00000000-0000-0000-0000-0000000000c1'''
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:adm, 'ada_admin@t.test', '{"name":"Ada Admin"}'), (:cus, 'c@t.test', '{"name":"Cara Customer"}');
UPDATE public.profiles SET role = 'admin' WHERE id = :adm;

INSERT INTO auth.sessions (id, user_id, created_at, ip, user_agent) VALUES
  ('00000000-0000-0000-0000-000000000001', :cus, now() - INTERVAL '2 days', '41.90.1.2', 'Phone'),
  ('00000000-0000-0000-0000-000000000002', :adm, now() - INTERVAL '1 day', '41.90.1.3', 'Laptop'),
  ('00000000-0000-0000-0000-000000000003', :cus, now(), '2c0f:fe38::1', 'Phone');
INSERT INTO auth.mfa_amr_claims (id, session_id, authentication_method, created_at, updated_at) VALUES
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'oauth', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000002', 'password', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000002', 'totp', now(), now());

SELECT t.ok('a sign-in sets the last sign-in time', (SELECT last_login_at = now() FROM public.profiles WHERE id = :cus));

-- A broken log never stops a sign-in.
SAVEPOINT broken;
ALTER TABLE public.sign_in_log RENAME TO gone;
INSERT INTO auth.sessions (id, user_id, created_at) VALUES ('00000000-0000-0000-0000-000000000009', :cus, now());
SELECT t.ok('sign-in goes through when the log is broken', EXISTS (SELECT 1 FROM auth.sessions WHERE id = '00000000-0000-0000-0000-000000000009'));
ROLLBACK TO broken;

SELECT t.be(:cus);
SELECT t.refused('a customer reads the log', 'SELECT * FROM sign_in_log_page()');
SELECT t.refused('a customer reads the table', 'SELECT * FROM sign_in_log');
RESET ROLE;

SELECT t.be(:adm);
SELECT t.refused('an admin changes the log', 'DELETE FROM sign_in_log');
SELECT t.ok('newest first', (SELECT array_agg(name) = ARRAY['Cara Customer', 'Ada Admin', 'Cara Customer'] FROM sign_in_log_page()));
SELECT t.ok('how and from where', (SELECT method = 'password' AND second_step AND ip = '41.90.1.3' AND user_agent = 'Laptop' AND role = 'admin'
  FROM sign_in_log_page(p_search => 'ADA_admin')));
SELECT t.ok('_ is a plain letter in a search', (SELECT count(*) = 0 FROM sign_in_log_page(p_search => 'ada_dmin')));
SELECT t.ok('find by address', (SELECT count(*) = 1 FROM sign_in_log_page(p_search => '41.90.1.2')));
SELECT t.ok('one person', (SELECT count(*) = 2 FROM sign_in_log_page(p_user => :cus)));
SELECT t.ok('by role and day', (SELECT count(*) = 1 FROM sign_in_log_page(p_role => 'customer', p_from => now() - INTERVAL '1 hour')));
SELECT t.ok('next page starts after the last row', (
  SELECT n.name = 'Ada Admin' FROM sign_in_log_page(p_limit => 1) f, LATERAL sign_in_log_page(p_before => f.signed_in_at, p_before_id => f.id, p_limit => 1) n));
RESET ROLE;
ROLLBACK;
