-- Lock down the migration ledger, Tokyo initialization marker, and the
-- platform-owned guarantee layout catalog without changing their owners.
--
-- The marker is created by the Tokyo entrypoint before the generic migration
-- runner starts, so it is optional for the ordinary local empty-database
-- runner. The ledger and layout catalog are mandatory predecessors: silently
-- skipping either would record a false ACL baseline in the migration ledger.

DO $preflight$
BEGIN
  IF to_regclass('public.broker_desk_schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'system table ACL migration requires public.broker_desk_schema_migrations';
  END IF;
  IF to_regclass('public.guarantee_template_layout_versions') IS NULL THEN
    RAISE EXCEPTION 'system table ACL migration requires public.guarantee_template_layout_versions';
  END IF;
END
$preflight$;

DO $rls$
BEGIN
  IF to_regclass('public.broker_desk_initialization_control') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.broker_desk_initialization_control ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.broker_desk_initialization_control FORCE ROW LEVEL SECURITY';
  END IF;
  EXECUTE 'ALTER TABLE public.broker_desk_schema_migrations ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE public.broker_desk_schema_migrations FORCE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE public.guarantee_template_layout_versions ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE public.guarantee_template_layout_versions FORCE ROW LEVEL SECURITY';
END
$rls$;

-- The owner policy is deliberately expressed through pg_class instead of a
-- hard-coded role name. That keeps local empty-database initialization valid
-- when the database owner is qa_initializer, while preserving the hosted
-- postgres owner path used by the Tokyo entrypoint and the publish function.
DO $policies$
BEGIN
  IF to_regclass('public.broker_desk_initialization_control') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS brokerdesk_system_table_owner ON public.broker_desk_initialization_control';
    EXECUTE $sql$
      CREATE POLICY brokerdesk_system_table_owner
        ON public.broker_desk_initialization_control
        FOR ALL
        TO PUBLIC
        USING (
          current_user = (
            SELECT pg_get_userbyid(c.relowner)
            FROM pg_catalog.pg_class c
            WHERE c.oid = 'public.broker_desk_initialization_control'::regclass
          )
        )
        WITH CHECK (
          current_user = (
            SELECT pg_get_userbyid(c.relowner)
            FROM pg_catalog.pg_class c
            WHERE c.oid = 'public.broker_desk_initialization_control'::regclass
          )
        )
    $sql$;
  END IF;

  EXECUTE 'DROP POLICY IF EXISTS brokerdesk_system_table_owner ON public.broker_desk_schema_migrations';
  EXECUTE $sql$
    CREATE POLICY brokerdesk_system_table_owner
      ON public.broker_desk_schema_migrations
      FOR ALL
      TO PUBLIC
      USING (
        current_user = (
          SELECT pg_get_userbyid(c.relowner)
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.broker_desk_schema_migrations'::regclass
        )
      )
      WITH CHECK (
        current_user = (
          SELECT pg_get_userbyid(c.relowner)
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.broker_desk_schema_migrations'::regclass
        )
      )
  $sql$;

  EXECUTE 'DROP POLICY IF EXISTS brokerdesk_system_table_runtime_read ON public.broker_desk_schema_migrations';
  EXECUTE $sql$
    CREATE POLICY brokerdesk_system_table_runtime_read
      ON public.broker_desk_schema_migrations
      FOR SELECT
      TO PUBLIC
      USING (current_user = 'brokerdesk_runtime')
  $sql$;

  EXECUTE 'DROP POLICY IF EXISTS brokerdesk_system_table_owner ON public.guarantee_template_layout_versions';
  EXECUTE $sql$
    CREATE POLICY brokerdesk_system_table_owner
      ON public.guarantee_template_layout_versions
      FOR ALL
      TO PUBLIC
      USING (
        current_user = (
          SELECT pg_get_userbyid(c.relowner)
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.guarantee_template_layout_versions'::regclass
        )
      )
      WITH CHECK (
        current_user = (
          SELECT pg_get_userbyid(c.relowner)
          FROM pg_catalog.pg_class c
          WHERE c.oid = 'public.guarantee_template_layout_versions'::regclass
        )
      )
  $sql$;

  EXECUTE 'DROP POLICY IF EXISTS brokerdesk_system_table_runtime_read ON public.guarantee_template_layout_versions';
  EXECUTE $sql$
    CREATE POLICY brokerdesk_system_table_runtime_read
      ON public.guarantee_template_layout_versions
      FOR SELECT
      TO PUBLIC
      USING (current_user = 'brokerdesk_runtime')
  $sql$;
END
$policies$;

DO $acl$
DECLARE recipient TEXT;
BEGIN
  FOREACH recipient IN ARRAY ARRAY[
    'anon', 'authenticated', 'service_role', 'brokerdesk_runtime', 'brokerdesk_admin'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = recipient) THEN
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.broker_desk_schema_migrations, public.guarantee_template_layout_versions FROM %I',
        recipient
      );
    END IF;
  END LOOP;
END
$acl$;

DO $marker_acl$
DECLARE recipient TEXT;
BEGIN
  IF to_regclass('public.broker_desk_initialization_control') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.broker_desk_initialization_control FROM PUBLIC';
    FOREACH recipient IN ARRAY ARRAY[
      'anon', 'authenticated', 'service_role', 'brokerdesk_runtime', 'brokerdesk_admin'
    ] LOOP
      IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = recipient) THEN
        EXECUTE format(
          'REVOKE ALL PRIVILEGES ON TABLE public.broker_desk_initialization_control FROM %I',
          recipient
        );
      END IF;
    END LOOP;
  END IF;
END
$marker_acl$;

DO $public_acl$
BEGIN
  EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.broker_desk_schema_migrations, public.guarantee_template_layout_versions FROM PUBLIC';
END
$public_acl$;

DO $runtime_grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'brokerdesk_runtime') THEN
    EXECUTE 'GRANT SELECT ON TABLE public.broker_desk_schema_migrations, public.guarantee_template_layout_versions TO brokerdesk_runtime';
  END IF;
END
$runtime_grant$;
