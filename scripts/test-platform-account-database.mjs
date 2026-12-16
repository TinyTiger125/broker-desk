import assert from "node:assert/strict";

// Disposable PostgreSQL fixture only. No live identities or outbound mail.
export async function verifyDirectory(db, preview) {
  const check = "SELECT * FROM brokerdesk_private.account_directory()";
  const save = "SELECT brokerdesk_private.save_account_operations('qa_org_2','internal','private-test-note',$1)";
  const owner = "SELECT set_config('app.external_auth_subject','demo:user_demo',true)";
  const member = "SELECT set_config('app.external_auth_subject','demo:qa_member_1',true)";
  const before = (await db.query("SELECT updated_at FROM public.tenants WHERE id='qa_org_2'")).rows[0].updated_at;
  for (const [sql,args,identity,expected] of [
    [check,[],member,"42501"],[save,[before],member,"42501"],
    ["SELECT * FROM brokerdesk_private.account_operations",[],owner,"42501"],
    [save,[new Date(0)],owner,"40001"],
  ]) {
    await db.query("BEGIN; SET LOCAL ROLE brokerdesk_runtime");
    await db.query(identity);
    await assert.rejects(db.query(sql,args),{code:expected});
    await db.query("ROLLBACK");
  }
  await db.query("BEGIN; SET LOCAL ROLE brokerdesk_runtime");
  await db.query(owner);
  await db.query(save,[before]);
  const rows = (await db.query(check)).rows;
  assert.equal(rows.find(r=>r.organization_id==="qa_org_2").operations_note,"private-test-note");
  assert.ok(rows.find(r=>r.organization_id==="qa_org_1").members.some(m=>m.name==="Demo Peer"));
  assert.doesNotMatch(JSON.stringify(rows),/password_hash|external_auth_subject|invitation_url|Canary Avenue|HiddenMemo/);
  await db.query("ROLLBACK");
  await db.query("BEGIN; SET LOCAL ROLE brokerdesk_runtime");
  await db.query(owner);
  const rolledBack = (await db.query(check)).rows.find((row) => row.organization_id === "qa_org_2");
  assert.notEqual(rolledBack.operations_note, "private-test-note");
  await db.query("ROLLBACK");
  console.log("Directory permissions, stale write, rollback and projected member data PASS");
  if (!preview) return;

  const baseline = (await db.query(`
    SELECT t.id, t.updated_at, m.id AS membership_id, m.user_id
    FROM public.tenants t JOIN public.tenant_memberships m ON m.tenant_id=t.id
    WHERE t.id='qa_org_2' AND m.status <> 'removed'
    ORDER BY m.id LIMIT 1
  `)).rows[0];
  assert(baseline, "missing trial-to-formal baseline account");
  await db.query("BEGIN; SET LOCAL ROLE brokerdesk_runtime");
  await db.query(owner);
  await db.query("SELECT brokerdesk_private.save_account_operations('qa_org_2','trial','trial-note',$1)", [baseline.updated_at]);
  const active = (await db.query(`SELECT * FROM brokerdesk_private.update_platform_tenant_account(
    'user_demo','qa_org_2','active',5,NULL,NULL
  )`)).rows[0];
  assert.equal(active.tenant_record.id, "qa_org_2");
  const trialRow = (await db.query(check)).rows.find((row) => row.organization_id === "qa_org_2");
  assert.equal(trialRow.customer_kind, "trial", "active lifecycle with trial classification must remain trial");
  assert.ok(trialRow.members.some((member) => member.id === baseline.membership_id && member.isBoundToExternalAuth === true));
  const updatedAt = new Date(active.tenant_record.updated_at).toISOString();
  await db.query("SELECT brokerdesk_private.save_account_operations('qa_org_2','standard','formal-note',$1)", [updatedAt]);
  const formalRow = (await db.query(check)).rows.find((row) => row.organization_id === "qa_org_2");
  assert.equal(formalRow.customer_kind, "standard", "trial to formal must persist the explicit standard classification");
  assert.ok(formalRow.members.some((member) => member.id === baseline.membership_id));
  await db.query("ROLLBACK");
  console.log("Active+trial mapping, trial-to-formal continuity and member preservation PASS");
  await db.query(`
    INSERT INTO public.tenants(id,name,slug,account_type,status,purchased_seat_count)
    SELECT 'qa_org_'||i,'Demo Agency '||lpad(i::text,3,'0'),'qa-org-'||i,'company',CASE WHEN i%9=0 THEN 'trial' ELSE 'active' END,3 FROM generate_series(37,100) i;
    INSERT INTO public.users(id,name,email,password_hash,external_auth_subject)
    SELECT 'qa_member_'||i, 'Demo Broker '||i,'broker'||i||'@example.invalid','non-login','demo:qa_member_'||i FROM generate_series(37,100) i;
    INSERT INTO public.tenant_memberships(id,tenant_id,user_id,role,capability,status,invitation_provider,invitation_status,invitation_delivery_state)
    SELECT 'qa_membership_'||i,'qa_org_'||i,'qa_member_'||i,'tenant_owner','company_owner','active','manual','accepted','ready' FROM generate_series(37,100) i;
    UPDATE public.tenants SET service_end_at=(now() at time zone 'Asia/Tokyo')::date + ((substring(id from 8)::int % 25)-2)
        WHERE id like 'qa_org_%' AND substring(id from 8)::int < 26;
    UPDATE public.tenants SET purchased_seat_count=1 WHERE id IN ('qa_org_2','qa_org_6');
    INSERT INTO brokerdesk_private.account_operations(tenant_id,customer_kind)
      SELECT id,CASE WHEN id IN ('qa_org_1','qa_org_99') THEN 'internal' WHEN status='trial' THEN 'trial' ELSE 'standard' END
      FROM public.tenants WHERE id LIKE 'qa_org_%';
    UPDATE public.tenant_memberships SET status='invited',invitation_status='pending' WHERE id='qa_membership_9';
    UPDATE public.users SET external_auth_subject=NULL WHERE id='qa_member_9';
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,last_sign_in_at timestamptz);
    INSERT INTO auth.users SELECT md5(id)::uuid,now() - substring(id from 11)::int * interval '2 hour'
      FROM public.users WHERE id LIKE 'qa_member_%' AND id NOT IN ('qa_member_1','qa_member_2','qa_member_9');
    UPDATE public.users SET external_auth_subject='supabase:'||md5(id)::uuid::text
      WHERE id LIKE 'qa_member_%' AND id NOT IN ('qa_member_1','qa_member_2','qa_member_9');
  `);
  await db.query("BEGIN; SET LOCAL ROLE brokerdesk_runtime");
  await db.query(owner);
  const sample = (await db.query(check)).rows;
  assert.equal(sample.length, 100, "directory must return all 100 synthetic institutions");
  assert.ok(sample.find(r=>r.organization_id==="qa_org_3").members[0].lastLoginAt);
  assert.equal(sample.find(r=>r.organization_id==="qa_org_9").members[0].lastLoginAt,null);
  await db.query("ROLLBACK");
  console.log("100 synthetic institutions, simulated Supabase timestamp and missing login PASS");
}
