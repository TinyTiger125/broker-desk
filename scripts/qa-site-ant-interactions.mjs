import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const base='http://127.0.0.1:3029', dir='../outputs/site-ant-1211';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const results=[];await fs.mkdir(dir,{recursive:true});
try {
const boot=await browser.newContext({javaScriptEnabled:false,viewport:{width:1440,height:900}});
const first=await boot.newPage();
await first.goto(base+'/properties',{waitUntil:'load',timeout:120000});
const style=await first.locator('.bd-native-property-shell header .ant-flex').first().evaluate(e=>({display:getComputedStyle(e).display,height:e.closest('header').getBoundingClientRect().height}));
assert.equal(style.display,'flex');assert.ok(style.height>=40&&style.height<=80);results.push({test:'Desktop header styled without JavaScript',style}); await boot.close();
for(const [locale,width] of [['zh',1440],['ja',1280]]){
const ctx=await browser.newContext({viewport:{width,height:900},locale:locale==='zh'?'zh-CN':'ja-JP'});
await ctx.addCookies([{name:'brokerdesk_locale',value:locale,url:base}]);
const p=await ctx.newPage();p.setDefaultTimeout(25000);p.setDefaultNavigationTimeout(120000);
await p.goto(base+'/properties',{waitUntil:'domcontentloaded'});
const table=p.locator('.ant-table:visible').first(),row=table.locator('tr[data-list-row-link]').filter({hasText:'入力確認用'}).first();
await row.waitFor(); const initial=await table.locator('tr[data-list-row-link]').count();
const q=p.locator('#native-property-query');await q.fill('no-such-building-20261211');await q.press('Enter');await p.waitForURL(u=>u.searchParams.get('q')==='no-such-building-20261211');
await p.locator('[data-state-tone=empty]:visible').first().waitFor();assert.equal(await p.locator('tr[data-list-row-link]:visible').count(),0);
await q.fill('入力確認用');await q.press('Enter');await p.waitForURL(u=>u.searchParams.get('q')==='入力確認用');await row.waitFor();
const archive=row.getByRole('button',{name:locale==='zh'?'归档':/保管|アーカイブ/}).first();
const dialog=p.waitForEvent('dialog').then(async d=>{const msg=d.message();await d.dismiss();return msg;}); await archive.click();assert.match(await dialog,/入力確認用/);await row.waitFor();
const edit=row.locator('[data-list-row-anchor]').first();await edit.click();await p.waitForURL(/properties\/property_local_intake\/edit/);
const save=p.getByTestId('property-topbar-save');await save.waitFor();const fields=p.locator('[data-native-property-form-area]');if(await fields.count()&&!await fields.isVisible()){await p.locator('.ant-segmented-item:visible').nth(1).click();await fields.waitFor()}await p.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));const rect=await save.boundingBox();assert.ok(rect&&rect.y>=0&&rect.y<100);
await p.getByTestId('property-topbar-collapse-all').click();await p.screenshot({path:dir+'/property-bottom-'+width+'.png'});
await p.locator('.bd-native-property-shell a[href*="type=party"]').first().click();await p.waitForURL(/type=party/);
await p.locator('[data-recent-viewed-menu]:visible').first().click();
const recent=p.locator('.ant-dropdown:visible a[href*="property_local_intake"]').first();await recent.click();await p.waitForURL(/properties\/property_local_intake\/edit/);
await p.getByTestId('property-topbar-save').waitFor({state:'visible'});
results.push({test:'Filter, cancel archive, bottom toolbar and direct return from people list',locale,width,initial});
await ctx.close(); }
}finally{await fs.writeFile(dir+'/interactions.json',JSON.stringify(results,null,2));console.log(results);await browser.close()}
