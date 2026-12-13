-- Grants are additive to parent visibility, never a substitute for it.
CREATE TABLE public.disclosure_grants (
  tenant_id text NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  kind text NOT NULL,
  target_id text NOT NULL,
  membership_id text NOT NULL REFERENCES public.tenant_memberships(id) ON DELETE CASCADE,
  owner_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  level text NOT NULL,
  PRIMARY KEY (tenant_id,kind,target_id,membership_id),
  CHECK ((kind='client' AND level IN ('contact','sensitive')) OR (kind='attachment' AND level='original'))
);
CREATE INDEX disclosure_grants_member ON public.disclosure_grants(membership_id);
ALTER TABLE public.disclosure_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disclosure_grants FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.disclosure_grants FROM PUBLIC;
-- Managed providers can grant privileges directly to API roles by default.
-- No client-facing role needs this table, even when a role bypasses RLS.
DO $revoke$
DECLARE recipient text;
BEGIN
  FOR recipient IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.disclosure_grants FROM %I', recipient);
  END LOOP;
END $revoke$;

-- Restrictive policy applies to reads, writes and conflict updates alike.
CREATE POLICY disclosure_boundary ON public.disclosure_grants AS RESTRICTIVE FOR ALL
USING (
  brokerdesk_private.can_access_tenant(tenant_id)
  AND EXISTS (SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=disclosure_grants.tenant_id
    AND m.id=disclosure_grants.membership_id AND m.status='active' AND m.user_id<>disclosure_grants.owner_id)
  AND ((kind='client' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.tenant_id=disclosure_grants.tenant_id
       AND c.id=disclosure_grants.target_id AND c.current_owner_user_id=disclosure_grants.owner_id AND c.visibility_scope='company_read'
       AND c.owner_resolution_status='resolved'))
    OR (kind='attachment' AND EXISTS (SELECT 1 FROM public.attachments a WHERE a.tenant_id=disclosure_grants.tenant_id
       AND a.id=disclosure_grants.target_id AND a.user_id=disclosure_grants.owner_id)))
);
CREATE POLICY disclosure_owner ON public.disclosure_grants FOR ALL
USING (owner_id=brokerdesk_private.current_user_id());
CREATE POLICY disclosure_recipient ON public.disclosure_grants FOR SELECT
USING (EXISTS (SELECT 1 FROM public.tenant_memberships m WHERE m.id=disclosure_grants.membership_id
  AND m.tenant_id=disclosure_grants.tenant_id AND m.user_id=brokerdesk_private.current_user_id()));
GRANT SELECT, INSERT, DELETE, UPDATE(level) ON public.disclosure_grants TO brokerdesk_runtime;

-- Invalidating an identity or making a customer private must not leave dormant grants.
CREATE FUNCTION brokerdesk_private.clear_disclosure_grants() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='tenant_memberships' THEN
    DELETE FROM public.disclosure_grants WHERE tenant_id=OLD.tenant_id AND (membership_id=OLD.id OR owner_id=OLD.user_id);
  ELSE
    DELETE FROM public.disclosure_grants WHERE tenant_id=OLD.tenant_id AND target_id=OLD.id AND kind=TG_ARGV[0];
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION brokerdesk_private.clear_disclosure_grants() FROM PUBLIC;
CREATE TRIGGER end_member_disclosure AFTER UPDATE OF status,user_id,tenant_id ON public.tenant_memberships
  FOR EACH ROW WHEN (NEW.status<>'active' OR NEW.user_id<>OLD.user_id OR NEW.tenant_id<>OLD.tenant_id)
  EXECUTE FUNCTION brokerdesk_private.clear_disclosure_grants();
CREATE TRIGGER end_client_disclosure AFTER UPDATE OF visibility_scope,current_owner_user_id ON public.clients
  FOR EACH ROW WHEN (NEW.visibility_scope='private' OR NEW.current_owner_user_id IS DISTINCT FROM OLD.current_owner_user_id)
  EXECUTE FUNCTION brokerdesk_private.clear_disclosure_grants('client');
CREATE TRIGGER remove_client_disclosure AFTER DELETE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION brokerdesk_private.clear_disclosure_grants('client');
CREATE TRIGGER remove_file_disclosure AFTER DELETE ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION brokerdesk_private.clear_disclosure_grants('attachment');
