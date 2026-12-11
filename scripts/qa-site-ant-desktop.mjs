import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const base="http://127.0.0.1:3029", dir="../outputs/site-ant-1211";
await fs.mkdir(dir,{recursive:true});
const b=await chromium.launch({headless:true,executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"});
try{
const ctx=await b.newContext({viewport:{width:1440,height:900},locale:"zh-CN"});
await ctx.addCookies([{name:"brokerdesk_locale",value:"zh",url:base}]);
const p=await ctx.newPage();p.setDefaultTimeout(18000);p.setDefaultNavigationTimeout(150000);
const results=[],errors=[];p.on("pageerror",e=>errors.push({url:p.url(),message:e.message.slice(0,300)}));
const paths=process.argv.slice(2);if(!paths.length)throw Error("Pass one or more local paths");
for (const [i,path] of paths.entries()){
 try{
 const res=await p.goto(base+path,{waitUntil:"domcontentloaded"});if(/^\/parties\/(new$|[^/]+\/edit$)/.test(path))await p.waitForURL(u=>u.pathname===path.replace("/parties/","/clients/"),{waitUntil:"domcontentloaded"});await p.waitForFunction(()=>!!document.querySelector("h1, [role=alert], main h2, main .ant-result, main form, main .ant-card, main article"),{},{timeout:30000});
 if(await p.locator(".bd-native-property-shell:visible").count())await p.waitForFunction(()=>getComputedStyle(document.querySelector(".bd-native-property-shell header .ant-flex")).display==="flex");
 await p.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{});await p.waitForTimeout(200);const r=await p.evaluate(()=>({heading:document.querySelector("main h1,main h2,main [role=heading],main .ant-result-title")?.textContent,
 active:document.querySelector(".bd-native-property-shell .ant-menu-item-selected")?.textContent,
 ant:document.querySelectorAll("main :is(.ant-card,.ant-input,.ant-btn,.ant-table,.ant-result,.ant-select,.ant-alert,.ant-collapse,.ant-empty,.ant-descriptions,.ant-typography,.ant-tabs,.ant-spin)").length,
 overflow:document.documentElement.scrollWidth>innerWidth, error:!!document.querySelector(".bd-system-state[role=alert],.ant-result-error")||document.body.innerText.includes("Runtime Error")}));
 results.push({path,status:res?.status(),final:new URL(p.url()).pathname,...r});console.log(path,JSON.stringify(results.at(-1)));
 if(['/','/import-center','/organize-center','/output-center','/organize-center?type=case','/properties','/cases/case_local_intake','/relationship-tree?type=property&id=property_local_intake'].includes(path))await p.screenshot({path:dir+'/'+(path.replaceAll(/[^a-z0-9]/g,'-')||'dashboard')+'1440.png',timeout:10000});
 }catch(e){results.push({path,failed:e.message.slice(0,200)});console.error(path,results.at(-1).failed)}
 await fs.writeFile(dir+'/routes-'+process.env.BD_QA_BATCH+'.json',JSON.stringify({results,errors},null,2));
}
assert.ok(results.every(r=>!r.failed&&r.status>=200&&r.status<400&&!r.error&&!r.overflow)&& errors.length===0,"Unexpected page or browser failure");
}finally{await b.close()}
