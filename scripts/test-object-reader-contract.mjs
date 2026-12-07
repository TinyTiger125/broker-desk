#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
function load(filePath, dependencies = {}) {
  const moduleInstance = new Module(filePath, null);
  moduleInstance.filename = filePath;
  moduleInstance.paths = Module._nodeModulePaths(root);
  const javascript = ts.transpileModule(fs.readFileSync(filePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filePath,
  }).outputText;
  const originalRequire = moduleInstance.require.bind(moduleInstance);
  moduleInstance.require = (name) => dependencies[name] ?? originalRequire(name);
  moduleInstance._compile(javascript, filePath);
  return moduleInstance.exports;
}

const catalog = load(path.join(root, "src/lib/property-business-field-catalog.ts"));
const contract = load(path.join(root, "src/lib/object-reader-contract.ts"), {
  "@/lib/property-business-field-catalog": catalog,
});
const attribution = load(path.join(root, "src/lib/object-reader-attribution.ts"), {
  "@/lib/object-reader-contract": contract,
});
const mapping = load(path.join(root, "src/lib/object-reader-mapping.ts"), {
  "@/lib/object-reader-attribution": attribution,
  "@/lib/object-reader-contract": contract,
});
const readerSource = fs.readFileSync(path.join(root, "src/lib/openai-object-reader.ts"), "utf8");
const routingSource = fs.readFileSync(path.join(root, "src/lib/ai/model-routing.ts"), "utf8");
const reader = load(path.join(root, "src/lib/openai-object-reader.ts"), {
  "@/lib/ai/model-routing": load(path.join(root, "src/lib/ai/model-routing.ts")),
  "@/lib/operational-logging": { logOperationalEvent: () => undefined },
  "@/lib/ai/responses-client": {
    AiResponseError: class AiResponseError extends Error {},
    AiRuntimeUnavailableError: class AiRuntimeUnavailableError extends Error {},
    createAiResponse: async () => { throw new Error("test stub"); },
  },
  "@/lib/object-reader-contract": contract,
});

const candidate = (subjectKey, subjectLabel, fieldKey, value, uncertainty = "clear") => ({
  fieldKey, value, pageNumber: 1, sourceText: value, uncertainty, subjectKey, subjectLabel,
});

