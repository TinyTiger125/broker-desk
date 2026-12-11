import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const base='http://127.0.0.1:3029',url=base+'/properties/property_local_intake/edit';
const b=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const p=await b.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(30000);p.setDefaultNavigationTimeout(120000);
await p.context().addCookies([{name:'brokerdesk_locale',value:'zh',url:base}]);let original,dirty=false;
async function edit(){
 await p.goto(url,{waitUntil:'networkidle'});const area=p.locator('[data-native-property-form-area]');await area.waitFor({state:'attached'});
 if(!await area.isVisible())await p.locator('.ant-segmented-item:visible').nth(1).click();
 const field=p.locator('#property-postalCode:visible');await field.waitFor();return field;
}
async function save(v){
 const field=await edit(); await field.fill(v);const request=p.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.includes('property_local_intake'),{timeout:20000});await p.getByTestId('property-topbar-save').click();
 const res=await request;console.log('submit response',res.status());
 await p.waitForTimeout(900);console.log('after save',new URL(p.url()).search,(await p.locator('main [role=alert]:visible').allTextContents()).join(' ').slice(0,180));
 const read=await edit();return read.inputValue();
}
try{
 const f=await edit();original=await f.inputValue();const digits=original.replace(/\D/g,'')==='8100001'?'8100002':'8100001';
 dirty=true;assert.equal((await save(digits)).replace(/\D/g,''),digits);
 for(const query of [digits,digits.slice(0,3)+'-'+digits.slice(3)]){
  await p.goto(base+'/properties?q='+query,{waitUntil:'domcontentloaded'});
  await p.locator('tr[data-list-row-link*="property_local_intake"]:visible').waitFor();
 }
 assert.equal((await save(original)).replace(/\D/g,''),original.replace(/\D/g,''));dirty=false;
 const report={test:'Synthetic property postal code saved, reopened, found with and without hyphen, original value restored',passed:true};console.log(report);await fs.writeFile('../outputs/site-ant-1211/property-save.json',JSON.stringify(report));
}finally{try{if(dirty&&original!==undefined)await save(original)}finally{await b.close()}}
