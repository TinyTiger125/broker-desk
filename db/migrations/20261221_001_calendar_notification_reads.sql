-- Per-tenant, per-account calendar notification read receipts.
-- Read receipts are monotonic: marking the same notification more than once is
-- safe and does not mutate appointment state, appointment events, or reminders.

CREATE TABLE IF NOT EXISTS public.calendar_notification_reads (
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notification_id TEXT NOT NULL CHECK (btrim(notification_id) <> ''),
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, user_id, notification_id)
);

CREATE INDEX IF NOT EXISTS calendar_notification_reads_account_idx
  ON public.calendar_notification_reads (tenant_id, user_id, read_at DESC);

REVOKE ALL ON public.calendar_notification_reads FROM PUBLIC;
-- Managed providers may grant API roles directly on new public tables by default.
-- This table is runtime-only; remove those grants when the roles exist.
DO $revoke$
DECLARE recipient text;
BEGIN
  FOR recipient IN
    SELECT rolname
    FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES ON TABLE public.calendar_notification_reads FROM %I',
      recipient
    );
  END LOOP;
END $revoke$;
ALTER TABLE public.calendar_notification_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_notification_reads FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS brokerdesk_calendar_notification_reads_select
  ON public.calendar_notification_reads;
CREATE POLICY brokerdesk_calendar_notification_reads_select
  ON public.calendar_notification_reads
  FOR SELECT USING (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND user_id = brokerdesk_private.current_user_id()
  );

DROP POLICY IF EXISTS brokerdesk_calendar_notification_reads_insert
  ON public.calendar_notification_reads;
CREATE POLICY brokerdesk_calendar_notification_reads_insert
  ON public.calendar_notification_reads
  FOR INSERT WITH CHECK (
    brokerdesk_private.can_access_tenant(tenant_id)
    AND user_id = brokerdesk_private.current_user_id()
  );

DO $acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'brokerdesk_runtime') THEN
    EXECUTE 'GRANT SELECT, INSERT ON public.calendar_notification_reads TO brokerdesk_runtime';
  END IF;
END $acl$;