const parsed = contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成レジデンス", "120000"] }],
  candidates: [candidate("object_1", "物件", "property.name", "合成レジデンス"), candidate("object_1", "物件", "lease.rent", "120000")],
});
assert.equal(parsed.candidates.length, 2);
assert.equal(contract.inferPropertyDocumentType("謄本(1).PDF"), "registry");
assert.equal(contract.inferPropertyDocumentType("重要事項説明書(1).pdf"), "important_matters");
assert.equal(contract.inferPropertyDocumentType("売買契約書(1).pdf"), "sale_contract");
assert.equal(contract.inferPropertyDocumentType("売主様告知書(1).pdf"), "seller_disclosure");
assert.equal(contract.parseObjectReaderResponse({
  documentType: "registry",
  pages: [{ pageNumber: 1, lines: ["面積 15.34㎡"] }],
  candidates: [candidate("object_1", "物件", "property.sizeSqm", "15.34")],
}).candidates[0].fieldKey, "property.sizeSqm");
assert.equal(contract.parseObjectReaderResponse({
  documentType: "important_matters",
  pages: [{ pageNumber: 1, lines: ["床面積（壁芯） 42.10㎡"] }],
  candidates: [candidate("object_1", "物件", "c3_016", "42.10")],
}).candidates[0].fieldKey, "c3_016", "C3 business catalog keys must be accepted by the reader contract");
assert.equal(contract.parseObjectReaderResponse({
  documentType: "registry",
  pages: [{ pageNumber: 1, lines: ["物件名 合成物件"] }],
  candidates: [candidate("object_1", "物件", "property.name", "合成物件")],
  processingMetadata: { provider: "local-test", model: "fixture", usage: { input_tokens: 1 } },
}).processingMetadata.provider, "local-test");
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "registry",
  pages: [{ pageNumber: 1, lines: ["物件名 合成物件"] }],
  candidates: [candidate("object_1", "物件", "property.name", "合成物件")],
  processingMetadata: { provider: "" },
}), (error) => error?.code === "invalid_object_reader_response");
const twentyTwoPages = Array.from({ length: 22 }, (_, index) => ({ pageNumber: index + 1, lines: [`page ${index + 1}`] }));
assert.equal(contract.parseObjectReaderResponse({ documentType: "important_matters", pages: twentyTwoPages, candidates: [] }).pages.length, 22, "22-page important-matters source must not be truncated");
const dense129 = Array.from({ length: 129 }, (_, index) => candidate("object_1", "物件", "property.name", `candidate-${index}`));
const dense129Response = { documentType: "important_matters", pages: [{ pageNumber: 1, lines: dense129.map((item) => item.sourceText) }], candidates: dense129 };
assert.throws(() => contract.parseObjectReaderResponse(dense129Response), /invalid candidates/, "legacy parser must retain the old 128-item bound");
assert.equal(contract.parseObjectReaderResponse(dense129Response, { maxCandidates: contract.OBJECT_READER_SPARSE_MAX_CANDIDATES }).candidates.length, 129, "sparse canary parser must accept 129 evidenced candidates");
const denseEvidence = Array.from({ length: 159 }, (_, index) => candidate("object_1", "物件", "property.name", `evidence-${index}`));
assert.equal(contract.parseObjectReaderResponse({ documentType: "important_matters", pages: [{ pageNumber: 1, lines: denseEvidence.map((item) => item.sourceText) }], candidates: denseEvidence }, { maxCandidates: contract.OBJECT_READER_SPARSE_MAX_CANDIDATES }).candidates.length, 159, "dense checked/no evidence must remain below the canary safety bound");
const overBoundEvidence = Array.from({ length: 257 }, (_, index) => candidate("object_1", "物件", "property.name", `over-bound-${index}`));
assert.throws(() => contract.parseObjectReaderResponse({ documentType: "important_matters", pages: [{ pageNumber: 1, lines: overBoundEvidence.map((item) => item.sourceText) }], candidates: overBoundEvidence }, { maxCandidates: contract.OBJECT_READER_SPARSE_MAX_CANDIDATES }), /invalid candidates/, "reader output remains bounded above the catalog size");
const pageScoped = contract.parseObjectReaderResponse({
  documentType: "important_matters",
  pages: [{ pageNumber: 1, lines: ["page one evidence"] }, { pageNumber: 2, lines: ["page two evidence"] }],
  candidates: [
    { ...candidate("object_1", "物件", "property.name", "page one"), pageNumber: 1, sourceText: "page one evidence" },
    { ...candidate("object_1", "物件", "property.notes", "page two"), pageNumber: 2, sourceText: "page two evidence" },
  ],
});
assert.deepEqual(pageScoped.candidates.map((item) => item.pageNumber), [1, 2], "candidate evidence must remain bound to its original page");
assert.throws(() => contract.parseObjectReaderResponse({ documentType: "important_matters", pages: [{ pageNumber: 1, lines: [""] }], candidates: [] }), /empty pages/, "blank/empty reads must fail closed");
const sparseModelResponse = {
  documentType: "important_matters",
  pages: [{ pageNumber: 3, lines: ["面積 19.45㎡"] }],
  candidates: [
    { ...candidate("object_1", "物件", "property.sizeSqm", "19.45", "conflict"), pageNumber: 3, sourceText: "面積 19.45㎡" },
  ],
};
const completedSparse = contract.normalizeObjectReaderPageIndex(sparseModelResponse, 22);
assert.equal(completedSparse.pages.length, 22, "sparse model page index must be completed to original PDF page count");
assert.equal(completedSparse.pages[0].lines.length, 0, "server-completed pages remain blank when no evidence was returned");
assert.equal(contract.parseObjectReaderResponse(completedSparse).candidates.length, 1, "sparse evidence-only responses remain writable candidates");
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "registry",
  pages: [{ pageNumber: 1, lines: ["構造 鉄筋" ] }],
  candidates: [candidate("object_1", "物件", "property.registryStructure", "鉄筋")],
}), (error) => error?.code === "invalid_object_reader_response");
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "property.name", value: "推測", pageNumber: 1, sourceText: "", uncertainty: "clear", subjectKey: "object_1", subjectLabel: "物件" }],
}), (error) => error?.code === "invalid_object_reader_response");
assert.equal(contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "lease.deposit", value: "", pageNumber: 1, sourceText: "", uncertainty: "not_found", subjectKey: "object_1", subjectLabel: "物件" }],
}).candidates[0].uncertainty, "not_found");
assert.equal(contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "lease.deposit", value: "", pageNumber: 0, sourceText: "", uncertainty: "not_found", subjectKey: "object_1", subjectLabel: "物件" }],
}).candidates[0].pageNumber, 0);
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "lease.deposit", value: "", pageNumber: 1, sourceText: "合成物件", uncertainty: "not_found", subjectKey: "object_1", subjectLabel: "物件" }],
}), (error) => error?.code === "invalid_object_reader_response");
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "lease.deposit", value: "", pageNumber: 1, sourceText: "", uncertainty: "clear", subjectKey: "object_1", subjectLabel: "物件" }],
}), (error) => error?.code === "invalid_object_reader_response");
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "property.name", value: "物件", pageNumber: 999, sourceText: "合成物件", uncertainty: "clear", subjectKey: "object_1", subjectLabel: "物件" }],
}), (error) => error?.code === "invalid_object_reader_response");
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "property.name", value: "物件", pageNumber: 1, sourceText: "別の引用", uncertainty: "clear", subjectKey: "object_1", subjectLabel: "物件" }],
}), (error) => error?.code === "invalid_object_reader_response");
assert.throws(() => contract.parseObjectReaderResponse({
  documentType: "property_lease_document",
  pages: [{ pageNumber: 1, lines: ["合成物件"] }],
  candidates: [{ fieldKey: "property.name", value: "物件", pageNumber: 1, sourceText: "合成物件", uncertainty: "clear", subjectKey: "x".repeat(101), subjectLabel: "物件" }],
}), (error) => error?.code === "invalid_object_reader_response");

