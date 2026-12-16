// Completely disposable, local-only identities. No login or database URLs accepted from outside.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { once } from "node:events";
import pg from "pg";
import { runPostgresMigrations } from "./run-postgres-migrations.mjs";

// The existing CI security step runs this suite on a clean checkout.
if (process.argv.includes("--ci") && process.env.GITHUB_ACTIONS !== "true") {
  console.log("Run npm run test:access-browser separately in a clean local checkout.");
  process.exit(0);
}
if (process.env.VERCEL || process.env.NODE_ENV === "production" || process.getuid?.() === 0) throw Error("local test user required");
if ([".env",".env.local",".env.development",".env.development.local"].some(existsSync)) throw Error("clean checkout required");
const bin = existsSync("/opt/homebrew/opt/postgresql@17/bin/initdb") ? "/opt/homebrew/opt/postgresql@17/bin" : execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim();
const tmp = mkdtempSync(join(process.platform === "darwin" ? "/private/tmp" : tmpdir(), "bd-privacy-"));
const dir = join(tmp,"cluster");
const command = (exe,args) => execFileSync(join(bin,exe),args,{stdio:"pipe",env:{PATH:process.env.PATH,LANG:"C",HOME:tmp}});
const url = "postgresql://postgres@localhost:55447/postgres?host="+encodeURIComponent(tmp);
const clean = {PATH: process.env.PATH, HOME:tmp, NEXT_TELEMETRY_DISABLED:"1"};
let started=false, server;
const db=new pg.Client(url);
try {
  command("initdb",["-D",dir,"-U","postgres","--no-locale","--encoding=UTF8","--auth-host=reject","--auth-local=trust"]);
  command("pg_ctl",["-D",dir,"-o",`-F -p 55447 -k ${tmp} -c listen_addresses='' -c unix_socket_permissions=0700`,"-l",join(tmp,"log"),"-w","start"]);
  started=true;
  await db.connect();
  await db.query("CREATE ROLE authenticated NOLOGIN; CREATE ROLE anon NOLOGIN");
  const migrations=await runPostgresMigrations({databaseUrl:url,prepareEmptyDatabase:true,log:()=>{}});
  console.log("Applied",migrations.appliedCount,"local migrations");
  await db.query(`
  INSERT INTO tenants(id,name,slug,account_type,status,purchased_seat_count)
    SELECT 'qa_org_'||i, 'Demo Agency '||lpad(i::text,3,'0'), 'qa-org-'||i,'company',
    CASE WHEN i%7=0 THEN 'suspended' WHEN i%4=0 THEN 'trial' ELSE 'active' END, 5+i%9 FROM generate_series(1,36) i;
  INSERT INTO users(id,name,email,password_hash,external_auth_subject)
    SELECT 'qa_member_'||i, 'Demo Broker '||i,'broker'||i||'@example.invalid','non-login','demo:qa_member_'||i FROM generate_series(1,36) i;
  INSERT INTO users(id,name,email,password_hash,external_auth_subject) VALUES
    ('user_demo','Demo Manager','manager@example.invalid','non-login','demo:user_demo'),
    ('qa_peer','Demo Peer','peer@example.invalid','non-login','demo:qa_peer') ON CONFLICT(id) DO UPDATE SET external_auth_subject=excluded.external_auth_subject;
  INSERT INTO tenant_memberships(id,tenant_id,user_id,role,capability,status,invitation_provider,invitation_status,invitation_delivery_state)
    SELECT 'qa_membership_'||i,'qa_org_'||i,'qa_member_'||i,'tenant_owner','company_owner','active','manual','accepted','ready' FROM generate_series(1,36) i;
  INSERT INTO tenant_memberships(id,tenant_id,user_id,role,capability,status,invitation_provider,invitation_status,invitation_delivery_state) VALUES
    ('qa_ops','qa_org_1','user_demo','platform_owner','company_owner','active','manual','accepted','ready'),
    ('qa_peer_id','qa_org_1','qa_peer','broker','ordinary_member','active','manual','accepted','ready');
  SELECT set_config('app.external_auth_subject','demo:qa_member_1',false);
  INSERT INTO clients(id,tenant_id,owner_user_id,created_by_user_id,current_owner_user_id,owner_resolution_status,visibility_scope,name,phone,email,purpose,stage,temperature,current_address,annual_income,notes)
    VALUES ('qa_client','qa_org_1','qa_member_1','qa_member_1','qa_member_1','resolved','company_read','QA Maple','08000007777','maple@example.invalid','buy','lead','warm','Canary Avenue 798',7821345,'HiddenMemo938'),
    ('qa_private','qa_org_1','qa_member_1','qa_member_1','qa_member_1','resolved','private','QA Pine','08000008888',NULL,'buy','lead','warm',NULL,NULL,NULL);
  INSERT INTO attachments(id,tenant_id,user_id,target_type,target_id,file_name,file_type,file_size_bytes,storage_path)
    VALUES ('qa_doc','qa_org_1','qa_member_1','party','qa_client','RestrictedFixture.pdf','application/pdf',12,'postgres-private://qa_doc');
  INSERT INTO attachment_links(id,tenant_id,attachment_id,target_type,target_id,category,created_by_user_id)
    VALUES ('qa_link','qa_org_1','qa_doc','party','qa_client','identity','qa_member_1');`);
  const bytes=Buffer.from("%PDF-qa-test");
  await db.query("INSERT INTO private_attachment_blobs(attachment_id,tenant_id,content,sha256) VALUES ('qa_doc','qa_org_1',$1,$2)",[bytes,createHash("sha256").update(bytes).digest("hex")]);
  symlinkSync(resolve("db"),join(tmp,"db"),"dir");
  execFileSync(process.execPath,[resolve("scripts/provision-postgres-runtime-roles.mjs")],{cwd:tmp,env:{...clean,DATABASE_DEVELOPMENT_URL:url}});
  const env=Object.fromEntries(readFileSync(join(tmp,".env.local"),"utf8").trim().split("\n").map(l=>[l.split("=")[0],l.slice(l.indexOf("=")+1)]));
  for(const key of ["DATABASE_URL","DATABASE_ADMIN_URL"]) if(new URL(env[key]).searchParams.get("host")!==tmp) throw Error("unbound fixture");
  execFileSync(process.execPath,["scripts/check-postgres-rls-readiness.mjs"],{env:{...clean,DATABASE_URL:env.DATABASE_URL},stdio:"inherit"});
  // Match the local intake runtime read path without giving the fixture write access to imports.
  await db.query("GRANT SELECT ON public.object_import_targets, public.object_import_fields TO brokerdesk_runtime");
  const {rows:[acl]}=await db.query("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid='public.disclosure_grants'::regclass");
  if(!acl?.relrowsecurity || !acl.relforcerowsecurity) throw Error("grant RLS required");
  const { verifyDirectory } = await import("./test-platform-account-database.mjs");
  await verifyDirectory(db, process.argv.includes("--operations"));
  if (!process.argv.includes("--database-only")) {
    const port=Number(process.env.BD_QA_PORT||3197);
    if(!Number.isInteger(port)||port<1024||port>65535) throw Error("invalid local port");
    console.log("Isolated runner",process.pid);
    server=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--turbopack","-H","127.0.0.1","-p",String(port)],{
      stdio:"inherit",env:{...clean,DATA_DRIVER:"postgres",DATABASE_URL:env.DATABASE_URL,DATABASE_DEVELOPMENT_URL:env.DATABASE_URL,
        DATABASE_ADMIN_URL:env.DATABASE_ADMIN_URL,ATTACHMENT_STORAGE_MODE:"postgres_private",BROKER_DESK_AUTH_MODE:"demo",BROKER_DESK_TEST_REQUEST_SCOPE:"1",BROKER_DESK_LOCAL_RUNTIME:"1",BROKER_DESK_AI_DISABLED:"1"}});
    const stop=()=>server.kill("SIGTERM");
    process.once("SIGINT",stop); process.once("SIGTERM",stop);
    const base="http://127.0.0.1:"+port;
    for(let i=0;i<120;i++){
      if(server.exitCode!==null)throw Error("local app exited");
      if(await fetch(base+"/api/health/data").then(r=>r.ok).catch(()=>false))break;
      if(i===119) throw Error("app not ready");
      await new Promise(r=>setTimeout(r,500));
    }
    if(process.argv.includes("--verify") || !process.argv.includes("--serve")) {
      const { verify }=await import("./verify-disclosure-browser.mjs");
      await verify(base,db);
    }
    if(process.argv.includes("--serve")) {
      console.log("QA_READY",base);
      await once(server,"close");
    }
  } else {
    console.log("DATABASE_ONLY_READY");
  }
} finally {
  if(server && server.exitCode===null && server.signalCode===null) {
    const closed = once(server,"close");
    server.kill("SIGTERM");
    await closed;
  }
  await db.end().catch(()=>{});
  if(started) command("pg_ctl",["-D",dir,"-m","fast","-w","stop"]);
  // Next may finish writing preferences under the disposable HOME after its CLI exits.
  for (let attempt = 1; attempt <= 8; attempt++) {
    await delay(250 * attempt);
    try {
      await rm(tmp, {recursive:true, force:true, maxRetries:3, retryDelay:150});
      await delay(300);
      if (!existsSync(tmp)) break;
      if (attempt === 8) throw Error("Temporary test home reappeared after cleanup");
    } catch (error) {
      if (attempt === 8 || !["ENOTEMPTY","EBUSY","EEXIST"].includes(error.code)) throw error;
    }
  }
  console.log("Verified temporary test home cleanup");
}
