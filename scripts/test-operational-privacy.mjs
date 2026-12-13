import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const source=readFileSync("src/lib/operational-logging.ts","utf8");
const out={};
new Function("require","exports",ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(createRequire(import.meta.url),out);
const canary="Confidential-ab123@example.test";
const lines=[];
const original=console.info;
try {
  console.info=(value)=>lines.push(value);
  for(const event of ["entry_preview_started",canary]){
    out.logOperationalEvent({event, requestId:canary, userId:canary, tenantId:canary, jobId:canary, token:canary,
      outcome:canary,detail:{fileCount:3,durationMs:canary,fileName:canary, documentText:canary, password:canary, contact:canary, arbitraryNumber:12345}});
  }
}finally{ console.info=original; }
assert.equal(lines.length,2);
for(const line of lines){
  assert(!line.includes(canary));
  assert.deepEqual(JSON.parse(line).detail,{fileCount:3});
}
console.log("PASS operational event allowlist and synthetic private markers");
