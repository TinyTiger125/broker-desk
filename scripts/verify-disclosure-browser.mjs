import assert from "node:assert/strict";
import { chromium } from "playwright";

export async function verify(base, db) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error("local fixture only");
  const browser=await chromium.launch(process.platform==="darwin" || process.env.GITHUB_ACTIONS==="true" ? {channel:"chrome"} : {});
  const edit="/clients/qa_client/edit", doc="/api/attachments/qa_doc";
  const phone="08000007777", secret="Canary Avenue 798", file="RestrictedFixture.pdf";
  async function actor(id) {
    const ctx=await browser.newContext({baseURL:base});
    await ctx.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    const response=await ctx.request.post("/api/actor",{headers:{origin:base},data:{actorId:id},timeout:180000});
    assert.equal(response.status(),200,"local demo session");
    assert.equal((await response.json()).actorId,id);
    const page=await ctx.newPage();
    page.setDefaultTimeout(45000);
    return page;
  }
  async function html(page,path,present,absent) {
    const r=await page.request.get(path,{timeout:180000});
    const body=await r.text();
    assert([200,404].includes(r.status()),"unexpected status "+r.status()+" at "+path);
    for(const token of present)assert(body.includes(token),"missing allowed test marker in "+path);
    for(const token of absent)assert(!body.includes(token),"unexpected protected test marker in "+path);
  }
  async function fileAccess(p,ok) {
    for(const suffix of ["","?disposition=inline"]){
      const r=await p.request.get(doc+suffix,{timeout:120000});
      assert.equal(r.status(),ok?200:404,"file authorization");
      if(ok){
        assert.match(r.headers()["cache-control"],/no-store/);
        assert.equal(await r.text(),"%PDF-qa-test");
      }else assert(!(await r.text()).includes("RestrictedFixture"));
    }
  }
  try {
    const owner=await actor("qa_member_1"), peer=await actor("qa_peer"), foreign=await actor("qa_member_2");
    await owner.goto(edit,{waitUntil:"domcontentloaded",timeout:240000});
    if(!await owner.getByTestId("sharing").count())throw Error("owner page missing");
    const change=async (resource,level)=>{
      console.log("Applying",resource,level);
      const panel=owner.getByTestId("sharing");
      if(!await panel.getAttribute("open").then(v=>v!==null))await panel.locator("summary").click();
      const group=panel.locator('[data-resource="'+resource+'"]');
      const revoke=level==="revoke";
      if(!revoke) {
        await group.locator('select[name=member]').selectOption("qa_peer_id");
        if(resource==="client")await group.locator('select[name=level]').selectOption(level);
      }
      const button=group.locator(revoke?'button[value=revoke]':'button[type=submit]');
      const response=owner.waitForResponse(r=>r.request().method()==="POST" && r.url().includes(edit));
      await button.click();
      const r=await response;
      assert(r.ok() && !(await r.text()).includes('"digest":"'),"permission action rejected");
      if(revoke) await group.locator("[data-approved]").waitFor({state:"detached"});
      else await group.locator('[data-approved="'+level+'"]').waitFor({state:"attached"});
      assert.equal(await owner.locator('[data-resource="'+resource+'"] button[value=revoke]').count(),revoke?0:1);
      console.log("Verified owner decision",resource,level);
    };
    assert.equal(await owner.locator('option[value="qa_membership_2"]').count(),0,"foreign recipient excluded");
    await html(owner,edit,["QA Maple",phone,secret,file],[]);
    await html(peer,edit,["QA Maple"],[phone,secret,file,"HiddenMemo938","7821345","maple@example.invalid"]);
    await html(peer,"/clients/qa_private/edit",[],["QA Pine","08000008888"]);
    await html(foreign,edit,[],["QA Maple",phone,secret,file]);
    await html(peer,"/clients",["QA Maple"],["QA Pine",phone,secret]);
    await html(foreign,"/clients",[],["QA Maple","QA Pine",secret]);
    await html(peer,"/clients?q="+phone,[],["QA Maple"]);
    await fileAccess(owner,true);
    await fileAccess(peer,false);
    await fileAccess(foreign,false);
    console.log("Verified two companies, private and summary-only read, search, list, file bytes");
    await change("client","contact");
    await html(peer,edit,[phone,"maple@example.invalid"],[file,secret,"7821345"]);
    await change("client","sensitive");
    await html(peer,edit,[phone,secret],["HiddenMemo938",file]);
    await fileAccess(peer,false);
    await change("attachment","original");
    await html(peer,edit,[file,secret],[]);
    await fileAccess(peer,true);
    await fileAccess(foreign,false);
    await html(foreign,edit,[],[phone,secret,file]);
    await change("client","revoke");
    await html(peer,edit,[file],[phone,secret]);
    await change("attachment","revoke");
    await fileAccess(peer,false);
    await html(peer,edit,["QA Maple"],[phone,secret,file]);
    if(db) {
      await change("client","sensitive");
      await change("attachment","original");
      await db.query("UPDATE tenant_memberships SET status='suspended' WHERE id='qa_peer_id'");
      const refused=await peer.request.get(doc);
      assert([401,403,404].includes(refused.status()),"suspended member denied");
      await db.query("UPDATE tenant_memberships SET status='active' WHERE id='qa_peer_id'");
      await fileAccess(peer,false);
      await html(peer,edit,["QA Maple"],[phone,secret,file]);
      const audit=await db.query("SELECT action,message,context_json FROM audit_logs WHERE action LIKE 'disclosure_%'");
      const payload=JSON.stringify(audit.rows);
      for(const token of [phone,secret,file,"HiddenMemo938","maple@example.invalid"])assert(!payload.includes(token));
      for(const action of ["read_allowed","read_denied","download_allowed","download_denied","preview_allowed","preview_denied","original","revoke","sensitive","contact"])
        assert(audit.rows.some(r=>r.action==="disclosure_"+action),"missing audit "+action);
      console.log("Verified suspension, reactivation and sanitized audit events",audit.rowCount);
    }
    console.log("PASS local disclosure browser");
  } finally {await browser.close()}
}
