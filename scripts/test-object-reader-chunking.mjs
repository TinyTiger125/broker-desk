#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";
import { PDFDocument } from "pdf-lib";

const root = process.cwd();
const require = createRequire(import.meta.url);
const sourcePath = path.join(root, "src/lib/openai-object-reader.ts");
const contractPath = path.join(root, "src/lib/object-reader-contract.ts");
const catalogPath = path.join(root, "src/lib/property-business-field-catalog.ts");
const originalLoad = Module._load;
const originalResolve = Module._resolveFilename;
const resolveCandidate = (value) => [value, `${value}.ts`, `${value}.tsx`, `${value}.mjs`, `${value}.js`]
  .find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
Module._resolveFilename = function(request, parent, ...rest) {
  const mapped = request.startsWith("@/") ? path.join(root, "src", request.slice(2)) : request;
  const relative = request.startsWith(".") && parent?.filename ? path.resolve(path.dirname(parent.filename), request) : mapped;
  return resolveCandidate(relative) ?? originalResolve.call(this, request, parent, ...rest);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);

const catalog = require(catalogPath);
const contract = require(contractPath);
let active = 0;
let maxActive = 0;
let calls = 0;
let failLastChunk = false;
Module._load = function(request, parent, ...rest) {
  if (request === "@/lib/property-business-field-catalog") return catalog;
  if (request === "@/lib/object-reader-contract") return contract;
  if (request === "@/lib/operational-logging") return { logOperationalEvent: () => undefined };
  if (request === "@/lib/ai/model-routing") return require(path.join(root, "src/lib/ai/model-routing.ts"));
  if (request === "@/lib/ai/responses-client") return {
    AiResponseError: class AiResponseError extends Error {},
    AiRuntimeUnavailableError: class AiRuntimeUnavailableError extends Error {},
    createAiResponse: async ({ input }) => {
      calls += 1;
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        await new Promise((resolve) => setTimeout(resolve, 10));
        const dataUrl = input[0].content.find((part) => part.type === "input_file").file_data;
        const pdf = await PDFDocument.load(Buffer.from(dataUrl.split(",", 2)[1], "base64"));
        const pageCount = pdf.getPageCount();
        if (failLastChunk && pageCount === 3) throw new Error("synthetic_chunk_failure");
        const pages = Array.from({ length: pageCount }, (_, index) => ({ pageNumber: index + 1, lines: [`page-${index + 1}`] }));
        const candidates = [{ fieldKey: "property.name", value: `chunk-${pageCount}`, pageNumber: 1, sourceText: "page-1", uncertainty: "clear", subjectKey: "object-1", subjectLabel: "物件" }];
        return {
          taskId: "property_lease_document_extraction_assist",
          model: "synthetic-model",
          reasoningEffort: "medium",
          textVerbosity: "low",
          outputText: JSON.stringify({ documentType: "important_matters", pages, candidates }),
          parsed: { documentType: "important_matters", pages, candidates },
          raw: { usage: { input_tokens: 1, output_tokens: 1 } },
        };
      } finally {
        active -= 1;
      }
    },
  };
  return originalLoad.call(this, request, parent, ...rest);
};

const { readObjectDocumentWithOpenAi, readObjectDocumentWithOpenAiForWorker, splitObjectReaderPdf } = require(sourcePath);
const source = await PDFDocument.create();
for (let index = 0; index < 15; index += 1) {
  const page = source.addPage();
  for (let line = 0; line < 40; line += 1) page.drawText(`Important matters synthetic body page ${index + 1} line ${line + 1} property facts`, { x: 24, y: 800 - line * 18, size: 8 });
}
const buffer = Buffer.from(await source.save());
const chunks = await splitObjectReaderPdf(buffer);
assert.deepEqual(chunks.map((chunk) => [chunk.pageStart, chunk.pageEnd]), [[1, 6], [7, 12], [13, 15]]);
const boundary64 = await PDFDocument.create();
for (let index = 0; index < 64; index += 1) boundary64.addPage();
const chunks64 = await splitObjectReaderPdf(Buffer.from(await boundary64.save()));
assert.equal(chunks64.length, 11, "64 pages must remain accepted with the dynamic chunk ceiling");
assert.deepEqual(chunks64.at(-1) && [chunks64.at(-1).pageStart, chunks64.at(-1).pageEnd], [61, 64]);
const boundary65 = await PDFDocument.create();
for (let index = 0; index < 65; index += 1) boundary65.addPage();
await assert.rejects(splitObjectReaderPdf(Buffer.from(await boundary65.save())), /too many pages/, "65 pages must remain rejected at the established reader ceiling");

const readChunk = (chunkIndex) => readObjectDocumentWithOpenAi({
  buffer,
  filename: "重要事項説明書（合成15頁）.pdf",
  documentType: "important_matters",
  chunkIndex,
  diagnostics: { requestId: `synthetic-chunk-${chunkIndex}` },
});
const fullChunks = [];
for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) fullChunks.push(await readChunk(chunkIndex));
assert.equal(calls, 3);
assert.equal(maxActive, 1, "each PDF chunk must be a separate bounded request");
assert.deepEqual(fullChunks.flatMap((result) => result.pages).map((page) => page.pageNumber), Array.from({ length: 15 }, (_, index) => index + 1));
assert.equal(fullChunks.at(-1).processingMetadata.chunking.complete, true);
assert.equal(fullChunks[0].processingMetadata.chunking.pendingChunks, 2);
assert.equal(fullChunks[1].processingMetadata.chunking.pendingChunks, 1);
assert.deepEqual(fullChunks.flatMap((result) => result.candidates).map((candidate) => candidate.pageNumber), [1, 7, 13], "chunk-local evidence pages must map back to original PDF pages");

calls = 0;
maxActive = 0;
const workerResult = await readObjectDocumentWithOpenAiForWorker({ buffer, filename: "重要事項説明書（合成15頁）.pdf", documentType: "important_matters", diagnostics: { requestId: "synthetic-worker" } });
assert.equal(calls, 3);
assert.equal(maxActive, 1, "the durable worker path must process windows sequentially");
assert.equal(workerResult.processingMetadata.chunking.complete, true);
assert.deepEqual(workerResult.pages.map((page) => page.pageNumber), Array.from({ length: 15 }, (_, index) => index + 1));

calls = 0;
maxActive = 0;
failLastChunk = true;
const partialChunks = [];
for (let chunkIndex = 0; chunkIndex < chunks.length - 1; chunkIndex += 1) partialChunks.push(await readChunk(chunkIndex));
await assert.rejects(readChunk(chunks.length - 1));
assert.equal(calls, 3);
assert.equal(partialChunks.length, 2);
assert.equal(partialChunks[0].processingMetadata.chunking.complete, false);
assert.equal(partialChunks[1].processingMetadata.chunking.complete, false);
assert.deepEqual(partialChunks.flatMap((result) => result.candidates).map((candidate) => candidate.pageNumber), [1, 7]);
assert.equal(partialChunks.at(-1).pages.at(-1).pageNumber, 12);

console.log("PASS: long property PDFs use sequential cross-request chunks, preserve original evidence pages, and expose incomplete progress");
