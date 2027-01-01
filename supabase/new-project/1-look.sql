-- Reads only. Shows what a Supabase project already holds before it is set up for Expresswash.
SELECT 'people who can sign in' AS what, (SELECT COUNT(*) FROM auth.users)::TEXT AS found
UNION ALL
SELECT 'updates already recorded', CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN '0'
  ELSE (xpath('/row/c/text()', query_to_xml('SELECT COUNT(*) || '' (newest '' || COALESCE(MAX(version), ''none'') || '')'' AS c FROM supabase_migrations.schema_migrations', FALSE, TRUE, '')))[1]::TEXT END
UNION ALL
SELECT 'scheduled jobs add-on', CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN 'on'
  WHEN to_regnamespace('cron') IS NOT NULL THEN 'stand-in found' ELSE 'off' END
UNION ALL
SELECT 'tables', COUNT(*)::TEXT FROM pg_class WHERE relnamespace = 'public'::REGNAMESPACE AND relkind IN ('r', 'p')
UNION ALL
(SELECT 'rows in ' || relname, (xpath('/row/c/text()', query_to_xml(FORMAT('SELECT COUNT(*) AS c FROM public.%I', relname), FALSE, TRUE, '')))[1]::TEXT
 FROM pg_class WHERE relnamespace = 'public'::REGNAMESPACE AND relkind IN ('r', 'p') ORDER BY relname);