const oneObject = mapping.mapObjectReaderCandidates({
  candidates: [
    candidate("object_1", "物件", "property.name", "合成レジデンス"),
    candidate("object_1", "物件", "lease.rent", "120000"),
  ],
  existingFields: [{ fieldKey: "property.name", value: "人类已保存物件", normalizedValue: "人类已保存物件" }],
});
assert.equal(oneObject.status, "mapped");
assert.deepEqual(oneObject.preservedFieldKeys, ["c3_001"]);
assert.equal(oneObject.decisions.find((item) => item.fieldKey === "c3_001")?.action, "preserve_existing", "legacy name output must target the C3 name field");
assert.equal(oneObject.decisions.find((item) => item.fieldKey === "lease.rent")?.action, "suggest");

const twoAreas = mapping.mapObjectReaderCandidates({
  candidates: [
    candidate("object_1", "物件", "c3_001", "合成レジデンス"),
    candidate("object_1", "物件", "c3_016", "42.10"),
    candidate("object_1", "物件", "c3_017", "39.80"),
  ],
});
assert.deepEqual(twoAreas.decisions.map((item) => item.fieldKey), ["c3_001", "c3_016", "c3_017"], "wall-core and registry areas must remain separate candidate keys");

const duplicateObjectNames = mapping.mapObjectReaderCandidates({
  candidates: [
    candidate("object_1", "物件1", "c3_001", "物件A"),
    candidate("object_2", "物件2", "c3_001", "物件A"),
  ],
});
assert.equal(duplicateObjectNames.status, "ambiguous_objects", "same visible name across different subjects must not be written to one object");
assert.deepEqual(duplicateObjectNames.decisions, []);

const multipleObjects = mapping.mapObjectReaderCandidates({
  candidates: [
    candidate("object_1", "物件1", "property.name", "物件A"),
    candidate("object_2", "部屋B", "property.name", "物件B"),
    candidate("object_1", "物件1", "lease.rent", "100000"),
  ],
  existingFields: [{ fieldKey: "property.name", value: "既存主物件", normalizedValue: "既存主物件" }],
});
assert.equal(multipleObjects.status, "ambiguous_objects");
assert.deepEqual(multipleObjects.decisions, [], "model_attribution_blocked must stop all automatic object suggestions");
assert.deepEqual(multipleObjects.preservedFieldKeys, [], "blocked attribution must not auto-confirm or merge existing object groups");

