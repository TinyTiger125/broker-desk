-- Broker Desk calendar Stage 1.
-- This migration is additive. Existing business tables and prior migrations are
-- intentionally untouched; application visibility checks remain authoritative.

CREATE TABLE IF NOT EXISTS public.appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  kind TEXT NOT NULL CHECK (kind IN ('viewing','visit','online','call','disclosure','signing','keys','inspection','internal','other')),
  start_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  end_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  client_id TEXT REFERENCES public.clients(id),
  case_id TEXT REFERENCES public.brokerage_cases(id),
  property_ids TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  location TEXT NOT NULL DEFAULT '' CHECK (char_length(location) <= 500),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 5000),
  assignee_id TEXT NOT NULL REFERENCES public.users(id),
  status TEXT NOT NULL DEFAULT 'tentative' CHECK (status IN ('tentative','confirmed','ongoing','completed','cancelled','no_show')),
  reminder_minutes INTEGER NOT NULL DEFAULT 30 CHECK (reminder_minutes BETWEEN 0 AND 10080),
  proposal_start_at TIMESTAMP WITHOUT TIME ZONE,
  proposal_end_at TIMESTAMP WITHOUT TIME ZONE,
  feedback JSONB,
  follow_up_id TEXT REFERENCES public.follow_ups(id),
  created_by_id TEXT NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at > start_at),
  CHECK (end_at - start_at >= INTERVAL '5 minutes'),
  CHECK (end_at - start_at <= INTERVAL '12 hours'),
  CHECK ((proposal_start_at IS NULL AND proposal_end_at IS NULL) OR (proposal_start_at IS NOT NULL AND proposal_end_at IS NOT NULL AND proposal_end_at > proposal_start_at))
);

CREATE TABLE IF NOT EXISTS public.appointment_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  appointment_id TEXT NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  operation_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES public.users(id),
  source TEXT NOT NULL DEFAULT 'human' CHECK (source IN ('human','ai')),
  action TEXT NOT NULL,
  summary TEXT NOT NULL CHECK (char_length(summary) <= 1000),
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, operation_id)
);

CREATE TABLE IF NOT EXISTS public.appointment_idempotency (
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK (char_length(key) BETWEEN 1 AND 160),
  actor_id TEXT NOT NULL REFERENCES public.users(id),
  command_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  appointment_id TEXT NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  operation_id TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, key)
);

CREATE INDEX IF NOT EXISTS appointments_tenant_time_idx
  ON public.appointments (tenant_id, start_at, end_at, id);
