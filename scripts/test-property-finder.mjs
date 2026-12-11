import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/property-search.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext}}).outputText;
const {buildPropertyIdentity: build, matchesPropertyQuery: matches} = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const base = {name:"グランド青葉", furigana:"グランドアオバ", area:"港区", address:"テスト市麻布台1-2-3", roomNumber:" ", usage:"住宅",
  businessFields:{c3_002:"A", c3_003:"8F", c3_004:"８０２", c3_025:"234番", c3_100:"12534"}, listingPrice:135000000};
const a = build(base);
assert.equal(a.title,base.name);
assert.equal(a.location,base.address);
assert.equal(a.unit,"A棟 8F ８０２号室");
assert.equal(a.kind,"");
assert.equal(build({...base, roomNumber:"803号室"}).unit,"A棟 8F 803号室");
for (const q of ["麻布台 802","802 ｸﾞﾗﾝﾄﾞ","ぐらんどあおば","２３４番"]) assert.ok(matches(a,q),q);
for (const q of ["麻布台 803","12534","135000000"]) assert.ok(!matches(a,q),q);
const land=build({area:"港区",businessFields:{c3_024:"テスト町",c3_025:"四番地"}});
assert.equal(land.title, "テスト町 四番地");
assert.equal(land.unit,"");
assert.ok(matches(land,"四番 テスト町"));
for (const stored of ["105-0011", "1050011"]) {
 const r=build({...base,postalCode:stored});
 for (const q of ["105-0011","1050011","〒１０５－００１１ 802"]) assert.ok(matches(r,q),q);
 assert.ok(!matches(r,"1050012"));
}
const filler=Array.from({length:16},(_,i)=>build({name:"別物件"+i}));
const records=[...filler,build({...base,address:"別町1-1"}),build({...base,roomNumber:"801"}),a];
assert.deepEqual(records.filter(r=>matches(r,"麻布台 802")).slice(0,12),[a]);
console.log("property finder identity, kana, location, room, cross-page and negative controls passed");