const leaseOnly = mapping.mapObjectReaderCandidates({ candidates: [candidate("lease_1", "契約条件", "lease.rent", "90000")] });
assert.equal(leaseOnly.status, "no_object", "lease-only candidates cannot be assigned to a shared property without object attribution");
const leaseLabeledAsObject = mapping.mapObjectReaderCandidates({ candidates: [candidate("object_1", "物件", "lease.rent", "90000")] });
assert.equal(leaseLabeledAsObject.status, "no_object", "lease-only candidates still need a property identity field");

assert(readerSource.includes("property_lease_document_extraction_assist"), "object adapter must use a dedicated task route");
assert(readerSource.includes("property.name") && readerSource.includes("lease.rent"), "object adapter must expose canonical property and lease keys");
assert(readerSource.includes("property.furigana"), "object prompt must include the existing furigana field");
assert(readerSource.includes("property.sizeSqm"), "object adapter must expose the existing area field");
assert(readerSource.includes("c3_016") || readerSource.includes("PROPERTY_BUSINESS_FIELD_PROMPT"), "object adapter must expose C3 business field keys");
assert(readerSource.includes("Do not create registry"), "object adapter must reject document-derived business fields");
assert(readerSource.includes("unique unit together with the building or land"), "object prompt must keep a unique unit and its containing context on one subject");
assert(readerSource.includes("whole-building total area or a parcel area"), "object prompt must not map building or parcel totals to unit size");
assert(readerSource.includes("independent units or objects"), "object prompt must block attribution for genuinely independent units");
assert(readerSource.includes("Omit an absent, unreadable, or unmapped field entirely"), "object prompt must omit per-field not_found filler candidates");
assert(readerSource.includes("sparse evidence index, not a transcription"), "object prompt must avoid repeating full-page text");
assert(readerSource.includes("distinguish checked yes, checked no"), "object prompt must preserve checkbox ambiguity instead of guessing no");
assert(readerSource.includes("input_file") && readerSource.includes("input_image"), "object adapter must support PDF and image inputs");
const pdfReaderInput = reader.buildOpenAiObjectReaderInput(Buffer.from("%PDF-synthetic"), "source.pdf", "important_matters");
const imageReaderInput = reader.buildOpenAiObjectReaderInput(Buffer.from("synthetic-image"), "scan.png", "important_matters");
const sparseReaderInput = reader.buildOpenAiObjectReaderInput(Buffer.from("%PDF-synthetic"), "source.pdf", "important_matters", "sparse_evidence");
assert.equal(pdfReaderInput[0].content.find((item) => item.type === "input_file")?.filename, "source.pdf", "PDF input path must remain available");
assert.equal(imageReaderInput[0].content.find((item) => item.type === "input_image")?.detail, "high", "pure-scan image input path must remain available");
const legacyInstructions = pdfReaderInput[0].content.find((item) => item.type === "input_text")?.text ?? "";
const sparseInstructions = sparseReaderInput[0].content.find((item) => item.type === "input_text")?.text ?? "";
assert.equal(legacyInstructions.includes("sparse evidence index, not a transcription"), false, "legacy reader prompt must remain unchanged");
assert.equal(sparseInstructions.includes("sparse evidence index, not a transcription"), true, "only the canary reader prompt may use sparse evidence output");
const schema = reader.OBJECT_READER_SCHEMA;
const candidateSchema = schema.properties.candidates.items;
assert.deepEqual(candidateSchema.required, ["fieldKey", "value", "pageNumber", "sourceText", "uncertainty", "subjectKey", "subjectLabel", "sourceLocation"], "strict response schema must require every candidate property");
assert.deepEqual(candidateSchema.properties.sourceLocation.required, ["lineIndex", "x", "y", "width", "height"], "strict response schema must require every source-location property");
assert.deepEqual(candidateSchema.properties.sourceLocation.type, ["object", "null"], "optional source location must be represented as nullable");
assert(routingSource.includes("property_lease_document_extraction_assist"), "AI routing must define the object reader task");
console.log("PASS: object reader schema, property/lease separation, attribution blocking and existing-value retention");