CREATE INDEX IF NOT EXISTS appointments_assignee_time_idx
  ON public.appointments (tenant_id, assignee_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS appointments_client_time_idx
  ON public.appointments (tenant_id, client_id, start_at);
CREATE INDEX IF NOT EXISTS appointments_case_time_idx
  ON public.appointments (tenant_id, case_id, start_at);
CREATE INDEX IF NOT EXISTS appointments_property_ids_gin_idx
  ON public.appointments USING GIN (property_ids);
CREATE INDEX IF NOT EXISTS appointment_events_appointment_idx
  ON public.appointment_events (tenant_id, appointment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS appointment_idempotency_appointment_idx
  ON public.appointment_idempotency (tenant_id, appointment_id);

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_idempotency FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS brokerdesk_appointments_select ON public.appointments;
CREATE POLICY brokerdesk_appointments_select ON public.appointments
  FOR SELECT USING (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND (
      assignee_id = brokerdesk_private.current_user_id()
      OR EXISTS (
        SELECT 1 FROM public.clients c
        WHERE c.id = appointments.client_id AND c.tenant_id = appointments.tenant_id
          AND c.owner_resolution_status = 'resolved'
          AND c.current_owner_user_id IS NOT NULL
          AND (c.visibility_scope = 'company_read' OR c.current_owner_user_id = brokerdesk_private.current_user_id())
      )
      OR EXISTS (
        SELECT 1 FROM public.properties p
        WHERE p.id = ANY(appointments.property_ids) AND p.tenant_id = appointments.tenant_id
          AND p.owner_resolution_status = 'resolved'
          AND p.current_owner_user_id IS NOT NULL
          AND (p.visibility_scope = 'company_read' OR p.current_owner_user_id = brokerdesk_private.current_user_id())
      )
      OR EXISTS (
        SELECT 1 FROM public.brokerage_cases bc
        WHERE bc.id = appointments.case_id AND bc.tenant_id = appointments.tenant_id
          AND bc.owner_resolution_status = 'resolved'
          AND bc.current_owner_user_id IS NOT NULL
          AND (bc.visibility_scope = 'company_read' OR bc.current_owner_user_id = brokerdesk_private.current_user_id())
      )
    )
  );

DROP POLICY IF EXISTS brokerdesk_appointments_insert ON public.appointments;
CREATE POLICY brokerdesk_appointments_insert ON public.appointments
  FOR INSERT WITH CHECK (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND created_by_id = brokerdesk_private.current_user_id()
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships m
      WHERE m.tenant_id = appointments.tenant_id AND m.user_id = appointments.assignee_id AND m.status = 'active'
    )
    AND (
      assignee_id = brokerdesk_private.current_user_id()
      OR EXISTS (
        SELECT 1 FROM public.tenant_memberships m
        WHERE m.tenant_id = appointments.tenant_id
          AND m.user_id = brokerdesk_private.current_user_id()
          AND m.status = 'active'
          AND m.role IN ('platform_owner','tenant_owner','tenant_admin','manager')
      )
    )
  );

DROP POLICY IF EXISTS brokerdesk_appointments_update ON public.appointments;
CREATE POLICY brokerdesk_appointments_update ON public.appointments
  FOR UPDATE USING (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND (
      assignee_id = brokerdesk_private.current_user_id()
      OR EXISTS (
        SELECT 1 FROM public.tenant_memberships m
        WHERE m.tenant_id = appointments.tenant_id
          AND m.user_id = brokerdesk_private.current_user_id()
          AND m.status = 'active'
          AND m.role IN ('platform_owner','tenant_owner','tenant_admin','manager')
      )
    )
  ) WITH CHECK (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships m
      WHERE m.tenant_id = appointments.tenant_id AND m.user_id = appointments.assignee_id AND m.status = 'active'
    )
  );

DROP POLICY IF EXISTS brokerdesk_appointments_delete ON public.appointments;
CREATE POLICY brokerdesk_appointments_delete ON public.appointments
  FOR DELETE USING (false);

DROP POLICY IF EXISTS brokerdesk_appointment_events_select ON public.appointment_events;
CREATE POLICY brokerdesk_appointment_events_select ON public.appointment_events
  FOR SELECT USING (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND EXISTS (SELECT 1 FROM public.appointments a WHERE a.id = appointment_events.appointment_id AND a.tenant_id = appointment_events.tenant_id)
  );

DROP POLICY IF EXISTS brokerdesk_appointment_events_insert ON public.appointment_events;
CREATE POLICY brokerdesk_appointment_events_insert ON public.appointment_events
  FOR INSERT WITH CHECK (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND actor_id = brokerdesk_private.current_user_id()
  );

DROP POLICY IF EXISTS brokerdesk_appointment_idempotency_select ON public.appointment_idempotency;
CREATE POLICY brokerdesk_appointment_idempotency_select ON public.appointment_idempotency
  FOR SELECT USING (brokerdesk_private.can_access_tenant(tenant_id) AND actor_id = brokerdesk_private.current_user_id());

DROP POLICY IF EXISTS brokerdesk_appointment_idempotency_insert ON public.appointment_idempotency;
CREATE POLICY brokerdesk_appointment_idempotency_insert ON public.appointment_idempotency
  FOR INSERT WITH CHECK (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND actor_id = brokerdesk_private.current_user_id()
  );

-- SELECT ... FOR UPDATE is used only to serialize a repeated idempotency key.
-- No application path updates this table after insertion, so the update policy
-- deliberately makes such writes impossible while still permitting the row
-- lock for the authenticated actor.
DROP POLICY IF EXISTS brokerdesk_appointment_idempotency_lock ON public.appointment_idempotency;
CREATE POLICY brokerdesk_appointment_idempotency_lock ON public.appointment_idempotency
  FOR UPDATE USING (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND actor_id = brokerdesk_private.current_user_id()
  ) WITH CHECK (false);

