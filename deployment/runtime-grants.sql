REVOKE ALL ON DATABASE visamap FROM PUBLIC;
GRANT CONNECT ON DATABASE visamap TO visamap_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO visamap_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO visamap_app;
-- Runtime account writes are separate from immutable policy publications and catalogs.
DO $$
DECLARE item record;
BEGIN
  FOR item IN
    SELECT tablename FROM pg_tables WHERE schemaname='public'
      AND tablename LIKE 'vm_%'
      AND tablename NOT LIKE 'vm_policy_%'
      AND tablename NOT IN ('vm_migration','vm_document_type','vm_authorization_type')
  LOOP
    EXECUTE format('GRANT INSERT, UPDATE, DELETE ON TABLE public.%I TO visamap_app', item.tablename);
  END LOOP;
END $$;
