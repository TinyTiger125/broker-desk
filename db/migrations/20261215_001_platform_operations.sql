-- These data belong to platform operations. No public tenant row or audit JSON contains notes.
CREATE TABLE IF NOT EXISTS brokerdesk_private.account_operations (
 tenant_id text PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
 customer_kind text NOT NULL CHECK (customer_kind IN ('standard','trial','internal','unclassified')),
 note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000)
);
REVOKE ALL ON brokerdesk_private.account_operations FROM PUBLIC, brokerdesk_runtime;

DROP FUNCTION IF EXISTS brokerdesk_private.account_directory();
DROP FUNCTION IF EXISTS brokerdesk_private.save_account_operations(text,text,text,timestamptz);

-- Expose only the login timestamp. The local database and non-Supabase deployments
-- may have no Auth schema. Do not treat a membership update as sign-in evidence.
CREATE FUNCTION brokerdesk_private.account_directory()
RETURNS TABLE(organization_id text, customer_kind text, operations_note text, updated_at timestamptz, members jsonb, history jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor text := brokerdesk_private.current_user_id();
  login_rows jsonb := '{}'::jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM public.tenant_memberships m WHERE m.user_id=actor AND m.role='platform_owner' AND m.status='active') THEN
    RAISE EXCEPTION 'platform owner required' USING ERRCODE='42501';
  END IF;
  IF to_regclass('auth.users') IS NOT NULL AND EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'auth' AND c.relname = 'users'
      AND a.attname IN ('id', 'last_sign_in_at')
      AND a.attnum > 0 AND NOT a.attisdropped
    GROUP BY c.oid
    HAVING count(DISTINCT a.attname) = 2
  ) THEN
    BEGIN
      EXECUTE $sql$
        SELECT coalesce(jsonb_object_agg(u.id, a.last_sign_in_at), '{}'::jsonb)
        FROM public.users u JOIN auth.users a ON u.external_auth_subject='supabase:'||a.id::text
        WHERE a.last_sign_in_at IS NOT NULL AND EXISTS (
          SELECT FROM public.tenant_memberships m WHERE m.user_id=u.id AND m.status='active'
        )
      $sql$ INTO login_rows;
    EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column THEN
      login_rows := '{}'::jsonb;
    END;
  END IF;
  RETURN QUERY
  WITH directory AS (
    SELECT m.tenant_id, jsonb_agg(jsonb_build_object(
      'id',m.id,'name',u.name,'email',u.email,'role',m.role,'status',m.status,
      'invitationStatus',m.invitation_status,'invitationDeliveryState',coalesce(m.invitation_delivery_state,'ready'),
      'invitationExpiresAt',m.invitation_expires_at,'isBoundToExternalAuth',u.external_auth_subject IS NOT NULL,
      'lastLoginAt',CASE WHEN m.status='active' THEN login_rows->>u.id END
    ) ORDER BY (m.role='tenant_owner') DESC,m.created_at,m.id) AS roster
    FROM public.tenant_memberships m JOIN public.users u ON u.id=m.user_id
    WHERE m.status IN ('active','invited','suspended') GROUP BY m.tenant_id
  ), events AS (
    SELECT l.tenant_id,l.action,l.created_at,l.context_json, row_number() OVER (
      PARTITION BY l.tenant_id ORDER BY l.created_at DESC,l.id DESC) AS pos
    FROM public.audit_logs l WHERE l.target_type='tenant' AND l.target_id=l.tenant_id
      AND l.action IN ('tenant_account_created','tenant_subscription_updated','tenant_operations_updated')
  ), timeline AS (
    SELECT e.tenant_id,jsonb_agg(jsonb_build_object('at',e.created_at,'action',e.action,
      'status',e.context_json->>'status','seats',e.context_json->>'purchasedSeatCount',
      'end',e.context_json->>'serviceEndAt') ORDER BY e.pos) AS entries
    FROM events e WHERE e.pos<=10 GROUP BY e.tenant_id
  )
  SELECT t.id, coalesce(p.customer_kind,CASE WHEN t.status='trial' THEN 'trial' ELSE 'unclassified' END),
    coalesce(p.note,''),t.updated_at,coalesce(d.roster,'[]'::jsonb),coalesce(h.entries,'[]'::jsonb)
  FROM public.tenants t LEFT JOIN brokerdesk_private.account_operations p ON p.tenant_id=t.id
  LEFT JOIN directory d ON d.tenant_id=t.id LEFT JOIN timeline h ON h.tenant_id=t.id
  ORDER BY t.created_at,t.id;
END $$;

CREATE FUNCTION brokerdesk_private.save_account_operations(
  target text, customer_type text, memo text, expected_updated_at timestamptz
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor text := brokerdesk_private.current_user_id();
  prior timestamptz;
BEGIN
  IF NOT EXISTS (SELECT FROM public.tenant_memberships m WHERE m.user_id=actor AND m.role='platform_owner' AND m.status='active') THEN
    RAISE EXCEPTION 'platform owner required' USING ERRCODE='42501';
  END IF;
  IF target IS NULL OR btrim(target) = '' OR customer_type NOT IN ('standard','trial','internal','unclassified') OR memo IS NULL OR char_length(memo) > 1000 OR expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'invalid account details' USING ERRCODE='22023';
  END IF;
  SELECT updated_at INTO prior FROM public.tenants WHERE id=target FOR UPDATE;
  IF NOT FOUND OR date_trunc('milliseconds',prior) IS DISTINCT FROM date_trunc('milliseconds',expected_updated_at) THEN
    RAISE EXCEPTION 'account changed' USING ERRCODE='40001';
  END IF;
  INSERT INTO brokerdesk_private.account_operations(tenant_id,customer_kind,note)
    VALUES (target,customer_type,memo)
  ON CONFLICT (tenant_id) DO UPDATE SET customer_kind=excluded.customer_kind,note=excluded.note;
  INSERT INTO public.audit_logs(id,tenant_id,user_id,actor_id,action,target_type,target_id,message,context_json,created_at)
    VALUES ('audit_'||md5(clock_timestamp()::text||random()::text),target,actor,actor,
      'tenant_operations_updated','tenant',target,'客户运营分类与平台备注已更新。',
      jsonb_build_object('customerKind',customer_type),NOW());
END $$;

REVOKE ALL ON FUNCTION brokerdesk_private.account_directory(),
 brokerdesk_private.save_account_operations(text,text,text,timestamptz) FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','brokerdesk_admin') LOOP
    EXECUTE format('REVOKE ALL ON brokerdesk_private.account_operations FROM %I',r);
    EXECUTE format('REVOKE ALL ON FUNCTION brokerdesk_private.account_directory(), brokerdesk_private.save_account_operations(text,text,text,timestamptz) FROM %I',r);
  END LOOP;
END $acl$;
GRANT EXECUTE ON FUNCTION brokerdesk_private.account_directory(),
 brokerdesk_private.save_account_operations(text,text,text,timestamptz) TO brokerdesk_runtime;
