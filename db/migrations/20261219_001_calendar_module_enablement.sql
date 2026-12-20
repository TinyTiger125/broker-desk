-- Broker Desk calendar module enablement.
-- The state is tenant-scoped, append-only through audit logs, and defaults to
-- enabled when no row exists. Appointment data is never deleted by this module.

CREATE TABLE IF NOT EXISTS public.tenant_module_states (
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL CHECK (module_key = 'calendar'),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by_id TEXT REFERENCES public.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, module_key)
);

CREATE INDEX IF NOT EXISTS tenant_module_states_tenant_idx
  ON public.tenant_module_states (tenant_id, module_key);

REVOKE ALL ON public.tenant_module_states FROM PUBLIC;

-- Hosted Postgres installations may grant new tables directly to named
-- application roles through their default ACL. Keep this table private even
-- when those roles exist, without making the migration depend on them.
ALTER TABLE public.tenant_module_states ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION brokerdesk_private.calendar_module_platform_owner(actor TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships m
    WHERE m.user_id = actor
      AND m.role = 'platform_owner'
      AND m.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION brokerdesk_private.get_calendar_module_state(target_tenant TEXT)
RETURNS TABLE(
  tenant_id TEXT,
  module_key TEXT,
  enabled BOOLEAN,
  version INTEGER,
  updated_at TIMESTAMPTZ,
  updated_by_id TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor TEXT := brokerdesk_private.current_user_id();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = target_tenant) THEN
    RAISE EXCEPTION 'calendar module tenant not found' USING ERRCODE = '22023';
  END IF;
  IF NOT brokerdesk_private.can_access_tenant(target_tenant)
     AND NOT brokerdesk_private.calendar_module_platform_owner(actor) THEN
    RAISE EXCEPTION 'calendar module access denied' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT target_tenant,
    'calendar'::TEXT,
    COALESCE(s.enabled, TRUE),
    COALESCE(s.version, 1),
    COALESCE(s.updated_at, t.updated_at),
    s.updated_by_id
  FROM public.tenants t
  LEFT JOIN public.tenant_module_states s
    ON s.tenant_id = t.id AND s.module_key = 'calendar'
  WHERE t.id = target_tenant;
END;
$$;

CREATE OR REPLACE FUNCTION brokerdesk_private.get_calendar_module_disable_summary(target_tenant TEXT)
RETURNS TABLE(
  tenant_id TEXT,
  module_key TEXT,
  active_appointment_count INTEGER,
  pending_result_count INTEGER,
  scheduled_reminder_count INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor TEXT := brokerdesk_private.current_user_id();
DECLARE now_wall_clock TIMESTAMP WITHOUT TIME ZONE := CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tokyo';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = target_tenant) THEN
    RAISE EXCEPTION 'calendar module tenant not found' USING ERRCODE = '22023';
  END IF;
  IF NOT brokerdesk_private.can_access_tenant(target_tenant)
     AND NOT brokerdesk_private.calendar_module_platform_owner(actor) THEN
    RAISE EXCEPTION 'calendar module access denied' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT target_tenant,
    'calendar'::TEXT,
    COUNT(*) FILTER (WHERE a.status IN ('tentative', 'confirmed', 'ongoing'))::INTEGER,
    COUNT(*) FILTER (WHERE a.status IN ('tentative', 'confirmed', 'ongoing') AND a.end_at < now_wall_clock)::INTEGER,
    COUNT(*) FILTER (WHERE a.status IN ('tentative', 'confirmed', 'ongoing') AND a.end_at >= now_wall_clock AND a.reminder_minutes > 0)::INTEGER
  FROM public.appointments a
  WHERE a.tenant_id = target_tenant;
END;
$$;

CREATE OR REPLACE FUNCTION brokerdesk_private.set_calendar_module_state(
  target_tenant TEXT,
  requested_action TEXT,
  expected_version INTEGER,
  requested_actor TEXT
)
RETURNS TABLE(
  tenant_id TEXT,
  module_key TEXT,
  enabled BOOLEAN,
  version INTEGER,
  updated_at TIMESTAMPTZ,
  updated_by_id TEXT,
  active_appointment_count INTEGER,
  pending_result_count INTEGER,
  scheduled_reminder_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor TEXT := brokerdesk_private.current_user_id();
DECLARE tenant_updated_at TIMESTAMPTZ;
DECLARE current_enabled BOOLEAN;
DECLARE current_version INTEGER;
DECLARE next_enabled BOOLEAN;
DECLARE next_version INTEGER;
DECLARE summary RECORD;
DECLARE changed_at TIMESTAMPTZ := NOW();
BEGIN
  IF requested_action NOT IN ('enable', 'disable') OR expected_version IS NULL OR expected_version < 1 THEN
    RAISE EXCEPTION 'calendar module invalid action' USING ERRCODE = '22023';
  END IF;
  IF requested_actor IS NULL OR btrim(requested_actor) = '' THEN
    RAISE EXCEPTION 'calendar module actor required' USING ERRCODE = '42501';
  END IF;
  IF actor IS DISTINCT FROM requested_actor THEN
    RAISE EXCEPTION 'calendar module actor mismatch' USING ERRCODE = '42501';
  END IF;
  IF NOT brokerdesk_private.calendar_module_platform_owner(requested_actor) THEN
    RAISE EXCEPTION 'calendar module platform owner required' USING ERRCODE = '42501';
  END IF;

  SELECT t.updated_at INTO tenant_updated_at
  FROM public.tenants t
  WHERE t.id = target_tenant
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'calendar module tenant not found' USING ERRCODE = '22023';
  END IF;

  SELECT s.enabled, s.version
    INTO current_enabled, current_version
  FROM public.tenant_module_states s
  WHERE s.tenant_id = target_tenant AND s.module_key = 'calendar'
  FOR UPDATE;

  current_enabled := COALESCE(current_enabled, TRUE);
  current_version := COALESCE(current_version, 1);
  IF current_version <> expected_version THEN
    RAISE EXCEPTION 'calendar module version conflict' USING ERRCODE = '40001';
  END IF;

  next_enabled := requested_action = 'enable';
  -- Assign the composite record shape before the enable branch reaches the
  -- audit expression; disable replaces these NULLs with the live summary.
  SELECT NULL::INTEGER AS active_appointment_count,
    NULL::INTEGER AS pending_result_count,
    NULL::INTEGER AS scheduled_reminder_count
    INTO summary;
  IF current_enabled = next_enabled THEN
    SELECT s.active_appointment_count, s.pending_result_count, s.scheduled_reminder_count
      INTO summary
    FROM brokerdesk_private.get_calendar_module_disable_summary(target_tenant) s;
    RETURN QUERY
    SELECT target_tenant, 'calendar'::TEXT, current_enabled, current_version,
      COALESCE((SELECT tms.updated_at FROM public.tenant_module_states tms WHERE tms.tenant_id = target_tenant AND tms.module_key = 'calendar'), tenant_updated_at),
      (SELECT tms.updated_by_id FROM public.tenant_module_states tms WHERE tms.tenant_id = target_tenant AND tms.module_key = 'calendar'),
      CASE WHEN NOT next_enabled THEN summary.active_appointment_count ELSE NULL END,
      CASE WHEN NOT next_enabled THEN summary.pending_result_count ELSE NULL END,
      CASE WHEN NOT next_enabled THEN summary.scheduled_reminder_count ELSE NULL END;
    RETURN;
  END IF;

  IF NOT next_enabled THEN
    SELECT s.active_appointment_count, s.pending_result_count, s.scheduled_reminder_count
      INTO summary
    FROM brokerdesk_private.get_calendar_module_disable_summary(target_tenant) s;
  END IF;

  next_version := current_version + 1;
  INSERT INTO public.tenant_module_states (tenant_id, module_key, enabled, version, updated_by_id, updated_at)
  VALUES (target_tenant, 'calendar', next_enabled, next_version, requested_actor, changed_at)
  ON CONFLICT ON CONSTRAINT tenant_module_states_pkey DO UPDATE SET
    enabled = EXCLUDED.enabled,
    version = EXCLUDED.version,
    updated_by_id = EXCLUDED.updated_by_id,
    updated_at = EXCLUDED.updated_at;

  INSERT INTO public.audit_logs (
    id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json, created_at
  ) VALUES (
    'audit_' || md5(clock_timestamp()::TEXT || random()::TEXT),
    target_tenant,
    requested_actor,
    requested_actor,
    CASE WHEN next_enabled THEN 'calendar_module_enabled' ELSE 'calendar_module_disabled' END,
    'tenant',
    target_tenant,
    CASE WHEN next_enabled THEN '业务日历已重新启用。' ELSE '业务日历已停用，预约资料、关联、历史和审计保留。' END,
    jsonb_build_object(
      'module', 'calendar',
      'enabled', next_enabled,
      'version', next_version,
      'activeAppointmentCount', CASE WHEN NOT next_enabled THEN summary.active_appointment_count ELSE NULL END,
      'pendingResultCount', CASE WHEN NOT next_enabled THEN summary.pending_result_count ELSE NULL END,
      'scheduledReminderCount', CASE WHEN NOT next_enabled THEN summary.scheduled_reminder_count ELSE NULL END
    ),
    changed_at
  );

  RETURN QUERY
  SELECT target_tenant, 'calendar'::TEXT, next_enabled, next_version, changed_at, requested_actor,
    CASE WHEN NOT next_enabled THEN summary.active_appointment_count ELSE NULL END,
    CASE WHEN NOT next_enabled THEN summary.pending_result_count ELSE NULL END,
    CASE WHEN NOT next_enabled THEN summary.scheduled_reminder_count ELSE NULL END;
END;
$$;

REVOKE ALL ON FUNCTION brokerdesk_private.calendar_module_platform_owner(TEXT),
  brokerdesk_private.get_calendar_module_state(TEXT),
  brokerdesk_private.get_calendar_module_disable_summary(TEXT),
  brokerdesk_private.set_calendar_module_state(TEXT, TEXT, INTEGER, TEXT)
  FROM PUBLIC;

DO $acl$
DECLARE direct_role TEXT;
BEGIN
  FOREACH direct_role IN ARRAY ARRAY[
    'anon',
    'authenticated',
    'service_role',
    'brokerdesk_runtime',
    'brokerdesk_admin'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = direct_role) THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE public.tenant_module_states FROM %I',
        direct_role
      );
      EXECUTE format(
        'REVOKE ALL ON FUNCTION brokerdesk_private.calendar_module_platform_owner(TEXT), '
        || 'brokerdesk_private.get_calendar_module_state(TEXT), '
        || 'brokerdesk_private.get_calendar_module_disable_summary(TEXT), '
        || 'brokerdesk_private.set_calendar_module_state(TEXT, TEXT, INTEGER, TEXT) '
        || 'FROM %I',
        direct_role
      );
    END IF;
  END LOOP;
END $acl$;

DO $acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'brokerdesk_runtime') THEN
    GRANT USAGE ON SCHEMA brokerdesk_private TO brokerdesk_runtime;
    GRANT EXECUTE ON FUNCTION brokerdesk_private.get_calendar_module_state(TEXT) TO brokerdesk_runtime;
    GRANT EXECUTE ON FUNCTION brokerdesk_private.get_calendar_module_disable_summary(TEXT) TO brokerdesk_runtime;
    GRANT EXECUTE ON FUNCTION brokerdesk_private.set_calendar_module_state(TEXT, TEXT, INTEGER, TEXT) TO brokerdesk_runtime;
  END IF;
END $acl$;