-- A trigger blocks cross-tenant relation forgery even if an application caller
-- bypasses the normal visibility resolver. It validates ownership tenancy only;
-- read/write visibility remains in the existing record resolver and RLS.
CREATE OR REPLACE FUNCTION brokerdesk_private.guard_appointment_relations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE property_id TEXT;
BEGIN
  IF NEW.client_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.clients c WHERE c.id = NEW.client_id AND c.tenant_id = NEW.tenant_id
  ) THEN RAISE EXCEPTION 'appointment client tenant mismatch' USING ERRCODE='22023'; END IF;
  IF NEW.case_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.brokerage_cases c WHERE c.id = NEW.case_id AND c.tenant_id = NEW.tenant_id
  ) THEN RAISE EXCEPTION 'appointment case tenant mismatch' USING ERRCODE='22023'; END IF;
  FOREACH property_id IN ARRAY COALESCE(NEW.property_ids, '{}'::TEXT[]) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.properties p WHERE p.id = property_id AND p.tenant_id = NEW.tenant_id
    ) THEN RAISE EXCEPTION 'appointment property tenant mismatch' USING ERRCODE='22023'; END IF;
  END LOOP;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS appointments_relation_guard ON public.appointments;
CREATE TRIGGER appointments_relation_guard
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION brokerdesk_private.guard_appointment_relations();

CREATE OR REPLACE FUNCTION brokerdesk_private.guard_appointment_event_tenant()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.id = NEW.appointment_id AND a.tenant_id = NEW.tenant_id
  ) THEN RAISE EXCEPTION 'appointment event tenant mismatch' USING ERRCODE='22023'; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS appointment_events_tenant_guard ON public.appointment_events;
CREATE TRIGGER appointment_events_tenant_guard
  BEFORE INSERT ON public.appointment_events
  FOR EACH ROW EXECUTE FUNCTION brokerdesk_private.guard_appointment_event_tenant();

-- Conflict checks intentionally return only scheduling fields. They do not
-- expose notes, locations, or relation labels, and are not a general record
-- reader. The service uses this narrow definer function to detect a hidden
-- assignee collision without weakening appointment SELECT visibility.
CREATE OR REPLACE FUNCTION brokerdesk_private.calendar_active_conflicts(target_tenant TEXT)
RETURNS TABLE(
  id TEXT, tenant_id TEXT, version INTEGER, kind TEXT, start_at TEXT, end_at TEXT,
  client_id TEXT, case_id TEXT, property_ids TEXT[], assignee_id TEXT, status TEXT,
  proposal_start TEXT, proposal_end TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT brokerdesk_private.can_access_tenant(target_tenant) THEN
    RAISE EXCEPTION 'calendar tenant access denied' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT a.id, a.tenant_id, a.version, a.kind,
    to_char(a.start_at, 'YYYY-MM-DD"T"HH24:MI'),
    to_char(a.end_at, 'YYYY-MM-DD"T"HH24:MI'),
    a.client_id, a.case_id, a.property_ids, a.assignee_id, a.status,
    CASE WHEN a.proposal_start_at IS NULL THEN NULL ELSE to_char(a.proposal_start_at, 'YYYY-MM-DD"T"HH24:MI') END,
    CASE WHEN a.proposal_end_at IS NULL THEN NULL ELSE to_char(a.proposal_end_at, 'YYYY-MM-DD"T"HH24:MI') END
  FROM public.appointments a
  WHERE a.tenant_id = target_tenant AND a.status IN ('tentative','confirmed','ongoing');
END $$;

REVOKE ALL ON FUNCTION brokerdesk_private.calendar_active_conflicts(TEXT) FROM PUBLIC;

REVOKE ALL ON public.appointments, public.appointment_events, public.appointment_idempotency FROM PUBLIC;

DO $acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'brokerdesk_runtime') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON public.appointments TO brokerdesk_runtime';
    EXECUTE 'GRANT SELECT, INSERT ON public.appointment_events TO brokerdesk_runtime';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON public.appointment_idempotency TO brokerdesk_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION brokerdesk_private.calendar_active_conflicts(TEXT) TO brokerdesk_runtime';
  END IF;
END $acl$;
