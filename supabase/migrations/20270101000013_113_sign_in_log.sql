-- A row for every sign-in to Expresswash and the finance portal: who, when, how, and from where.
-- Supabase Auth writes a row to auth.sessions at each sign-in, so this catches every way in
-- (password, Google, email link) without trusting the browser. Only admins can read the log,
-- through sign_in_log_page(). Rows older than 12 months are removed each night.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.sign_in_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   UUID NOT NULL UNIQUE,
  user_id      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  name         TEXT NOT NULL DEFAULT '',
  email        TEXT NOT NULL DEFAULT '',
  role         TEXT NOT NULL DEFAULT '',
  signed_in_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  method       TEXT,
  second_step  BOOLEAN NOT NULL DEFAULT FALSE,
  ip           TEXT,
  user_agent   TEXT,
  search_text  TEXT GENERATED ALWAYS AS (lower(name || ' ' || email || ' ' || COALESCE(ip, ''))) STORED
);
COMMENT ON TABLE public.sign_in_log IS 'Every sign-in, written by the database. Read with sign_in_log_page(); kept for 12 months.';

CREATE INDEX IF NOT EXISTS sign_in_log_newest_idx ON public.sign_in_log (signed_in_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS sign_in_log_person_idx ON public.sign_in_log (user_id, signed_in_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS sign_in_log_role_idx   ON public.sign_in_log (role, signed_in_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS sign_in_log_search_idx ON public.sign_in_log USING gin (search_text extensions.gin_trgm_ops);

-- No policy on purpose: nobody reads or writes the table directly.
ALTER TABLE public.sign_in_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sign_in_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.sign_in_log TO service_role;

-- ---------- Writing ----------
-- A problem with the log must never stop someone signing in, so each function only warns.
CREATE OR REPLACE FUNCTION public.log_sign_in()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO sign_in_log (session_id, user_id, name, email, role, signed_in_at, ip, user_agent)
  SELECT NEW.id, p.id, COALESCE(p.name, ''), COALESCE(p.email, ''), p.role::TEXT,
         COALESCE(NEW.created_at, now()), host(NEW.ip), left(NEW.user_agent, 400)
  FROM profiles p WHERE p.id = NEW.user_id
  ON CONFLICT (session_id) DO NOTHING;
  UPDATE profiles SET last_login_at = COALESCE(NEW.created_at, now()) WHERE id = NEW.user_id;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sign-in log: %', SQLERRM;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.log_sign_in_method()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.authentication_method IN ('totp', 'mfa/phone', 'mfa/webauthn') THEN
    UPDATE sign_in_log SET second_step = TRUE WHERE session_id = NEW.session_id;
  ELSE
    UPDATE sign_in_log SET method = NEW.authentication_method WHERE session_id = NEW.session_id AND method IS NULL;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sign-in log: %', SQLERRM;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.log_sign_in(), public.log_sign_in_method() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS log_sign_in ON auth.sessions;
CREATE TRIGGER log_sign_in AFTER INSERT ON auth.sessions FOR EACH ROW EXECUTE FUNCTION public.log_sign_in();
DROP TRIGGER IF EXISTS log_sign_in_method ON auth.mfa_amr_claims;
CREATE TRIGGER log_sign_in_method AFTER INSERT ON auth.mfa_amr_claims FOR EACH ROW EXECUTE FUNCTION public.log_sign_in_method();

-- ---------- Reading ----------
-- Newest first. The next page starts after the last row seen (p_before, p_before_id), so page 500
-- is as quick as page 1.
CREATE OR REPLACE FUNCTION public.sign_in_log_page(
  p_search TEXT DEFAULT NULL, p_role TEXT DEFAULT NULL, p_user UUID DEFAULT NULL,
  p_from TIMESTAMPTZ DEFAULT NULL, p_to TIMESTAMPTZ DEFAULT NULL,
  p_before TIMESTAMPTZ DEFAULT NULL, p_before_id UUID DEFAULT NULL, p_limit INT DEFAULT 50
) RETURNS TABLE (id UUID, user_id UUID, name TEXT, email TEXT, role TEXT, signed_in_at TIMESTAMPTZ,
                 method TEXT, second_step BOOLEAN, ip TEXT, user_agent TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(lower(trim(p_search)), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Only an admin can see sign-ins' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT s.id, s.user_id, s.name, s.email, s.role, s.signed_in_at, s.method, s.second_step, s.ip, s.user_agent
  FROM sign_in_log s
  WHERE (COALESCE(trim(p_search), '') = '' OR s.search_text LIKE v_like)
    AND (p_role IS NULL OR s.role = p_role)
    AND (p_user IS NULL OR s.user_id = p_user)
    AND (p_from IS NULL OR s.signed_in_at >= p_from)
    AND (p_to IS NULL OR s.signed_in_at < p_to)
    AND (p_before IS NULL OR (s.signed_in_at, s.id) < (p_before, p_before_id))
  ORDER BY s.signed_in_at DESC, s.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END $$;
REVOKE ALL ON FUNCTION public.sign_in_log_page(TEXT, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_in_log_page(TEXT, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INT) TO authenticated, service_role;

-- 03:20 in Nairobi
SELECT cron.schedule('sign-in-log-cleanup', '20 0 * * *',
  $$DELETE FROM public.sign_in_log WHERE signed_in_at < now() - INTERVAL '12 months'$$);
