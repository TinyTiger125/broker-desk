-- Second batch: remove over-broad default table ACLs for future public tables.
--
-- Scope is deliberately limited to the current database, schema public, table
-- defaults created by postgres, and PUBLIC plus the three public API grantees.
-- supabase_admin and every other creator/principal are explicitly out of scope.
-- It does not touch another schema, existing table ACLs, sequences, functions,
-- role attributes, memberships, or platform-owned role objects.
--
-- A missing postgres creator or API grantee is an expected local state and is
-- skipped with a warning; this migration never creates or alters roles. If
-- postgres cannot be modified by the migration executor, the migration raises
-- 42501. The runner rolls the whole transaction back rather than recording a
-- partial or silently green result.

DO $default_acl_guard$
DECLARE
  creator TEXT;
  grantee TEXT;
BEGIN
  SELECT rolname
    INTO creator
    FROM pg_catalog.pg_roles
   WHERE rolname = 'postgres';

  IF creator IS NOT NULL THEN
    BEGIN
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC',
        creator
      );
      FOR grantee IN
        SELECT role_name
        FROM unnest(ARRAY['anon', 'authenticated', 'service_role']::TEXT[]) AS roles(role_name)
        WHERE EXISTS (
          SELECT 1
          FROM pg_catalog.pg_roles
          WHERE rolname = role_name
        )
      LOOP
        EXECUTE format(
          'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM %I',
          creator,
          grantee
        );
      END LOOP;
    EXCEPTION
      WHEN insufficient_privilege THEN
        RAISE EXCEPTION
          'public table default ACL guard cannot modify creator role "%" from current_user "%"; no default ACL changes were committed',
          creator,
          current_user
          USING ERRCODE = '42501';
    END;
  ELSE
    RAISE WARNING 'public table default ACL guard skipped: postgres creator role does not exist in this database';
  END IF;
END
$default_acl_guard$;
