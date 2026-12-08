import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Module = require("module");
const ts = require("typescript");
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, ...rest) {
  const mapped = request.startsWith("@/") ? resolve(root, "src", request.slice(2)) : request;
  const relative = request.startsWith(".") && parent?.filename ? resolve(dirname(parent.filename), request) : mapped;
  const candidate = [relative, `${relative}.ts`, `${relative}.tsx`, `${relative}.js`].find((item) => existsSync(item) && statSync(item).isFile());
  return candidate ?? originalResolve.call(this, request, parent, ...rest);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);

const { localPropertyReaderFixtureWithDiagnostics, localPropertyReaderFixture } = require(resolve(root, "src/lib/local-property-reader-fixture.ts"));
const readerScript = [
  "const fs=require('node:fs');",
  "const input=process.argv[1];",
  "if(fs.readFileSync(input,'utf8')!=='selected-pdf-bytes') process.exit(3);",
  "process.stdout.write(JSON.stringify({fields:[{fieldKey:'c3_001',value:'Synthetic Property',uncertainty:'clear',pageNumber:1,sourceText:'物件名 Synthetic Property'}],diagnostics:{page_read_statuses:[{page:1,status:'native_available'}]}}));",
].join("");

const previous = {
  runtime: process.env.BROKER_DESK_LOCAL_RUNTIME,
  command: process.env.BROKER_DESK_LOCAL_READER_COMMAND,
  args: process.env.BROKER_DESK_LOCAL_READER_ARGS,
};
process.env.BROKER_DESK_LOCAL_RUNTIME = "1";
process.env.BROKER_DESK_LOCAL_READER_COMMAND = process.execPath;
process.env.BROKER_DESK_LOCAL_READER_ARGS = JSON.stringify(["-e", readerScript, "{pdf}"]);
try {
  const result = localPropertyReaderFixtureWithDiagnostics(Buffer.from("selected-pdf-bytes"), "synthetic.pdf");
  assert.deepEqual(result?.fields.map(({ fieldKey, value, pageNumber, uncertainty }) => ({ fieldKey, value, pageNumber, uncertainty })), [
    { fieldKey: "c3_001", value: "Synthetic Property", pageNumber: 1, uncertainty: "clear" },
  ]);
  assert.equal(result?.diagnostics?.status, "complete");
  assert.equal(localPropertyReaderFixture(Buffer.from("selected-pdf-bytes"), "synthetic.pdf")?.length, 1);
} finally {
  for (const [key, value] of Object.entries({
    BROKER_DESK_LOCAL_RUNTIME: previous.runtime,
    BROKER_DESK_LOCAL_READER_COMMAND: previous.command,
    BROKER_DESK_LOCAL_READER_ARGS: previous.args,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
assert.equal(localPropertyReaderFixture(Buffer.from("selected-pdf-bytes"), "synthetic.pdf"), null, "ordinary requests stay on the provider path");
console.log("local property reader adapter contract passed");
