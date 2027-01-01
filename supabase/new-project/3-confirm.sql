-- Reads only. Every row should say OK.
SELECT what, CASE WHEN ok THEN 'OK' ELSE 'STOP' END AS answer FROM (VALUES
  (1, 'All tables are there', (SELECT COUNT(*) FROM pg_class WHERE relnamespace = 'public'::REGNAMESPACE AND relkind = 'r') >= 80),
  (2, 'The server can use every table', NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::REGNAMESPACE AND relkind = 'r' AND NOT has_table_privilege('service_role', oid, 'SELECT'))),
  (3, 'The apps can reach their tables', (SELECT COUNT(*) FROM pg_class WHERE relnamespace = 'public'::REGNAMESPACE AND relkind = 'r' AND has_table_privilege('authenticated', oid, 'SELECT')) >= 75),
  (4, 'Row level security is on everywhere', NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::REGNAMESPACE AND relkind = 'r' AND NOT relrowsecurity)),
  (5, 'Scheduled jobs are on', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND (SELECT COUNT(*) FROM cron.job) >= 5),
  (6, 'Finance portal is ready', to_regclass('public.finance_requests') IS NOT NULL AND (SELECT COUNT(*) FROM public.finance_settings) >= 2),
  (7, 'Receipts folder is private', EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'receipts' AND NOT public))
) AS t(n, what, ok) ORDER BY n;
